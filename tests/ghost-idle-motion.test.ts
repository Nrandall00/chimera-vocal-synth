import { beforeAll, expect, test } from "bun:test";
import * as THREE from "three";
import { GhostIdleMotion, REST_AMBIENT, ambientFits, type AmbientPose, type MotionContext } from "../src/companion/idleMotion.ts";
import { initEngine } from "./harness.ts";

const idle: MotionContext = { state: "idle", reduced: false, interacting: false, framed: true };
const magnitude = (p: AmbientPose) => Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.tilt), Math.abs(p.yaw), Math.abs(p.nod));
function run(m: GhostIdleMotion, context = idle, seconds = 5, fps = 60): AmbientPose {
  let p = REST_AMBIENT;
  for (let n = 0; n < seconds * fps; n++) p = m.step(1 / fps, context);
  return p;
}

test("ambient float is bounded, varied and deterministic, not frame-rate dependent", () => {
  const motion = new GhostIdleMotion(), twin = new GhostIdleMotion();
  let lo = 0, hi = 0, drift = 0, turn = 0;
  for (let i = 0; i < 60 * 120; i++) {
    const p = motion.step(1 / 60, idle);
    expect(p).toEqual(twin.step(1 / 60, idle));
    expect(Math.abs(p.x)).toBeLessThanOrEqual(0.18);
    expect(Math.abs(p.y)).toBeLessThanOrEqual(0.42);
    expect(Math.abs(p.tilt)).toBeLessThanOrEqual(0.019);
    expect(Math.abs(p.yaw)).toBeLessThanOrEqual(0.017);
    expect(Math.abs(p.nod)).toBeLessThanOrEqual(0.016);
    lo = Math.min(lo, p.y); hi = Math.max(hi, p.y);
    drift = Math.max(drift, Math.abs(p.x)); turn = Math.max(turn, Math.abs(p.yaw));
  }
  expect(lo).toBeLessThan(-0.25);
  expect(hi).toBeGreaterThan(0.25);
  expect(drift).toBeGreaterThan(0.1);
  expect(turn).toBeGreaterThan(0.012);
  const a = run(new GhostIdleMotion(), idle, 6, 30), b = run(new GhostIdleMotion(), idle, 6, 60);
  expect(a.y).toBeCloseTo(b.y, 10);
  expect(a.x).toBeCloseTo(b.x, 10);
});

test("state changes ease without resetting phase, and speech settles before ambient motion resumes", () => {
  const motion = new GhostIdleMotion();
  let p = run(motion, idle, 2);
  for (const state of ["thinking", "curious", "speaking", "idle"] as const) {
    const next = motion.step(1 / 60, { ...idle, state });
    expect(Math.abs(next.y - p.y)).toBeLessThan(0.045);
    p = next;
    if (state === "speaking") {
      p = run(motion, { ...idle, state }, 2);
      expect(p).toEqual(REST_AMBIENT);
      expect(run(motion, { ...idle, state }, 10)).toEqual(REST_AMBIENT);
    } else p = run(motion, { ...idle, state }, 2);
  }
  expect(magnitude(p)).toBeGreaterThan(0.01);
  expect(run(new GhostIdleMotion(), { ...idle, state: "speaking" })).toEqual(REST_AMBIENT);
});

test("live reduced motion, manipulation and unsafe framing settle without a positional jump", () => {
  for (const context of [{ ...idle, reduced: true }, { ...idle, interacting: true }, { ...idle, framed: false }]) {
    const motion = new GhostIdleMotion();
    expect(run(motion, context)).toEqual(REST_AMBIENT);
    let p = run(motion, idle, 2);
    expect(magnitude(p)).toBeGreaterThan(0.1);
    for (let n = 0; n < 90; n++) {
      const next = motion.step(1 / 60, context);
      expect(magnitude(next)).toBeLessThanOrEqual(magnitude(p) + 1e-12);
      expect(Math.abs(next.y - p.y)).toBeLessThan(0.045);
      p = next;
    }
    expect(p).toEqual(REST_AMBIENT);
    expect(magnitude(motion.step(1 / 60, idle))).toBeLessThan(0.015);
    expect(magnitude(run(motion, idle, 2))).toBeGreaterThan(0.01);
  }
});

