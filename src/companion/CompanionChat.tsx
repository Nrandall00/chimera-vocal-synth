import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { askCompanion } from "./brain.ts";
import { companionSpeak } from "./voice.ts";
import { useCompanionExpression } from "./expression.ts";
import { speakingNow } from "../ui/speech.ts";
import { MemoryPanel, type MemoryReview } from "./MemoryPanel.tsx";
import { memoryQueue } from "./memoryQueue.ts";
import { memoryOwnership } from "./memoryOwnership.ts";
import { CaptureDevice, deviceStatus } from "./devices.ts";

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

  async function sendMessage() {
    const text = message.trim();
    if (!text || inFlight.current || !memoryOwnership.canWrite()) return;
    inFlight.current = true;
    setBusy(true);
    useCompanionExpression.getState().setState("thinking");
    setError("");
    setReply("");

    try {
      const response = await askCompanion(text);
      if (!response) throw new Error("The AI returned an empty response.");
      setReply(response);
      useCompanionExpression.getState().setState("speaking");

      await companionSpeak(response);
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
          <span className="ghost-note">Ctrl / Cmd + Enter</span>
        </div>
      </form>
      <div className="ghost-reply" aria-live="polite" aria-atomic="true">
        {reply && <><h3>Ghost</h3><p>{reply}</p></>}
      </div>
      {error && <p role="alert" className="ghost-error">{error}</p>}

      <MemoryPanel open={memoryOpen} onOpen={setMemoryOpen} review={memoryReview} onReview={setMemoryReview} canWrite={canWrite} />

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
