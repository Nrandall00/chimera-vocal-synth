import { test } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { chatMessages } from "../src/companion/chatPrompt.ts";
import { capabilityReply, selectContext } from "../src/companion/conversationContext.ts";

const facts = ["Nathan prefers to be called Orbit.", "Nathan likes robots.",
  "Nathan likes pottery."].map(content => ({ content }));
const history = [
  { role: "user", content: "Show two options." },
  { role: "assistant", content: "Earlier assistant guess." },
] as const;

test("a greeting has no prior chatter or hobbies and retains its mode instruction", () => {
  const q = "Hey buddy, what's up?";
  const ctx = selectContext(q, facts);
  const messages = chatMessages(ctx, history, q, true);
  deepStrictEqual(messages.map(m => m.role), ["system", "user"]);
  const prompt = messages[0].content;
  ok(prompt.includes("Orbit") && prompt.includes(ctx.instruction));
  ok(!/robots|pottery|Earlier assistant guess/.test(prompt));
});

test("ordinary follow-up keeps turns and only selected facts, with role boundaries", () => {
  const q = "Which robots would you choose?";
  const messages = chatMessages(selectContext(q, facts), history, q, true);
  deepStrictEqual(messages.slice(1), [...history, { role: "user", content: q }]);
  const system = messages[0].content;
  ok(system.includes("likes robots") && !system.includes("pottery"));
  ok(!system.includes(q) && !system.includes(history[1].content));
  ok(system.includes("never evidence about Nathan"));
});

test("identity and project retain their instructions, history exclusions and output contract", () => {
  for (const q of ["Who are you?", "Suggest a creative project."]) {
    const ctx = selectContext(q, facts);
    const messages = chatMessages(ctx, history, q, true);
    strictEqual(messages.length, 2);
    const system = messages[0].content;
    ok(system.includes("describes Ghost alone"));
    ok(system.includes(JSON.stringify(ctx.facts) + "\n" + ctx.instruction + "\nReturn JSON"));
    ok(system.includes('exactly one field, "answer"'));
  }
});

test("style remains guidance, with uncertainty, perception and experience limits", () => {
  const q = "What would you do for fun?";
  const system = chatMessages(selectContext(q, []), [], q, true)[0].content;
  for (const phrase of ["close friend", "Be curious", "dry humor", "Skip jokes",
    "only when it adds", "Disagree kindly", "Never invent experiences",
    "Never claim to see", "Say when you don't know", "Don't steer every topic"]) {
    ok(system.includes(phrase), phrase);
  }
  ok(!/\d+%/.test(system));
});

const stale = Array.from({length: 24}, (_, i) => ({
  role: i % 2 ? "assistant" as const : "user" as const,
  content: "old-topic-" + i,
}));

test("standalone greetings and independent questions isolate all 24 stale turns", () => {
  for (const [mode, queries] of Object.entries({
    greeting: ["Hey Ghost, how are you feeling today?", "How’s your day going?", "Hey there, what's up?"],
    independent: ["If you could develop a hobby of your own, what would it be and why?",
      "What hobby would you choose for yourself?", "What do you do for fun?"],
    identity: ["How would you describe yourself?", "What's your personality like?"],
  })) {
    for (const q of queries) {
      const ctx = selectContext(q, facts);
      strictEqual(ctx.mode, mode, q);
      const turns = chatMessages(ctx, stale, q, true);
      deepStrictEqual(turns.map(t => t.role), ["system", "user"]);
      ok(!JSON.stringify(turns).includes("old-topic-"));
      if (mode === "independent") deepStrictEqual(ctx.facts, []);
    }
  }
});

test("broad recall paraphrases select saved facts only", () => {
  for (const q of ["What do you remember about me? List everything you know without making assumptions.",
    "Ghost, what do you know about me so far?", "Can you list my saved memories?"]) {
    const ctx = selectContext(q, facts);
    strictEqual(ctx.mode, "profile", q);
    strictEqual(ctx.useHistory, false);
    ok(ctx.facts.length > 0 && ctx.facts.every(f => facts.some(row => row.content === f)));
  }
});

test("real follow-ups and mixed requests retain prior turns and current message", () => {
  for (const q of ["Hey Ghost, how are you feeling about that idea?",
    "Would your personality change if we tried the second option?",
    "What hobby would you choose from those two?", "Who are you referring to?",
    "What do you remember about me from earlier in this conversation?",
    "Suggest another creative project using it.", "Can you search the web for that?",
    "What did you mean by that?", "Why?", "How would you change that project idea?"]) {
    strictEqual(capabilityReply(q, true), undefined, q);
    const ctx = selectContext(q, facts);
    ok(ctx.useHistory, q);
    deepStrictEqual(chatMessages(ctx, stale, q, true).slice(1), [...stale, {role:"user", content:q}]);
  }
});

test("capability answers distinguish enabled, disabled and performed searches", () => {
  for (const q of ["Can you search the web?", "Hey Ghost, can you browse the internet?",
    "Do you have internet access?", "Can you look things up online?"]) {
    const on = capabilityReply(q, true);
    const off = capabilityReply(q, false);
    ok(on?.startsWith("Yes.") && !on.includes("/web on"));
    ok(off?.includes("/web on"));
    for (const answer of [on, off]) {
      ok(answer?.includes("/web") && answer.includes("confirmation") && answer.includes("didn't run"));
    }
  }
  for (const q of ["/web off", "/web cats", "Did you search the web?", "Can you see my screen and explain that error?"])
    strictEqual(capabilityReply(q, true), undefined);
  for (const q of ["Can you see my screen?", "Can you hear me right now?"])
    ok(capabilityReply(q, true)?.includes("text only"));
});

test("ordinary prompts describe current availability without representing a lookup or sensor input", () => {
  const q = "Check the price of that one.";
  for (const enabled of [false, true]) {
    const [system] = chatMessages(selectContext(q, []), stale, q, enabled);
    strictEqual(system.content.includes("/web on"), !enabled);
    ok(system.content.includes("ran no search") && system.content.includes("no live screen"));
  }
});