test("background gaps do not jump the pose and zoom/pan guards are conservative", () => {
  const a = new GhostIdleMotion(), b = new GhostIdleMotion();
  run(a); run(b);
  expect(a.step(30, idle)).toEqual(b.step(0.05, idle));
  expect(a.step(NaN, idle)).toEqual(b.step(0, idle));
  expect(a.step(-10, idle)).toEqual(b.step(0, idle));
  expect(ambientFits(80, 80, 0)).toBe(true);
  expect(ambientFits(100, 80, 0)).toBe(true);
  expect(ambientFits(79, 80, 0)).toBe(false);
  expect(ambientFits(80, 80, 0.5)).toBe(false);
  expect(ambientFits(80, 0, 0)).toBe(false);
  expect(ambientFits(NaN, 80, 0)).toBe(false);
});

// Exercise the real head with the existing compiled engine, no browser, device or audio output.
beforeAll(initEngine);
test("ambient pose is opt-in on the renderer, leaves speech pose and articulation intact, and projects with the head", async () => {
  const { Anatomy3D, REST_ARTIC } = await import("../src/ui/render/anatomy3d.ts");
  const { VoiceModel } = await import("../src/ui/analysis.ts");
  const { PRESETS } = await import("../src/ui/body.ts");
  const model = new VoiceModel(PRESETS.male, 48000), head = new Anatomy3D();
  try {
    head.centred = true;
    head.resize(800, 600);
    const home = head.poses(model);
    head.camera.position.copy(home.home);
    head.camera.lookAt(home.target);
    head.camera.updateMatrixWorld(true);
    const artic = { ...REST_ARTIC, jaw: 0.9 }, original = { ...artic }, frame = model.frame(artic);
    const view = { grid: false, particles: false, pressure: false, calipers: false };
    const face = head.face, group = head.headGroup;
    face.tilt = 0.05; face.nod = -0.09;
    head.update(model, frame, artic, null, view, 0);
    const baseMatrix = group.matrixWorld.clone(), base = group.quaternion.clone(), crown = head.crown(model);
    const expected = new THREE.Quaternion().setFromEuler(new THREE.Euler(face.tilt, 0, face.nod));
    expect(base.angleTo(expected)).toBeLessThan(1e-6);
    head.update(model, frame, artic, null, view, 0, { ...REST_AMBIENT, y: 0.4 });
    expect(group.quaternion.angleTo(base)).toBeLessThan(1e-6);
    expect(head.crown(model).y).toBeLessThan(crown.y);
    expect(group.matrixWorld.elements[13] - baseMatrix.elements[13]).toBeCloseTo(0.4 * model.tract.scale, 10);
    expect(head.headGroup).toBe(group);
    expect(head.face).toBe(face);
    expect(artic).toEqual(original);
    expect(face.tilt).toBe(0.05);
    expect(face.nod).toBe(-0.09);
    head.update(model, frame, artic, null, view, 0, REST_AMBIENT);
    expect(group.matrixWorld.elements).toEqual(baseMatrix.elements);
    head.update(model, frame, artic, null, view, 0);
    expect(group.matrixWorld.elements).toEqual(baseMatrix.elements);
    head.drawing.mounted = true;
    head.update(model, frame, artic, null, view, 0);
    const mounted = group.matrixWorld.clone();
    head.update(model, frame, artic, null, view, 0, { x: 0.18, y: 0.42, tilt: 0.019, yaw: 0.017, nod: 0.016 });
    expect(group.matrixWorld.elements).toEqual(mounted.elements);
  } finally {
    head.dispose(); model.dispose();
  }
});
