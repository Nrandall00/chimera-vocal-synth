import { describe, expect, test } from "bun:test";
import { CaptureDevice } from "../src/companion/devices.ts";

// Fake streams only; these tests never access the browser, real hardware or a network.
class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = "live";
  stops = 0;
  stop() { this.stops++; this.readyState = "ended"; }
  endExternally() { this.readyState = "ended"; this.dispatchEvent(new Event("ended")); }
}
function fakeStream(...tracks: FakeTrack[]) {
  return { getTracks: () => tracks } as unknown as MediaStream;
}

describe("Ghost opt-in device access", () => {
  test("construction is off and does not request access; enabling asks only for its kind", async () => {
    const track = new FakeTrack();
    const requests: MediaStreamConstraints[] = [];
    const mic = new CaptureDevice("microphone", async (constraints) => { requests.push(constraints); return fakeStream(track); });
    expect(mic.getSnapshot().status).toBe("off");
    expect(requests).toEqual([]);
    await mic.enable();
    expect(requests).toEqual([{ audio: true, video: false }]);
    expect(mic.getSnapshot().status).toBe("active");
    mic.disable();
    expect(track.stops).toBe(1);
    expect(mic.getSnapshot().status).toBe("off");
  });

  test("camera requests no microphone and cleanup stops every track", async () => {
    const a = new FakeTrack(), b = new FakeTrack();
    const cam = new CaptureDevice("camera", async (constraints) => {
      expect(constraints).toEqual({ audio: false, video: true });
      return fakeStream(a, b);
    });
    await cam.enable();
    cam.disable();
    cam.disable();
    expect([a.stops, b.stops]).toEqual([1, 1]);
  });

  test("cancelling a permission request stops a stream that resolves late", async () => {
    let resolve!: (value: MediaStream) => void;
    const track = new FakeTrack();
    const cam = new CaptureDevice("camera", () => new Promise((done) => { resolve = done; }));
    const request = cam.enable();
    expect(cam.getSnapshot().status).toBe("requesting");
    cam.disable();
    resolve(fakeStream(track));
    await request;
    expect(track.stops).toBe(1);
    expect(cam.getSnapshot().status).toBe("off");
  });

  test("denied access is visible and can be retried", async () => {
    let attempts = 0;
    const mic = new CaptureDevice("microphone", async () => {
      if (++attempts === 1) throw new Error("Permission denied");
      return fakeStream(new FakeTrack());
    });
    await mic.enable();
    expect(mic.getSnapshot()).toEqual({ status: "error", detail: "Permission denied" });
    await mic.enable();
    expect(mic.getSnapshot().status).toBe("active");
    mic.disable();
  });

  test("external track end releases other tracks and updates the status", async () => {
    const a = new FakeTrack(), b = new FakeTrack();
    const cam = new CaptureDevice("camera", async () => fakeStream(a, b));
    await cam.enable();
    a.endExternally();
    expect(cam.getSnapshot()).toEqual({ status: "off", detail: "Device access ended." });
    expect([a.stops, b.stops]).toEqual([1, 1]);
  });
});
