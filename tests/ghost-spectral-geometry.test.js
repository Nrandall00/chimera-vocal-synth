// Bun. Exercise the real eye line generators with a synthetic camera and beam sink.
// These source boundaries are deliberately checked. No browser, GL or engine is loaded.
import { test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eyePose, SpectralLight } from "../src/companion/spectral.ts";
import { V } from "../src/ui/colors.ts";

const read = file => readFileSync(new URL("../src/" + file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
function part(source, start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
}
// Only compile the local renderer fragments below. Supply their dependencies
// explicitly and return the function without relying on the last JS expression.
const ts = new Bun.Transpiler({ loader: "ts", treeShaking: false });
function compile(source, result) {
  const js = ts.transformSync(source);
  return new Function("V", "eyePose", js + "\nreturn " + result + ";")(V, eyePose);
}

const model = read("ui/render/anatomy3d.ts");
const eyes = compile([
  part(model, "const smooth =", "const clamp01"),
  part(model, "class Lines {", "/** static lines"),
  part(model, "const cross =", "function nodeValueAtS"),
  "class Head {", part(model, "private eyes(", "// ------------------------------------------------------------------ the lips"),
  "}",
].join("\n"), "Head.prototype.eyes");
const side = compile(
  part(read("ui/render/anatomy.ts"), "function eyeFeatures(", "/**"), "eyeFeatures"
);
const face = Object.freeze({ lid: 0, brow: 0, lookUp: 0 });
function pose(look) {
  const light = new SpectralLight();
  for (let i = 0; i < 90; i++) light.step(1 / 60, look, false);
  return light.step(1 / 60, look, false);
}
function lines(light, lid = 0) {
  const out = [];
  eyes.call({
    face: Object.freeze({...face, lid}), gaze: { pitch: 0, yaw: 0, update() {} },
    eye: {x: 70, y: 0, z: 0}, clock: 0,
    beams: {line(points, count, color, width, opts) {
      assert.equal(count * 3, points.length);
      assert.ok(points.every(Number.isFinite));
      out.push({ points: [...points], color, width, alpha: opts.alpha });
    }},
  }, {eyes: [[0,0,3.15],[0,0,-3.15]], eyeR: 1.05}, 0, 1, light);
  return out;
}

test("3D iris colours, brow lift, resting lid and blink use the existing geometry", () => {
  const base = lines(), curious = lines(pose("curious")), rest = lines(pose("resting"));
  assert.equal(base.length, 12);
  for (const i of [0, 6]) {
    assert.equal(base[i+1].color, V.blue);
    assert.equal(curious[i+1].color, pose("curious").iris);
    assert.ok(curious[i+5].points[19] > base[i+5].points[19]);
    assert.ok(rest[i+3].points[25] < base[i+3].points[25]);
    assert.equal(lines(pose("curious"),1)[i+1].alpha, 0);
    assert.deepEqual(lines(pose("speaking"))[i+5].points, base[i+5].points);
  }
});

test("2D eye paths respond without shifting the lower lid or overriding the blink", () => {
  const draw = (look, lid = 0) => side({x:0,y:0}, 1, eyePose({...face,lid}, pose(look)));
  assert.ok(draw("curious")[2].pts[6].y > draw("idle")[2].pts[6].y);
  assert.ok(draw("resting")[0].pts[14].y < draw("idle")[0].pts[14].y);
  assert.deepEqual(draw("resting")[1], draw("idle")[1]);
  assert.deepEqual(draw("resting",1)[0], draw("idle",1)[0]);
});

test("live motion suppression hides even an active spark before touching geometry", () => {
  const code = part(read("companion/ghostVisualEffects.ts"), "  update(", "  dispose()");
  const update = compile("class FX {\n"+code+"}", "FX.prototype.update");
  const fx = {group:{visible:true}, intensity:1, sparkDuration:0.12, time:2};
  update.call(fx, 0.02, "thinking", true);
  assert.deepEqual(fx, {group:{visible:false}, intensity:0, sparkDuration:0, time:2});
});
