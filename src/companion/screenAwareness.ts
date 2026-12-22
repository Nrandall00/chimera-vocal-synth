/**
 * Ghost Autonomous Screen Awareness
 *
 * Controls observation timing and maintains
 * temporary visual memory.
 */

export const SCREEN_CHECK_INTERVAL = 30000;
export const COMMENT_COOLDOWN = 300000;

export class ScreenAwareness {
  private lastCommentTime = 0;
  private observations: string[] = [];
  private enabled = false;

  start(): void {
    this.enabled = true;
  }

  stop(): void {
    this.enabled = false;
    this.observations = [];
  }

  get active(): boolean {
    return this.enabled;
  }

  remember(observation: string): void {
    this.observations.push(observation);

    // Keep only the five most recent observations.
    if (this.observations.length > 5) {
      this.observations.shift();
    }
  }

  getRecentObservations(): string[] {
    return [...this.observations];
  }

  canComment(): boolean {
    return (
      this.enabled &&
      Date.now() - this.lastCommentTime >= COMMENT_COOLDOWN
    );
  }

  markComment(): void {
    this.lastCommentTime = Date.now();
  }
}
