import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useStore } from "../ui/store.ts";
import { AnatomyView } from "../ui/components/AnatomyView.tsx";
import { speakingNow } from "../ui/speech.ts";
import { useCompanionExpression } from "./expression.ts";
import { displayLook, previews, type Preview } from "./spectral.ts";
import { CompanionChat } from "./CompanionChat.tsx";
import { CaptureDevice, deviceStatus } from "./devices.ts";
import "./ghost.css";
import popupCss from "./ghost.css?inline";

const AnatomyView3D = lazy(() => import("../ui/components/AnatomyView3D.tsx").then((m) => ({ default: m.AnatomyView3D })));
const cleanView = { pressure: false, particles: false, grid: false, calipers: false };
type TechnicalProps = { onGhost: () => void; controls?: ReactNode };
type Popup = { win: Window; doc: Document; onHide: () => void };

/** The original document owns the only chat controller, audio engine, model and device handles.
 *  A blank, same-origin window is merely a React portal destination, never another app boot. */
export function GhostWorkspace({ renderTechnical }: { renderTechnical: (props: TechnicalProps) => ReactNode }) {
  const [ghost, setGhost] = useState(false);
  const [dockTarget, setDockTarget] = useState<HTMLDivElement | null>(null);
  const [popupTarget, setPopupTarget] = useState<HTMLDivElement | null>(null);
  const [notice, setNotice] = useState("");
  const popup = useRef<Popup | null>(null);
  const restoreFocus = useRef(false);
  const mode = useStore((s) => s.mode);
  const [microphone] = useState(() => new CaptureDevice("microphone"));
  const [camera] = useState(() => new CaptureDevice("camera"));
  const stopDevices = useCallback(() => { microphone.disable(); camera.disable(); }, [microphone, camera]);

  const releasePopup = useCallback((close: boolean) => {
    const current = popup.current;
    popup.current = null;
    if (!current) return;
    try {
      current.win.removeEventListener("pagehide", current.onHide);
      if (close && !current.win.closed) current.win.close();
    } catch { /* A navigated window may no longer be same-origin. Leave it alone. */ }
  }, []);

  const dock = useCallback((message: string, close: boolean) => {
    releasePopup(close);
    stopDevices();
    restoreFocus.current = true;
    setPopupTarget(null);
    setNotice(message);
  }, [releasePopup, stopDevices]);

  useEffect(() => {
    // Also detect closing/navigating when pagehide is missed or the browser suppresses it.
    const id = window.setInterval(() => {
      const current = popup.current;
      if (!current) return;
      try {
        if (!current.win.closed && current.win.document === current.doc) return;
      } catch { /* cross-origin navigation */ }
      dock("Controls returned to this window; device access stopped.", false);
    }, 300);
    const onHide = () => dock("Controls returned to this window; device access stopped.", true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("pagehide", onHide);
      releasePopup(true);
      stopDevices();
    };
  }, [dock, releasePopup, stopDevices]);

  const target = popupTarget ?? dockTarget;
  useEffect(() => {
    if (!target) { stopDevices(); return; }
    if (popupTarget) target.querySelector("textarea")?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      target.querySelector("button")?.focus();
    }
  }, [target, popupTarget, stopDevices]);

  function openControls() {
    // Must be called synchronously from a user click. Never open a window on mount.
    const existing = popup.current;
    if (existing) {
      try {
        if (!existing.win.closed && existing.win.document === existing.doc) {
          existing.win.focus();
          return;
        }
      } catch { /* navigated away */ }
      dock("Previous controls window is no longer available.", false);
    }
    let win: Window | null = null;
    try {
      win = window.open("about:blank", "_blank", "popup,width=540,height=760,resizable=yes,scrollbars=yes");
      if (!win || win.closed) {
        setNotice("Popup blocked. Controls are available here; allow popups and try again.");
        return;
      }
      const doc = win.document;
      doc.documentElement.lang = "en";
      doc.title = "Ghost Controls";
      doc.body.className = "ghost-popup";
      const base = doc.createElement("base");
      base.href = document.baseURI;
      const viewport = doc.createElement("meta");
      viewport.name = "viewport";
      viewport.content = "width=device-width, initial-scale=1";
      const style = doc.createElement("style");
      style.textContent = popupCss;
      doc.head.replaceChildren(base, viewport, style);
      doc.title = "Ghost Controls"; // replaceChildren removed the original title node
      const host = doc.createElement("div");
      doc.body.replaceChildren(host);
      const onHide = () => {
        if (popup.current?.win === win) dock("Controls returned to this window; device access stopped.", false);
      };
      popup.current = { win, doc, onHide };
      win.addEventListener("pagehide", onHide);
      stopDevices(); // moving the controls never silently carries an active capture session
      restoreFocus.current = false;
      setPopupTarget(host);
      setNotice("");
      win.focus();
    } catch {
      try { win?.close(); } catch { /* unavailable */ }
      popup.current = null;
      setPopupTarget(null);
      stopDevices();
      setNotice("Could not open the controls window. Use the controls here instead.");
    }
  }

  function showGhost() {
    useStore.getState().setMode("speak");
    setGhost(true);
  }

  const controls = !popupTarget ? <div ref={setDockTarget} className="ghost-dock" /> : undefined;
  return (
    <>
      {ghost ? (
        <GhostDisplay
          onTechnical={() => setGhost(false)} detached={!!popupTarget}
          onFocusControls={openControls} controls={controls} microphone={microphone} camera={camera}
        />
      ) : renderTechnical({ onGhost: showGhost, controls: mode === "speak" || notice ? controls : undefined })}
      <CompanionChat
        target={target} detached={!!popupTarget} notice={notice}
        onDetach={openControls}
        onDock={() => {
          dock("Controls returned to this window; device access stopped.", true);
          window.focus();
        }}
        microphone={microphone} camera={camera}
      />
    </>
  );
}

