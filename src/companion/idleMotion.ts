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
    if (this.gain === 0) return REST_AMBIENT;

    const t = this.time, a = this.gain;
    return {
      x: a * (0.12 * Math.sin(t * 0.47) + 0.06 * Math.sin(t * 0.89)),
      y: a * (0.32 * Math.sin(t * 0.75) + 0.10 * Math.sin(t * 0.39)),
      tilt: a * 0.019 * Math.sin(t * 0.58),
      yaw: a * 0.017 * Math.sin(t * 0.37),
      nod: a * 0.016 * Math.sin(t * 0.91),
    };
  }
}

/** Only add motion with at least the normal fit's margin. An intentional zoom/pan
 * may crop the head already; do not introduce more excursion in that framing. */
export function ambientFits(distance: number, homeDistance: number, panCm: number): boolean {
  return Number.isFinite(distance) && Number.isFinite(homeDistance) && Number.isFinite(panCm)
    && homeDistance > 0 && distance >= homeDistance * 0.999 && panCm <= 0.15;
}
