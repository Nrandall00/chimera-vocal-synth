import type { CompanionState } from "./expression.ts";

/** Offsets in body-scale centimetres and radians, independent of the speech pose. */
export interface AmbientPose {
  readonly x: number;
  readonly y: number;
  readonly tilt: number;
  readonly yaw: number;
  readonly nod: number;
}

export const REST_AMBIENT: AmbientPose = Object.freeze({ x: 0, y: 0, tilt: 0, yaw: 0, nod: 0 });

export interface MotionContext {
  state: CompanionState;
  reduced: boolean;
  interacting: boolean;
  framed: boolean;
}

/** A private clock per displayed head. No timers, React updates, telemetry or random draws.
 * A few slow, different frequencies keep the float from looking like a repeating loop. */
export class GhostIdleMotion {
  private time = 0;
  private gain = 0;
  // Thoughtful gaze animation
private thinkingTime = 0;
private thinkingBlend = 0;

  step(seconds: number, context: MotionContext): AmbientPose {
    // A suspended/throttled tab must not jump to a different pose when it resumes.
    const dt = Number.isFinite(seconds) ? Math.max(0, Math.min(0.05, seconds)) : 0;
    const { state, reduced, interacting, framed } = context;
    const target = reduced || interacting || !framed || state === "speaking" ? 0
      : state === "thinking" ? 0.45 : state === "curious" ? 0.7 : 1;
    // Ease out quickly, ease back in more slowly. Freeze phase while settling at rest;
    // reduced motion stops the oscillation, rather than jumping to its neutral position.
    this.gain += (target - this.gain) * (1 - Math.exp(-dt / (target < this.gain ? 0.14 : 0.7)));
    if (target === 0 && this.gain < 0.001) this.gain = 0;
    if (target > 0) this.time += dt * (state === "thinking" ? 0.7 : 1);
    // Thoughtful gaze activates only during thinking.
// Respect reduced motion, interaction, and framing safeguards.
const thinkingActive =
  state === "thinking" &&
  !reduced &&
  !interacting &&
  framed;

// Smoothly blend thoughtful gaze in and out.
const thinkingTarget = thinkingActive ? 1 : 0;

this.thinkingBlend +=
  (thinkingTarget - this.thinkingBlend) *
  (1 - Math.exp(-dt / 0.8));

// Advance the gaze sequence only while thinking.
if (thinkingActive) {
  this.thinkingTime += dt;
}

// Reset the sequence after fully returning to neutral.
if (!thinkingActive && this.thinkingBlend < 0.001) {
  this.thinkingBlend = 0;
  this.thinkingTime = 0;
}
    if (this.gain === 0) return REST_AMBIENT;

    const t = this.time, a = this.gain;

// Thoughtful gaze sequence: 18-second cycle.
const cycle = this.thinkingTime % 18;

let gazeDirection = 0;
let gazeStrength = 0;

// Smooth movement that begins and ends at neutral.
const gazeEase = (progress: number) =>
  Math.sin(Math.PI * progress) ** 2;

// Look upward and right.
if (cycle < 6) {
  gazeDirection = 1;
  gazeStrength = gazeEase(cycle / 6);
}

// Neutral pause between movements.
else if (cycle < 9) {
  gazeStrength = 0;
}

// Look upward and left.
else if (cycle < 15) {
  gazeDirection = -1;
  gazeStrength = gazeEase((cycle - 9) / 6);
}

// Final neutral pause.
else {
  gazeStrength = 0;
}

    const gaze = gazeStrength * this.thinkingBlend;

    return {
      // Existing floating animation plus subtle directional drift.
      x:
        a * (0.12 * Math.sin(t * 0.47) +
            0.06 * Math.sin(t * 0.89)) +
        gaze * gazeDirection * 0.35,

      y:
        a * (0.32 * Math.sin(t * 0.75) +
            0.10 * Math.sin(t * 0.39)) +
        gaze * 0.12,

      // Gentle sideways head tilt.
      tilt:
        a * 0.019 * Math.sin(t * 0.58) +
        gaze * gazeDirection * 0.045,

      // Look right or left.
      yaw:
        a * 0.017 * Math.sin(t * 0.37) +
        gaze * gazeDirection * 0.14,

      // Slight upward head movement.
      nod:
        a * 0.016 * Math.sin(t * 0.91) +
        gaze * 0.09,
    };
  }
}

/** Only add motion with at least the normal fit's margin. An intentional zoom/pan
 * may crop the head already; do not introduce more excursion in that framing. */
export function ambientFits(distance: number, homeDistance: number, panCm: number): boolean {
  return Number.isFinite(distance) && Number.isFinite(homeDistance) && Number.isFinite(panCm)
    && homeDistance > 0 && distance >= homeDistance * 0.999 && panCm <= 0.15;
}
