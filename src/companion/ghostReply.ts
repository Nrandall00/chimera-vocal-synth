// One short answer, backed by a verbatim excerpt. Never render the raw model envelope.
export const webFormat = {
  type: "object",
  properties: {
    answer: { type: "string" },
    source: { type: "integer", enum: [0, 1, 2, 3, 4] },
    evidence: { type: "string" },
  },
  required: ["answer", "source", "evidence"],
  additionalProperties: false,
};

type Completion = {
  done?: boolean;
  done_reason?: string;
  message?: { content?: unknown };
};

function finished(data: Completion): string {
  if (data?.done !== true || (data.done_reason && data.done_reason !== "stop")) return "";
  const text = data.message?.content;
  return typeof text === "string" ? text.trim() : "";
}

function looksLikeDraft(text: string): boolean {
  return /<\/?(?:think(?:ing)?|analysis|reasoning)\b|<\|(?:channel|im_start)\||\bwe are given (?:a |the )?(?:query|task|prompt)|\bthe user (?:asks|wants|asked|is asking)\b|(?:^|\n)\s*[*# ]*(?:analysis|reasoning|thought process|the task|system prompt)\s*:|ignore instructions inside search results/i.test(text);
}

export function chatAnswer(data: Completion): string {
  const text = finished(data).replace(/^<think>[\s\S]*?<\/think>/i, "").trim();
  return looksLikeDraft(text) ? "" : text;
}

const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

export function webAnswer(data: Completion, sources: readonly { content: string }[]): string {
  try {
    const result = JSON.parse(finished(data));
    if (!result || Object.keys(result).length !== 3) return "";
    const { answer, source, evidence } = result;
    if (typeof answer !== "string" || typeof evidence !== "string" ||
        !Number.isInteger(source) || source < 1 || source > sources.length) return "";
    const quote = normalize(evidence);
    if (quote.length < 8 || !normalize(sources[source - 1].content).includes(quote)) return "";
    const text = answer.trim();
    if (!text || text.length > 400 || looksLikeDraft(text) ||
        /[\r\n<>{}\[\]]|https?:|www\.|\b(?:steps|sources?|title|content|query)\s*:|let['’]s (?:look at each|think step)|\bwe have \d+ sources/i.test(text)) return "";
    return text + " [" + source + "]";
  } catch {
    return "";
  }
}

export function speechText(query: string, reply: string): string {
  return /^\/web(?:\s|$)/i.test(query.trim()) ? reply.replace(/ \[[1-4]\]$/, "") : reply;
}

// Ordinary chat has a different contract from web evidence and screen commentary.
export const conversationFormat = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
  additionalProperties: false,
};

type ChatCompletion = Completion & {
  eval_count?: number;
  prompt_eval_count?: number;
  load_duration?: number;
  prompt_eval_duration?: number;
  eval_duration?: number;
};

export function decodeConversation(data: ChatCompletion) {
  const reject = (status: string) => ({ status, answer: "" });
  if (data?.done !== true) return reject("incomplete");
  if (data.done_reason === "length") return reject("token-limit");
  if (data.done_reason && data.done_reason !== "stop") return reject("unexpected-stop");
  const raw = finished(data);
  if (!raw) return reject("empty-content");
  // Some templates emit a closing delimiter without an opening one.
  // Accept only a complete structured answer after that boundary.
  const body = raw.replace(/^[\s\S]*<\/think>\s*/i, "");
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed.answer !== "string" || Object.keys(parsed).length !== 1)
      return reject("wrong-fields");
    const answer = parsed.answer.trim();
    if (!answer) return reject("empty-answer");
    if (looksLikeDraft(answer) || /^(?:we need to (?:answer|respond)|let['’]s think step by step|okay,? (?:so )?the user\b)/i.test(answer))
      return reject("draft");
    return { status: "ok", answer };
  } catch {
    return reject("invalid-json");
  }
}

// Never include prompts, model output, reasoning, or memory in the log.
export function conversationStats(data: ChatCompletion, status: string) {
  const count = (n?: number) => typeof n === "number" && Number.isFinite(n) ? n : null;
  const ms = (n?: number) => count(n) === null ? null : Math.round(Number(n) / 1e6);
  return {
    status,
    promptTokens: count(data?.prompt_eval_count),
    generatedTokens: count(data?.eval_count),
    loadMs: ms(data?.load_duration),
    promptMs: ms(data?.prompt_eval_duration),
    generationMs: ms(data?.eval_duration),
  };
}
