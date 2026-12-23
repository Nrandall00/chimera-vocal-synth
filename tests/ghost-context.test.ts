import { test } from "node:test";
import { strictEqual as eq, ok } from "node:assert";
import { selectContext, profileReply } from "../src/companion/conversationContext.ts";

const rows = [
  "my favorite imaginary animal is a leviathan.",
  "Nathan is learning 3D creature creation in Blender.",
  "Nathan prefers to be called Nate.",
  "Nathan works in community planning.",
  "Nathan enjoys building electronic companions.",
  "Nathan plays Magic and likes Ooze decks.",
  "Nathan's favorite musician is Bill LaBounty.",
  "Nathan prefers practical guidance.",
].map(content => ({content}));
test("a standalone greeting sees only the name", () => {
  const c = selectContext("Hey buddy, what's up?", rows);
  eq(c.mode, "greeting");
  eq(c.useHistory, false);
  eq(c.facts.join(), rows[2].content);
});
test("profile sample contains saved facts only", () => {
  const c = selectContext("What do you know about me as a person?", rows);
  eq(c.mode, "profile");
  eq(c.useHistory, false);
  eq(c.facts.length, 5);
  ok(c.facts.every(f => rows.some(r => r.content === f)));
  ok(profileReply(c.facts).includes("Bill LaBounty"));
  ok(profileReply([]).includes("no usable"));
});
test("identity comparison does not replay old model answers", () => {
  const c = selectContext("What makes your personality different from mine?", rows);
  eq(c.mode, "identity");
  eq(c.useHistory, false);
  ok(!c.facts.join().includes("Blender"));
});
test("standalone project vs follow-up", () => {
  const c = selectContext("Based on what you know about me, suggest a new creative project I might enjoy.", rows);
  eq(c.mode, "project");
  eq(c.useHistory, false);
  ok(c.facts.join().includes("electronic companions"));
  eq(selectContext("Suggest another project instead", rows).useHistory, true);
});
test("ordinary follow-ups keep history and explicit topics still retrieve facts", () => {
  eq(selectContext("How much would that cost?", rows).useHistory, true);
  const c = selectContext("Hey Ghost, let's build a deck.", rows);
  ok(c.facts.join().includes("Ooze"));
  ok(!c.facts.join().includes("Blender"));
  ok(selectContext("What about Blender?", rows).facts.join().includes("Blender"));
});
