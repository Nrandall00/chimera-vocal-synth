/**
 * Ghost Autonomous Screen Awareness
 *
 * Controls observation timing and maintains
 * temporary visual memory.
 */

export const SCREEN_CHECK_INTERVAL = 30000;
export const COMMENT_COOLDOWN = 300000;

// A veto on 1.5's existing automatic path. These are risk cues in a
// description, not evidence of a particular application, job or outcome.
const processWords = /\b(?:builds?|jobs?|tasks?|pipelines?|tests?|exports?|deployments?|process(?:es)?|status(?:es)?)\b/i;
const stateWords = /\b(?:running|in progress|underway|pending|queued|fail(?:ed|ure|ures)?|error(?:s)?|passed|succeeded|successful|completed?|finished|retr(?:y|ying|ied)|cancelled|canceled)\b/gi;

function noteRisk(text: string): "skip" | "isolated" | "ordinary" {
  // Exempt one leading narrator phrase only for ordinary views. Keep
  // the full description for similarity, commentary and volatile history.
  const body = text.replace(/^\s*(?:the|this|a)\s+screenshot\s+(?:shows|displays|depicts)\s+/i, "");
  const framed = body !== text;
  if (/\b(?:tutorials?|examples?|samples?|walkthroughs?|demonstrations?|mockups?|documentation|how[ -]to|quoted?|screenshots?)\b/i.test(body)) return "skip";
  const states = text.match(stateWords) ?? [];
  const processCue = states.length > 0 || processWords.test(text);
  if (framed) {
    if (processCue || /[«»‹›「」]/u.test(body) || !/\w/.test(body)) return "skip";
    if (/\b(?:embedded|screen[ -]shots?|images?|pictures?|illustrations?|guides?|demos?|mock|simulation|quotations?|quoting)\b/i.test(body)) return "skip";
  }
  if (!framed && !processCue) return "ordinary";
  if (states.length > 1 || /["“”‘’\x27\x60?]|\b(?:not|no|never|unclear|possibly|probably|maybe|may|might|could|if|appears?|seems?|historical|previous|history|illustrative|simulated)\b/i.test(text)) return "skip";
  if (!processCue) return "ordinary";
  if (/\b(?:multiple|both|several|two|mixed|alongside|while|whereas|versus|another|and|or|but|builds|jobs|pipelines|deployments|processes|statuses)\b/i.test(text)) return "skip";
  return "isolated";
}

export class ScreenAwareness {
  private lastCommentTime = 0;
  private observations: string[] = [];
  private enabled = false;

  // One volatile note per controller, shared by docked and detached controls.
  private note = "";
  private readonly listeners = new Set<() => void>();

  readonly getNote = () => this.note;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private setNote(text: string): void {
    if (this.note === text) return;
    this.note = text;
    for (const listener of this.listeners) listener();
  }

  start(): void {
    this.enabled = true;
  }

  stop(): void {
    this.enabled = false;
    this.observations = [];
    this.setNote("");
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

  // Keep the original volatile buffer. Never replay a flagged description
  // or bridge across it. Process labels cannot establish continuity.
  commentaryContext(current: string, recent: readonly string[]): string[] {
    if (noteRisk(current) !== "ordinary") return [];
    const tail = recent.slice(-4);
    for (let i = tail.length - 1; i >= 0; i--) {
      if (noteRisk(tail[i]) !== "ordinary") return tail.slice(i + 1);
    }
    return tail;
  }

  hasMeaningfulChange(
    previous: string | undefined,
    current: string
  ): boolean {
    if (!previous || noteRisk(previous) === "skip" || noteRisk(current) === "skip") return false;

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

  markComment(commentary?: string): void {
    if (!this.enabled) return;
    this.lastCommentTime = Date.now();
    if (commentary?.trim()) this.setNote(commentary.trim());
  }
}
