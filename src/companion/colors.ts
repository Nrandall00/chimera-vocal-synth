import { V, mix } from "../ui/colors.ts";
import { useCompanionExpression } from "./expression.ts";

let currentColor = V.blue;
let currentBrainColor = V.blueMid;
let lastTime = performance.now();

export function ghostColors() {
  const state = useCompanionExpression.getState().state;

  const target =
  state === "thinking" ? "#65bfff" :
  state === "speaking" ? "#66f0ff" :
  state === "curious" ? "#42e6c8" :
  V.blue;
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  // Smoothly approach the target color.
  const speed = 4;
  const blend = 1 - Math.exp(-speed * dt);

  currentColor = mix(currentColor, target, blend);
  // Give Ghost's brain its own thinking color.
const brainTarget =
  state === "thinking" ? "#c18aff" : V.blueMid;

currentBrainColor = mix(
  currentBrainColor,
  brainTarget,
  blend
);

  return {
  brain: currentBrainColor,
  blue: currentColor,
    blueMid: mix(currentColor, "#000000", 0.25),
    blueDim: mix(currentColor, "#000000", 0.55),
  };
}