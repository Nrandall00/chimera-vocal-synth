import { test } from "node:test";
import { strict as assert } from "node:assert";
import { displayLook, eyePose, motionState, previews, SpectralLight, type Look } from "../src/companion/spectral.ts";
import { GhostIdleMotion, REST_AMBIENT } from "../src/companion/idleMotion.ts";

function settle(look: Look, light = new SpectralLight(), held = false) {
  for (let i = 0; i < 120; i++) light.step(1 / 60, look, false, held);
  return light.step(1 / 60, look, false, held);
}

test("live activity and voice tails win over every preview", () => {
  for (const p of previews) {
    assert.equal(displayLook("idle", false, p), p);
    assert.equal(displayLook("idle", true, p), "speaking");
    for (const state of ["thinking", "speaking", "curious"] as const) {
      assert.equal(displayLook(state, false, p), state);
      assert.equal(displayLook(state, true, p), "speaking");
    }
  }
  assert.equal(displayLook("idle", false, null), "idle");
  assert.equal(motionState("focused"), "idle");
  assert.equal(motionState("resting"), "idle");
});

test("distinct core and eye cues stay tied to the selected look", () => {
  const all = (["idle", ...previews] as const).map(look => settle(look));
  assert.equal(new Set(all.map(p => p.iris)).size, all.length);
  assert.equal(new Set(all.map(p => p.core)).size, all.length);
  assert.equal(settle("thinking").core, "#ba86ff");
  assert.ok(settle("curious").tilt > 0.06 && settle("curious").brow > 0);
  assert.ok(settle("focused").drift < 0.2 && settle("focused").brow < 0);
  assert.ok(settle("resting").lid > 0.5 && settle("resting").tilt < 0);
});

test("eyes preserve full blinks and never write through to speech telemetry", () => {
  const face = Object.freeze({ brow: 0.9, lid: 0.35, jaw: 0.4, lookUp: 0.2 });
  assert.equal(eyePose(face), face);
  assert.equal(eyePose(face, settle("speaking")), face);
  for (const look of previews) {
    const light = settle(look);
    const eyes = eyePose(face, light);
    assert.ok(eyes.lid >= face.lid && eyes.lid <= 1 && Math.abs(eyes.brow) <= 1);
    assert.equal(eyePose({ ...face, lid: 1 }, light).lid, 1);
  }
});

test("live reduced motion keeps static legible cues without a tilt or oscillation", () => {
  const light = new SpectralLight(), motion = new GhostIdleMotion();
  settle("curious", light);
  for (const look of previews) {
    const fixed = light.step(1 / 60, look, true);
    assert.equal(fixed.tilt, 0);
    assert.equal(fixed.core, settle(look).core);
    assert.deepEqual(light.step(1, look, true), fixed);
    assert.deepEqual(motion.step(1 / 60, { state: motionState(look), reduced: true,
      interacting: false, framed: true }), REST_AMBIENT);
  }
  light.step(1 / 60, "curious", true);
  assert.ok(light.step(1 / 60, "curious", false).tilt < 0.015);
});

test("manipulation settles tilt and speech immediately releases expression overrides", () => {
  const light = new SpectralLight();
  settle("curious", light);
  assert.equal(settle("curious", light, true).tilt, 0);
  settle("resting", light);
  const voice = light.step(1 / 60, "speaking", false);
  assert.deepEqual([voice.tilt, voice.lid, voice.brow, voice.drift], [0, 0, 0, 1]);
});

test("bounded transitions, interrupted previews and independent display clocks", () => {
  const light = new SpectralLight(), other = new SpectralLight();
  let prev = settle("idle", light);
  for (const look of ["thinking","curious","focused","resting","idle"] as const) {
    for (let i = 0; i < 90; i++) {
      const p = light.step(1 / 60, look, false);
      assert.ok(Math.abs(p.tilt) <= 0.065 && Math.abs(p.tilt - prev.tilt) < 0.012);
      assert.ok(Math.abs(p.lid - prev.lid) < 0.08);
      assert.ok(p.drift >= 0.17 && p.drift <= 1);
      prev = p;
    }
  }
  assert.deepEqual(other.step(100, "curious", false), new SpectralLight().step(0.05, "curious", false));
  for (const dt of [-1, NaN, Infinity]) {
    const a = new SpectralLight();
    assert.deepEqual(a.step(dt, "resting", false), a.step(0, "resting", false));
  }
});
