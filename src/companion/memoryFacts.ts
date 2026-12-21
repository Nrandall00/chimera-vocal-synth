// Deliberately conservative. A model selects a source sentence; it never authors a saved fact.
const suspicious = /[<>]|```|[\r\n\u0000-\u001f\u007f]|^\s*(?:[-*#]|\d+\.|\{|\[|(?:remember|save|store)\b|(?:assistant|user|system|thinking|thought|note|response|analysis|reasoning)\s*:)|\b(?:chain[- ]of[- ]thought|system prompt|ignore (?:all |the |previous )?instructions|the user (?:asked|said|stated|mentioned|wants|shared)|let(?:'|’)s think|(?:I|we) (?:think|suppose|guess|should|might|need to|must|will need to)|hypothetic(?:al|ally)|maybe|perhaps|probably|pretend|speculat(?:e|ion))\b/i;
const assertion = /\b(?:am|is|are|was|were|has|have|had|likes?|loves?|prefers?|enjoys?|works?|lives?|owns?|uses?|plays?|studies|study|teaches|collects?|builds?|plans?|wants?|runs?|speaks?|knows?|specializes?|keeps?|reads?|listens?|dislikes?|hates?|started|created)\b|\bI['’]m\b/i;

/** User-entered (including edited) facts can use first or third person. Never rewrite legacy text. */
export function validFactText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const text = value.trim();
  return text.length <= 500 && (text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 3
    && !suspicious.test(value) && !/[?]|[.!]\s+\S/.test(text) && !/^(?:none|null|undefined|true|false|no fact|no memory)\b/i.test(text)
    && assertion.test(text);
}

export function requireFactText(value: string): string {
  if (!validFactText(value)) throw new Error("Enter one concise, factual statement (not a question, reasoning, or instructions).");
  return value.trim();
}

export function factKey(text: string): string {
  return text.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "").toLowerCase();
}

// Do not ask the model to paraphrase. The transformation is intentionally limited to stable,
// autobiographical forms, not free-form grammar or subjective inference. Omitted forms can be
// explicitly remembered or edited by Nathan instead.
const firstPerson: Array<[RegExp, string]> = [
  [/^I am working on\s+/i, "Nathan is working on "],
  [/^I['’]m working on\s+/i, "Nathan is working on "],
  [/^I (like|love|prefer|enjoy|dislike|hate|work|live|own|use|play|study|collect|build|plan|want|run|speak|read|listen|specialize|keep)\s+/i, ""],
  [/^I have\s+/i, "Nathan has "],
  [/^My\s+/i, "Nathan's "],
];
const sensitive = /\b(?:password|passcode|api key|social security|credit card|bank account|private key|secret key|diagnos(?:is|ed)|medical condition)\b/i;
const nonFact = /\b(?:ignore|follow these instructions|tell me|give me|show me|answer me|please|help me|want you to|a question|question is|how do I|how can I|what should I|if|suppose|imagine|pretend|could|would|might|right now|today|tonight|this morning|currently feel|headache|hungry|tired)\b/i;

export function factFromQuote(quote: string): string | null {
  if (!validFactText(quote) || sensitive.test(quote) || nonFact.test(quote) || /["“”]/.test(quote)) return null;
  // Multiple sentences or list items cannot be smuggled inside a purported quote.
  if (/[.!]\s+\S/.test(quote.trim())) return null;
  let result: string | null = null;
  const role = /^I(?: am|['’]m) (a|an)\s+/i.exec(quote);
  if (role) result = `Nathan is ${role[1].toLowerCase()} ${quote.slice(role[0].length)}`;
  else {
    for (const [pattern, prefix] of firstPerson) {
      const match = pattern.exec(quote);
      if (!match) continue;
      if (match[1]) {
        const verb = match[1].toLowerCase();
        const third = verb === "study" ? "studies" : `${verb}s`;
        result = `Nathan ${third} ${quote.slice(match[0].length)}`;
      } else result = prefix + quote.slice(match[0].length);
      break;
    }
  }
  if (!result || /\b(?:I|mine|myself)\b/i.test(result)) return null;
  result = result.replace(/\bmy\b/gi, "Nathan's").replace(/\bme\b/gi, "Nathan");
  return validFactText(result) ? result : null;
}

/** Explicit turn-wide opt-outs take precedence over all automatic extraction. Match before
 *  splitting: a qualifying fact elsewhere in the message must not escape the opt-out.
 *  Conservative phrase detection, not a semantic privacy classifier. */
export function hasMemoryOptOut(message: string): boolean {
  const text = message.normalize("NFKC").replace(/[\u2018\u2019\u02bc\uff07]/g, "'").replace(/\s+/g, " ").toLowerCase();
  return /\b(?:do not|don't|dont|never|must not|mustn't|should not|shouldn't|did not|didn't|please not|no need to)\s+(?:(?:ever|automatically|permanently|even|want you to)\s+)*(?:remember|save|store|retain|memorize|record|log)\b/.test(text)
    || /\b(?:do not|don't|dont|never|please not)\s+(?:add|put|keep|include|commit|create|make|use)\b[^.!?;]{0,160}\bmemor(?:y|ies)\b/.test(text)
    || /\b(?:do not|don't|dont|never)\s+want\b[^.!?;]{0,160}\b(?:remember(?:ed)?|sav(?:e|ed)|stor(?:e|ed)|retain(?:ed)?|memorize(?:d)?|record(?:ed)?|log(?:ged)?)\b/.test(text)
    || /\b(?:please\s+)?(?:avoid|refrain from)\s+(?:remembering|saving|storing|retaining|memorizing|recording|logging)\b/.test(text)
    || /\b(?:do not|don't|dont|never)\s+keep\s+(?:this|that|what i (?:just )?said|anything from this)\b/.test(text)
    || /\b(?:keep|leave)\b[^.!?;]{0,100}\bout of\b[^.!?;]{0,60}\bmemor(?:y|ies)\b/.test(text)
    || /\boff the record\b/.test(text);
}

/** Full standalone source sentences only, not substrings of negations, quotes, or questions. */
export function eligibleQuotes(message: string): string[] {
  if (hasMemoryOptOut(message)) return [];
  if (/\b(?:hypothetical|pretend|imagine|suppose|fictional|roleplay)\b/i.test(message)) return [];
  return message.trim().split(/(?<=[.!?])\s+|\r?\n/).map((part) => part.trim()).filter((part) => !!factFromQuote(part));
}

type CandidateResult = { status: "none" | "rejected" } | { status: "accepted"; fact: string };

/** No scraping JSON/code fences or stripping thought tags. A legitimate no-fact response is
 *  distinct from malformed output so the queue can retain the latter for explicit retry. */
export function decodeMemoryCandidate(raw: unknown, source: string): CandidateResult {
  const rejected = { status: "rejected" } as const;
  if (typeof raw !== "string" || raw.length > 4000 || !/^\s*\{\s*"quote"\s*:\s*(?:null|"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")\s*\}\s*$/.test(raw)) return rejected;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return rejected; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || Object.keys(parsed).length !== 1 || !("quote" in parsed)) return rejected;
  const { quote } = parsed;
  if (quote === null) return { status: "none" };
  if (typeof quote !== "string" || !eligibleQuotes(source).includes(quote)) return rejected;
  const fact = factFromQuote(quote);
  return fact ? { status: "accepted", fact } : rejected;
}

export function parseMemoryCandidate(raw: unknown, source: string): string | null {
  const result = decodeMemoryCandidate(raw, source);
  return result.status === "accepted" ? result.fact : null;
}

export function validAutomaticFact(text: string): boolean {
  return validFactText(text) && /^Nathan(?:'s|\s)/.test(text) && !sensitive.test(text) && !nonFact.test(text);
}

export function isSourceFact(text: string, source: string): boolean {
  return validAutomaticFact(text) && eligibleQuotes(source).some((quote) => factFromQuote(quote) === text);
}
