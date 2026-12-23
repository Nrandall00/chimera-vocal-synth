import type { CompanionState } from "./expression.ts";
import { mix } from "../ui/colors.ts";

export const previews = ["thinking", "curious", "focused", "resting", "speaking"] as const;
export type Preview = typeof previews[number];
export type Look = CompanionState | Preview;

// Preview is a display input only. A voice plan can outlast the chat state.
export function displayLook(live: CompanionState, sounding: boolean, preview: Preview | null): Look {
  if (sounding) return "speaking";
  return live === "idle" ? preview ?? live : live;
}

export function motionState(look: Look): CompanionState {
  return look === "focused" || look === "resting" ? "idle" : look;
}

const cues = {
  // Tilt in radians. Keep the jaw, lips, voice pose and underlying blink independent.
  idle:     { iris: "#82eaff", core: "#387fc1", brow: 0, lid: 0, tilt: 0, drift: 1 },
  thinking: { iris: "#b7cbff", core: "#ba86ff", brow: -0.14, lid: 0.09, tilt: 0, drift: 1 },
  curious:  { iris: "#84ffea", core: "#4dcbd7", brow: 0.52, lid: 0, tilt: 0.065, drift: 1 },
  focused:  { iris: "#c0faff", core: "#578eed", brow: -0.34, lid: 0.18, tilt: 0, drift: 0.18 },
  resting:  { iris: "#7299ce", core: "#37496f", brow: -0.05, lid: 0.58, tilt: -0.03, drift: 0.35 },
  speaking: { iris: "#d2fcff", core: "#54deff", brow: 0, lid: 0, tilt: 0, drift: 1 },
};
export type LightPose = typeof cues.idle;

// One instance per display. A bounded ramp avoids filling the beam colour cache
// with arbitrary interpolations when previews change repeatedly.
export class SpectralLight {
  private active: Look = "idle";
  private amount = 0;
  private tilt = 0;
  private drift = 1;

  step(seconds: number, look: Look, reduced: boolean, held = false): LightPose {
    const dt = Number.isFinite(seconds) ? Math.min(0.05, Math.max(0, seconds)) : 0;
    if (reduced) {
      this.active = look;
      this.amount = look === "idle" ? 0 : 1;
    } else if (this.active !== look && this.amount > 0) {
      this.amount = Math.max(0, this.amount - dt / 0.2);
    } else {
      this.active = look;
      this.amount = look === "idle" ? 0 : Math.min(1, this.amount + dt / 0.38);
    }
    const cue = cues[this.active], t = this.amount * this.amount * (3 - 2 * this.amount);
    const u = Math.round(32 * t) / 32;
    const shape = look === "speaking" || held ? 0 : t;
    // Ease the pose to rest during manipulation. Never revive a prior tilt
    // when the OS preference changes back or a speech plan begins.
    const hardStop = reduced || look === "speaking";
    const gain = 1 - Math.exp(-dt / 0.085);
    this.tilt = hardStop ? 0 : this.tilt + (shape * cue.tilt - this.tilt) * gain;
    this.drift = hardStop ? 1 : this.drift + (1 + shape * (cue.drift - 1) - this.drift) * gain;
    if (Math.abs(this.tilt) < 1e-6) this.tilt = 0;
    return {
      iris: mix(cues.idle.iris, cue.iris, u), core: mix(cues.idle.core, cue.core, u),
      brow: shape ? shape * cue.brow : 0, lid: shape * cue.lid,
      tilt: this.tilt, drift: this.drift,
    };
  }
}

export function eyePose(face: { brow: number; lid: number }, light?: LightPose) {
  if (!light || (!light.brow && !light.lid)) return face;
  return {
    brow: Math.min(1, Math.max(-1, face.brow + light.brow)),
    lid: face.lid + (1 - face.lid) * light.lid,
  };
}
