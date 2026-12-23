import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { webAnswer, chatAnswer, speechText } from "../src/companion/ghostReply.ts";

const sources = [{ content: "Magic is a collectible card game created by Richard Garfield." }];
const result = { answer: "Richard Garfield created Magic.", source: 1, evidence: "created by Richard Garfield" };
const done = (content: string) => ({ done: true, done_reason: "stop", message: { content } });
const web = (fields: object) => webAnswer(done(JSON.stringify({ ...result, ...fields })), sources);
const draft = 'We are given a query: "Magic the Gathering"\nThe task: Answer briefly.\nSource [1]: Magic';

test("a numbered source in a draft is insufficient", () => {
  eq(webAnswer(done(draft), sources), "");
  eq(web({ answer: draft }), "");
  eq(chatAnswer(done(draft)), "");
});
test("valid citation is appended once and is silent in web speech", () => {
  eq(web({}), result.answer + " [1]");
  eq(speechText("/web Magic", web({})), result.answer);
  eq(speechText("arrays", "index [1]"), "index [1]");
});
test("bad references and unsupported excerpts", () => {
  for (const source of [0, 2, -1, "1", 1.1]) eq(web({ source }), "");
  eq(web({ evidence: "invented quote" }), "");
  eq(web({ evidence: "" }), "");
  eq(web({ evidence: "created  by Richard Garfield" }), result.answer + " [1]");
});
test("no model links, injected citations or empty answers", () => {
  for (const answer of ["https://example.com", "Try [3]", " ", "x".repeat(401), "<think>draft", "Source: Magic"]) {
    eq(web({ answer }), "");
  }
});
test("truncation and unfinished generation", () => {
  const data = done(JSON.stringify(result));
  eq(webAnswer({ ...data, done_reason: "length" }, sources), "");
  eq(webAnswer({ ...data, done: false }, sources), "");
  eq(chatAnswer({ ...done("Almost"), done_reason: "length" }), "");
});
test("chat keeps final text, rejects incomplete tags and accepts ordinary questions", () => {
  eq(chatAnswer(done("<think>draft</think>Hi Nate.")), "Hi Nate.");
  eq(chatAnswer(done("<think>unfinished")), "");
  eq(chatAnswer(done("How's the deck coming along?")), "How's the deck coming along?");
});

import { decodeConversation, conversationStats } from "../src/companion/ghostReply.ts";

test("chat accepts only the final field and ignores separate reasoning", () => {
  const data = { ...done('{"answer":"Hi Nate."}'), message: {
    thinking: "private", content: '{"answer":"Hi Nate."}',
  }};
  eq(decodeConversation(data).answer, "Hi Nate.");
  eq(decodeConversation(done('draft</think>{"answer":"Hi."}')).answer, "Hi.");
  eq(decodeConversation(done('<think>draft</think>{"answer":"Hi."}')).answer, "Hi.");
});
test("reject truncated, malformed, extra and empty fields with distinct codes", () => {
  eq(decodeConversation({ ...done('{"answer":"Hi"}'), done_reason:"length" }).status, "token-limit");
  eq(decodeConversation(done("")).status, "empty-content");
  eq(decodeConversation(done('{"answer":" "}')).status, "empty-answer");
  eq(decodeConversation(done('{"answer":"Hi","notes":"secret"}')).status, "wrong-fields");
  eq(decodeConversation(done("broken")).status, "invalid-json");
  eq(decodeConversation({done:false}).status, "incomplete");
});
test("reject drafts embedded in structured chat", () => {
  for (const answer of [draft, "<think>unfinished", "Okay, the user asked for help"]) {
    eq(decodeConversation(done(JSON.stringify({answer}))).status, "draft");
  }
});
test("timing metadata excludes private text", () => {
  const stats = conversationStats({...done("secret"), eval_duration:76e6, eval_count:22}, "ok");
  eq(stats.generationMs, 76);
  eq(stats.generatedTokens, 22);
  eq(JSON.stringify(stats).includes("secret"), false);
});
