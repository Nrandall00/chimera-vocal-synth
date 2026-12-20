/** Local device-access test only. No recording, decoding, preview or transmission. */
export type DeviceKind = "microphone" | "camera";
export type DeviceState = { status: "off" | "requesting" | "active" | "error"; detail?: string };
type RequestMedia = (constraints: MediaStreamConstraints) => Promise<MediaStream>;

const requestMedia: RequestMedia = (constraints) => {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new Error("Device access requires a supported browser on localhost or HTTPS."));
  }
  return navigator.mediaDevices.getUserMedia(constraints);
};

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

/** One owner per device, independent of the document displaying its controls. */
export class CaptureDevice {
  private state: DeviceState = { status: "off" };
  private generation = 0;
  private stream: MediaStream | null = null;
  private removeEndedListeners: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(readonly kind: DeviceKind, private readonly request: RequestMedia = requestMedia) {}

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(state: DeviceState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private release() {
    this.removeEndedListeners?.();
    this.removeEndedListeners = null;
    const stream = this.stream;
    this.stream = null;
    if (stream) stopTracks(stream);
  }

  disable = () => {
    // Permission prompts cannot be cancelled programmatically. Invalidate any pending request;
    // if the user grants it later, its tracks will be stopped immediately instead of retained.
    this.generation++;
    this.release();
    if (this.state.status !== "off") this.publish({ status: "off" });
  };

  enable = async () => {
    if (this.state.status === "requesting" || this.state.status === "active") return;
    const token = ++this.generation;
    this.publish({ status: "requesting" });
    try {
      const stream = await this.request({ audio: this.kind === "microphone", video: this.kind === "camera" });
      if (token !== this.generation) {
        stopTracks(stream);
        return;
      }
      const tracks = stream.getTracks();
      if (!tracks.some((track) => track.readyState === "live")) {
        stopTracks(stream);
        throw new Error("The browser returned no live device tracks.");
      }
      this.stream = stream;
      const ended = () => {
        if (this.stream !== stream) return;
        this.disable();
        this.publish({ status: "off", detail: "Device access ended." });
      };
      for (const track of tracks) track.addEventListener("ended", ended);
      this.removeEndedListeners = () => {
        for (const track of tracks) track.removeEventListener("ended", ended);
      };
      this.publish({ status: "active" });
    } catch (err) {
      if (token !== this.generation) return;
      this.release();
      const detail = err instanceof Error ? err.message : String(err);
      this.publish({ status: "error", detail: detail || "Device access was unavailable or denied." });
    }
  };
}

export function deviceStatus(state: DeviceState): string {
  switch (state.status) {
    case "active": return "Active (access only)";
    case "requesting": return "Waiting for permission";
    case "error": return "Unavailable";
    default: return "Off";
  }
}
