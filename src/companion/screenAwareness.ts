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

  hasMeaningfulChange(
    previous: string | undefined,
    current: string
  ): boolean {
    if (!previous) return false;

    const normalize = (text: string) =>
      text
        .toLowerCase()
        .replace(/[^\w\s]/g, "")
        .split(/\s+/)
        .filter(Boolean);

    const oldWords = new Set(normalize(previous));
    const newWords = new Set(normalize(current));

    if (!oldWords.size || !newWords.size) {
      return false;
    }

    const shared = [...oldWords].filter(
      (word) => newWords.has(word)
    ).length;

    const similarity =
      (2 * shared) /
      (oldWords.size + newWords.size);

    // Initial similarity threshold.
    return similarity < 0.65;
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
