import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { speechText } from "./ghostReply.ts";
import { askCompanion, commentOnScreen, startNewConversation } from "./brain.ts";
import { companionSpeak } from "./voice.ts";
import { useCompanionExpression } from "./expression.ts";
import { speakingNow } from "../ui/speech.ts";
import { MemoryPanel, type MemoryReview } from "./MemoryPanel.tsx";
import { memoryQueue } from "./memoryQueue.ts";
import { memoryOwnership } from "./memoryOwnership.ts";
import { CaptureDevice, deviceStatus } from "./devices.ts";
import { ScreenCapture } from "./screenCapture.ts";
import { analyzeScreen } from "./screenVision.ts";
import {
  ScreenAwareness,
  SCREEN_CHECK_INTERVAL
} from "./screenAwareness.ts";

async function waitForSpeech(): Promise<void> {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (!speakingNow()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
}

/** The controller stays mounted even when its portal moves or temporarily has no target. */
export function CompanionChat({ target, detached, notice, onDetach, onDock, microphone, camera }: {
  target: HTMLElement | null; detached: boolean; notice: string;
  onDetach: () => void; onDock: () => void;
  microphone: CaptureDevice; camera: CaptureDevice;
}) {
  const companionState = useCompanionExpression((s) => s.state);
  // Screen awareness controls
  const [screenCapture] = useState(() => new ScreenCapture());
  const shareSession = useRef(0);
  const [screenAwareness] = useState(
  () => new ScreenAwareness()
);

const [autoAwareness, setAutoAwareness] = useState(false);
  const screenNote = useSyncExternalStore(screenAwareness.subscribe, screenAwareness.getNote);

  const [screenStatus, setScreenStatus] =
    useState<"off" | "requesting" | "active">("off");

  const [screenError, setScreenError] = useState("");
  const [screenPreview, setScreenPreview] = useState("");
  const [visionResult, setVisionResult] = useState("");
  const [visionBusy, setVisionBusy] = useState(false);
  const visionRequest = useRef<AbortController | null>(null);


  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryReview, setMemoryReview] = useState<MemoryReview | null>(null);
  // The owner is the persistent controller, never the popup. StrictMode/remounting a portal
  // cannot start a second evaluator. Pending durable work resumes once when Ghost boots.
  const ownership = useSyncExternalStore(memoryOwnership.subscribe, memoryOwnership.getSnapshot);
  const canWrite = ownership === "owner";
  useEffect(() => {
    const boot = () => { if (memoryOwnership.canWrite()) memoryQueue.start(); };
    const unsubscribe = memoryOwnership.subscribe(boot);
    memoryOwnership.start();
    boot();
    return unsubscribe;
  }, []);

  useEffect(() => {
    // Reconcile retained React state after a development effect restart.
    if (!screenCapture.active) stopScreenSharing();
    return () => {
      ++shareSession.current;
      screenAwareness.stop();
      visionRequest.current?.abort();
      visionRequest.current = null;
      screenCapture.stop();
    };
  }, [screenCapture, screenAwareness]);

  async function startScreenSharing() {
    const session = ++shareSession.current;
    setScreenError("");
    setScreenStatus("requesting");
    try {
      await screenCapture.start(() => {
        if (session === shareSession.current) stopScreenSharing();
      });
      if (session !== shareSession.current) return;
      if (!screenCapture.active) return stopScreenSharing();
      setScreenStatus("active");
    } catch {
      if (session !== shareSession.current) return;
      stopScreenSharing();
      setScreenError("Screen sharing was cancelled, denied or unavailable.");
    }
  }

useEffect(() => {
  if (!autoAwareness || screenStatus !== "active") {
    return;
  }

  const session = shareSession.current;
  const timer = window.setInterval(() => {
    if (session === shareSession.current && screenAwareness.active) {
      void runAutomaticObservation();
    }
  }, SCREEN_CHECK_INTERVAL);

  return () => {
    window.clearInterval(timer);
  };
}, [autoAwareness, screenStatus, screenAwareness]);
function toggleAutoAwareness() {
  if (screenAwareness.active) {
    screenAwareness.stop();
    visionRequest.current?.abort();
    setAutoAwareness(false);
  } else {
    if (!screenCapture.active) return;

    setScreenError("");
    screenAwareness.start();
    setAutoAwareness(true);
  }
}
async function runAutomaticObservation() {
  if (
    !screenAwareness.active ||
    !screenCapture.active ||
    visionRequest.current ||
    inFlight.current ||
    speakingNow()
  ) {
    return;
  }

  const controller = new AbortController();
  visionRequest.current = controller;

  const isActive = () =>
    !controller.signal.aborted &&
    screenAwareness.active &&
    screenCapture.active;

  setVisionBusy(true);

  try {
    // Capture the current screen.
    const image = await screenCapture.captureFrame();

    if (!isActive()) return;

    // Analyze the screenshot locally.
    const description = await analyzeScreen(
      image,
      controller.signal
    );

    if (!isActive()) return;

    // Compare against the previous observation.
    const recent = screenAwareness.getRecentObservations();
    const previous = recent[recent.length - 1];

    screenAwareness.remember(description);

    // Initial conservative change detection.
    // More sophisticated comparisons come next.
    const changed =
  screenAwareness.hasMeaningfulChange(
    previous,
    description
  );

    if (
      !changed ||
      !screenAwareness.canComment() ||
      inFlight.current ||
      speakingNow()
    ) {
      return;
    }

    const commentary = await commentOnScreen(
      description,
      controller.signal,
      screenAwareness.commentaryContext(description, recent)
    );

    if (
      !isActive() ||
      inFlight.current ||
      speakingNow()
    ) {
      return;
    }

    // Background observations never own the voice, expression or manual reply.
    screenAwareness.markComment(commentary);
  } catch {
    if (isActive()) {
      screenAwareness.stop();
      setAutoAwareness(false);
      setScreenError("Auto Awareness stopped after an error. Screen sharing is still on.");
    }
  } finally {
    if (visionRequest.current === controller) {
      visionRequest.current = null;
      setVisionBusy(false);
    }
  }
}
async function askWhatGhostSees() {
  if (
  !screenCapture.active ||
  visionRequest.current ||
  inFlight.current ||
  busy
) return;

  const controller = new AbortController();
  visionRequest.current = controller;

  setVisionBusy(true);
  setVisionResult("");
  setScreenError("");
  const active = () => visionRequest.current === controller &&
    !controller.signal.aborted && screenCapture.active;
  // Only fixed labels can reach the existing screen error UI.
  const stages = {
    prepare: "Ghost could not start the screen check.",
    capture: "Ghost could not capture a frame.",
    vision: "Ghost could not get a description from the vision model.",
    owner: "Ghost could not confirm tab ownership for commentary.",
    request: "The commentary request failed.",
    decode: "Ghost could not read the commentary response.",
    check: "Ghost could not check the commentary reply.",
    incomplete: "The commentary response did not finish normally.",
    empty: "The commentary response had no usable text.",
    filtered: "No displayable text remained after the reply check.",
    display: "Ghost could not display the observation.",
    speech: "The observation is available, but speech encountered an error.",
  };
  let stage: keyof typeof stages = "prepare";
  try {
    useCompanionExpression.getState().setState("thinking");
    stage = "capture";
    const image = await screenCapture.captureFrame();
    if (!active()) return;

    stage = "vision";
    const description = await analyzeScreen(image, controller.signal);
    if (!active()) return;

    stage = "owner";
    const commentary = await commentOnScreen(
      description, controller.signal, undefined, next => { stage = next; }
    );
    if (!active()) return;

    stage = "display";
    setVisionResult(commentary);
    stage = "speech";
    useCompanionExpression.getState().setState("speaking");
    await companionSpeak(commentary);
    await waitForSpeech();
  } catch {
    if (active()) setScreenError(stages[stage]);
  } finally {
    if (visionRequest.current === controller) {
      visionRequest.current = null;
      setVisionBusy(false);

      // Return to idle after visual analysis.
      // Do not interrupt another conversation's state.
      if (
        !inFlight.current &&
        useCompanionExpression.getState().state === "thinking"
      ) {
        useCompanionExpression.getState().setState("idle");
      }
    }
  }
}
async function testScreenCapture() {
  const session = shareSession.current;
  try {
    setScreenError("");
    const image = await screenCapture.captureFrame();
    if (session === shareSession.current && screenCapture.active) setScreenPreview(image);
  } catch {
    if (session === shareSession.current) setScreenError("Screenshot capture failed.");
  }
}

function stopScreenSharing() {
  ++shareSession.current;
  screenAwareness.stop();
  setAutoAwareness(false);
  const request = visionRequest.current;
  request?.abort();
  visionRequest.current = null;
  screenCapture.stop();
  if (request && !inFlight.current && !speakingNow()) {
    useCompanionExpression.getState().setState("idle");
  }
  setScreenStatus("off");
  setScreenError("");
  setScreenPreview("");
  setVisionResult("");
  setVisionBusy(false);
}
  function newConversation() {
    if (busy || inFlight.current || !memoryOwnership.canWrite()) return;
    const owner = target?.ownerDocument.defaultView;
    if (!owner?.confirm("Clear recent chat, the current draft and reply? Saved memories, pending suggestions and evaluation jobs will stay. This cannot be undone.")) return;
    try {
      startNewConversation();
      setMessage("");
      setReply("");
      setError("");
    } catch {
      setError("Could not clear recent chat. Check browser storage and tab ownership.");
    }
  }

  async function sendMessage() {
    const text = message.trim();
    if (!text || inFlight.current || !memoryOwnership.canWrite()) return;
    inFlight.current = true;
    setBusy(true);
    useCompanionExpression.getState().setState("thinking");
    setError("");
    setReply("");

    try {
      const started = performance.now();
      const response = await askCompanion(text);
      const ready = performance.now();
      if (!response) throw new Error("The AI returned an empty response.");
      setReply(response);
      useCompanionExpression.getState().setState("speaking");

      await companionSpeak(speechText(text, response));
      if (import.meta.env?.DEV) {
        console.debug("Ghost timing (ms)", {
          reply: Math.round(ready - started),
          speechCall: Math.round(performance.now() - ready),
        });
      }
      await waitForSpeech();

      useCompanionExpression.getState().setState("idle");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      useCompanionExpression.getState().setState("idle");
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!target) return null;
  return createPortal(
    <section className="ghost-controls" aria-label="Ghost controls">
      <header className="ghost-panel-header">
        <h2>Ghost controls</h2>
        <button type="button" className="ghost-button" onClick={detached ? onDock : onDetach}>
          {detached ? "Return controls to main window" : "Open controls window"}
        </button>
      </header>
      {notice && <p role="status" className="ghost-note">{notice}</p>}
      {!canWrite && <p role="status" className="ghost-note">{ownership === "checking"
        ? "Checking companion ownership."
        : ownership === "blocked"
          ? "Ghost is read-only here: another tab owns companion memory. Close its main window and reload this tab to take over."
          : "Ghost is read-only here: exclusive browser Web Locks are unavailable. Use a supported browser on localhost or HTTPS."}</p>}
      <p role="status" className={`ghost-state ghost-state-${companionState}`}>{companionState}</p>

      <form onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
        <label htmlFor="ghost-prompt">Message to Ghost</label>
        <textarea
          id="ghost-prompt" value={message} onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void sendMessage(); }
          }}
          placeholder="Write a message…" rows={4}
        />
        <div className="ghost-actions">
          <button className="ghost-button ghost-primary" type="submit" disabled={!canWrite || busy || !message.trim()}>
            {busy ? (companionState === "speaking" ? "Speaking…" : "Thinking…") : "Ask Ghost"}
          </button>
          <button type="button" className="ghost-button" disabled={!canWrite || busy} onClick={newConversation}>
            New conversation
          </button>
          <span className="ghost-note">Ctrl / Cmd + Enter</span>
        </div>
      </form>
      <div className="ghost-reply" aria-live="polite" aria-atomic="true">
        {reply && <><h3>Ghost</h3><p>{reply}</p></>}
      </div>
      {error && <p role="alert" className="ghost-error">{error}</p>}

      <MemoryPanel open={memoryOpen} onOpen={setMemoryOpen} review={memoryReview} onReview={setMemoryReview} canWrite={canWrite} />

