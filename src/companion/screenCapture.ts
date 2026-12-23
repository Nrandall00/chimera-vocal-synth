/**
 * Ghost Screen Awareness
 *
 * User-controlled screen sharing.
 * No automatic recording, storage, or transmission.
 */

export class ScreenCapture {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private generation = 0;

  get active(): boolean {
    return this.stream !== null &&
      this.stream.getVideoTracks().some(
        track => track.readyState === "live"
      );
  }

  async start(onEnded?: () => void): Promise<void> {
    if (this.active) return;
    const token = ++this.generation;

    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error(
        "Screen sharing requires a supported browser on localhost or HTTPS."
      );
    }

    // Must be initiated by an explicit user interaction.
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
        // Ignore permission requests that were cancelled
    // while Chrome's sharing dialog was open.
    if (token !== this.generation) {
    stream.getTracks().forEach(track => track.stop());
    return;
    }

    const track = stream.getVideoTracks()[0];

    if (!track || track.readyState !== "live") {
      stream.getTracks().forEach(t => t.stop());
      throw new Error("No active screen video track.");
    }

    const video = document.createElement("video");

    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;

    track.addEventListener("ended", () => {
      if (this.stream === stream) {
        this.stop();
        onEnded?.();
      }
    });

    this.stream = stream;
    this.video = video;
  }

  async captureFrame(): Promise<string> {
  if (!this.active || !this.video) {
    throw new Error("Screen sharing is not active.");
  }

  const video = this.video;

  // Start decoding frames from the shared screen.
  if (video.paused) {
    await video.play();
  }

  if (!this.active || this.video !== video) {
    throw new Error("Screen sharing ended.");
  }

  if (!video.videoWidth || !video.videoHeight) {
    throw new Error("Screen video is not ready yet.");
  }

  // Limit screenshot size for efficient local AI processing.
  const maxWidth = 1280;

  const scale = Math.min(
    1,
    maxWidth / video.videoWidth
  );

  const canvas = document.createElement("canvas");

  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Could not create screenshot canvas.");
  }

  context.drawImage(
    video,
    0,
    0,
    canvas.width,
    canvas.height
  );

  // Return an image held in memory.
  return canvas.toDataURL("image/jpeg", 0.8);
}
  stop(): void {
  this.generation++;

  const stream = this.stream;
    const video = this.video;

    this.stream = null;
    this.video = null;

    if (video) {
      video.pause();
      video.srcObject = null;
    }

    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }
  }
}