function GhostDisplay({ onTechnical, detached, onFocusControls, controls, microphone, camera }: {
  onTechnical: () => void; detached: boolean; onFocusControls: () => void;
  controls?: ReactNode; microphone: CaptureDevice; camera: CaptureDevice;
}) {
  const state = useCompanionExpression((s) => s.state);
  const [preview, setPreview] = useState<Preview | null>(null);
  // Never drive the shared expression store from a preview.
  useEffect(() => useCompanionExpression.subscribe((next) => {
    if (next.state !== "idle") setPreview(null);
  }), []);
  const readLook = () => displayLook(useCompanionExpression.getState().state, speakingNow(), preview);
  const [threeD, setThreeD] = useState(true);
  const started = useStore((s) => s.started);
  const starting = useStore((s) => s.starting);
  const startError = useStore((s) => s.startError);
  const start = useStore((s) => s.start);
  const micState = useSyncExternalStore(microphone.subscribe, microphone.getSnapshot);
  const camState = useSyncExternalStore(camera.subscribe, camera.getSnapshot);
  return (
    <main className={`ghost-display${detached ? " ghost-detached" : ""}`}>
      <header className="ghost-display-header">
        <div>
          <h1>Ghost</h1>
          <p role="status" className={`ghost-state ghost-state-${state}`}>{state}</p>
        </div>
        {import.meta.env.DEV && (
          <div className="ghost-animation-preview" role="group" aria-label="Animation preview controls">
            <span>Visual preview</span>
            {previews.map((look) => (
              <button key={look} type="button" className="ghost-button"
                aria-label={`Preview ${look[0].toUpperCase() + look.slice(1)}`}
                aria-pressed={preview === look} disabled={state !== "idle"}
                onClick={() => setPreview(look)}>{look}</button>
            ))}
            <button type="button" className="ghost-button" onClick={() => setPreview(null)}>Return to Idle</button>
          </div>
        )}
        <div className="ghost-actions">
          {!started && <button type="button" className="ghost-button" disabled={starting} onClick={() => void start()}>{starting ? "Starting voice…" : "Enable voice"}</button>}
          <button type="button" className="ghost-button" onClick={() => setThreeD((v) => !v)}>{threeD ? "Switch to 2D" : "Switch to 3D"}</button>
          {detached && <button type="button" className="ghost-button" onClick={onFocusControls}>Focus controls window</button>}
          <button type="button" className="ghost-button" onClick={onTechnical}>Technical view</button>
        </div>
        {startError && <p className="ghost-error" role="alert">Voice: {startError}</p>}
      </header>
      <section aria-label="Ghost live vocal anatomy" className="ghost-head">
        <div className="ghost-head-canvas">
          <Suspense fallback={<p role="status">Loading anatomy…</p>}>
            {threeD ? <AnatomyView3D readouts={false} view={cleanView} ghostMotion={readLook} /> : <AnatomyView ghostMotion={readLook} />}
          </Suspense>
        </div>
        <p className="ghost-device-summary">Microphone: {deviceStatus(micState)} · Camera: {deviceStatus(camState)}</p>
      </section>
      {controls}
    </main>
  );
}