<section
  className="ghost-device-panel"
  aria-label="Screen awareness"
>
  <h3>Screen Awareness</h3>

  <p className="ghost-note">
    Share a screen, window or tab. Capture Test Frame shows a preview only.
    Choose “What do you see?” to send one frame to local Ollama and hear a reply.
    Auto Awareness sends frames to local Ollama every {SCREEN_CHECK_INTERVAL / 1000} seconds
    when available. It quietly keeps one note about a possible change.
    Turning Auto Awareness off clears that note.
    Stop Sharing clears the preview, commentary and temporary observations.
  </p>

  <div className="ghost-device-row">
    <div>
      <strong>Screen sharing</strong>

      <p role="status" className="ghost-note">
        {screenStatus === "active"
          ? autoAwareness ? "Sharing · Auto Awareness on" : "Sharing · Auto Awareness off"
          : screenStatus === "requesting"
            ? "Waiting for screen selection"
            : "Screen sharing off"}
      </p>
    </div>

    <button
      type="button"
      className="ghost-button"
      onClick={
        screenStatus === "off"
          ? () => void startScreenSharing()
          : stopScreenSharing
      }
    >
      {screenStatus === "off"
        ? "Share Screen"
        : "Stop Sharing"}
    </button>
  </div>

  {screenStatus === "active" && (
  <button
    type="button"
    className="ghost-button"
    onClick={() => void testScreenCapture()}
  >
    Capture Test Frame
  </button>
)}

{screenStatus === "active" && (
  <button
    type="button"
    className="ghost-button"
    disabled={visionBusy}
    onClick={() => void askWhatGhostSees()}
  >
    {visionBusy ? "Ghost is looking..." : "What do you see?"}
  </button>
)}

{screenStatus === "active" && (
  <button
    type="button"
    className="ghost-button"
    aria-pressed={autoAwareness}
    onClick={toggleAutoAwareness}
  >
    {autoAwareness
      ? "Disable Auto Awareness"
      : "Enable Auto Awareness"}
  </button>
)}

{screenStatus === "active" && autoAwareness && screenNote && (
  <details className="ghost-reply" aria-live="off">
    <summary>Latest screen note</summary>
    <p className="ghost-note">From an earlier check. The screen may have changed.</p>
    <p>{screenNote}</p>
  </details>
)}

  {screenPreview && screenStatus === "active" && (
    <div className="ghost-screen-preview">
      <p className="ghost-note">
        Latest captured screenshot:
      </p>

      <img
        src={screenPreview}
        alt="Preview of Ghost's captured screen"
        style={{
          width: "100%",
          maxWidth: "480px",
          borderRadius: "8px",
        }}
      />
    </div>
  )}

{visionResult && screenStatus === "active" && (
  <div className="ghost-reply" aria-live="polite">
    <h3>Ghost's Observation</h3>
    <p>{visionResult}</p>
  </div>
)}
  {screenError && (
    <p role="alert" className="ghost-error">
      {screenError}
    </p>
  )}
</section>

      <section className="ghost-device-panel" aria-label="Optional device access">
        <h3>Device access</h3>
        <p className="ghost-note">Opt-in access tests only. Ghost cannot hear or see yet. No media is recorded, processed, previewed or sent anywhere. Permissions may appear on the main window.</p>
        <DeviceControl device={microphone} label="Microphone" />
        <DeviceControl device={camera} label="Camera" />
      </section>
    </section>, target,
  );
}

function DeviceControl({ device, label }: { device: CaptureDevice; label: string }) {
  const state = useSyncExternalStore(device.subscribe, device.getSnapshot);
  const stopping = state.status === "requesting" || state.status === "active";
  return (
    <div className="ghost-device-row">
      <div>
        <strong>{label}</strong>
        <p role="status" className={`ghost-device-${state.status}`}>
          {deviceStatus(state)}{state.detail ? ` — ${state.detail}` : ""}
        </p>
      </div>
      <button type="button" className="ghost-button" onClick={stopping ? device.disable : () => void device.enable()}>
        {state.status === "requesting" ? `Cancel ${label.toLowerCase()} request` : `${stopping ? "Disable" : "Enable"} ${label.toLowerCase()}`}
      </button>
    </div>
  );
}
