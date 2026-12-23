import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { checkRecall, recallEvidence, unknownRecall } from "../src/companion/recallGuard.ts";

const user = (content:string) => ({role:"user", content});
const bot = (content:string) => ({role:"assistant", content});
const q = "Do you recall my breakfast?";
const toast = "I had toast for breakfast.";
const guard = (prompt:string, answer:string, ...lines:string[]) =>
  checkRecall(answer, recallEvidence([], [...lines.map(user), user(prompt)]));

test("greeting and assistant guesses cannot support bare answers", () => {
  for (const prompt of [q, "Do you remember my breakfast?", "Can you remind me about my breakfast?",
    "Ghost, could you recall what I ate for breakfast?", q+" Just answer briefly."]) {
    for (const answer of ["Toast.", "Toast", "Toast! With jam.", "Probably toast.", "You had toast."])
      eq(checkRecall(answer, recallEvidence([], [user("Hi"),bot("Hello"),bot(toast),user(prompt)])),unknownRecall);
    eq(guard(prompt,"Toast.",toast),"Toast.",prompt);
  }
});

test("match a whole answer to the requested meal and relation", () => {
  for (const other of ["I like toast.", "I had toast for dinner.", "I ordered toast.",
    "I had toast with jam for breakfast.", "I had toast.", "I never said I had toast for breakfast."])
    eq(guard(q,"Toast.",other),unknownRecall);
  eq(guard(q,"Oats.","I had oatmeal for breakfast."),"Oats.");
  eq(guard(q,"Toast. With jam.",toast),"Toast.");
  eq(guard(q,"Jam. Toast.",toast),unknownRecall);
});

test("veto conflict, correction and uncertain evidence", () => {
  for (const correction of ["I had eggs for breakfast.", "I never had toast.", "I think I had toast."]) {
    eq(guard(q,"Toast.",toast,correction),unknownRecall);
    eq(guard(q,"Toast.",correction,toast),unknownRecall);
  }
});

test("a dated lookup still needs a matching current-turn anchor", () => {
  const today = "What did I watch today?";
  for (const date of ["yesterday", "today", "last night"])
    eq(guard(today,"Arrival.","I watched Arrival "+date+"."),unknownRecall);
  eq(guard("I watched Arrival today. "+today,"Arrival."),"Arrival.");
  eq(guard(toast+" "+q,"Toast."),"Toast.");
});

test("field, action and object must agree", () => {
  for (const [prompt, line, other, value] of [
    ["What is my favourite colour?", "My favorite color is teal.", "I like teal.", "Teal."],
    ["Where do I live?", "I live in Oslo.", "I visited Oslo.", "Oslo."],
    ["What did I buy?", "I purchased boots.", "I wore boots.", "Boots."],
    ["Can you recall my outfit?", "I wore boots.", "I bought boots.", "Boots."],
    ["Which movie did I watch?", "I watched Arrival.", "I read Arrival.", "Arrival."],
  ]) {
    eq(guard(prompt,value,line),value);
    eq(guard(prompt,value,other),unknownRecall);
    eq(guard(prompt,"Something else.",line),unknownRecall);
  }
});

test("a challenge cannot promote a prior answer into evidence", () => {
  const turns = [user(q),bot("Toast."),user("Are you sure?")];
  for (const answer of ["Toast.", "I don't know but toast.", "I can't verify it. Toast."])
    eq(checkRecall(answer,recallEvidence([],turns)),answer.startsWith("I can't") ? "I can't verify it." : unknownRecall);
  eq(checkRecall("Toast.",recallEvidence([], [user(toast),...turns])),"Toast.");
});

test("suggestions, advice and ordinary follow-ups remain available", () => {
  for (const prompt of ["What should I have for breakfast?", "What’s my next step?", "What are my options?",
    "Would that work with berries?", "What did you mean by that?", "What did I have to do next?"])
    eq(guard(prompt,"Try berries.",toast),"Try berries.",prompt);
});

const datedMeal = "I had toast for breakfast this morning";
const historic = "You previously mentioned toast.";
const eating = "What did I eat?";
test("qualified mention comes from the previous user statement without assigning a day", () => {
  for (const answer of ["Toast.", "You had toast.", "You ate toast.", unknownRecall, historic])
    eq(guard(eating,answer,datedMeal),historic);
  eq(guard(eating,"Oats.","I ate oatmeal for lunch yesterday."),"You previously mentioned oatmeal.");
  eq(guard(eating,"Toast.","I'm learning to draw.",datedMeal),historic);
  eq(guard(eating,"",datedMeal),"");
});

test("the historical path cannot answer time-specific questions or validate invented details", () => {
  for (const prompt of ["What did I eat today?", "What did I eat yesterday?", "What did I eat this morning?",
    "Yesterday. What did I eat?", "What did I eat? I mean today.", "What did I eat for dinner?"])
    eq(guard(prompt,"Toast.",datedMeal),unknownRecall,prompt);
  for (const answer of ["You ate toast yesterday.", "Tea.", "Toast. And jam.", "Toast this morning."])
    eq(guard(eating,answer,datedMeal),unknownRecall,answer);
});

test("historical mentions require an unambiguous user source and reject contradictions", () => {
  for (const text of ["I never had toast.", "I ate eggs.", "I did not eat breakfast.", "I was wrong."])
    for (const pair of [[text,datedMeal],[datedMeal,text]])
      eq(guard(eating,"Toast.",...pair),unknownRecall);
  for (const line of ["Maybe "+datedMeal,"Alex said "+datedMeal,datedMeal+"?","I wanted toast for breakfast this morning."])
    eq(guard(eating,"Toast.",line),unknownRecall);
  eq(checkRecall("Toast.",recallEvidence([], [user("Hi"),bot(datedMeal),user(eating)])),unknownRecall);
  eq(checkRecall("Toast.",recallEvidence([datedMeal], [user(eating)])),unknownRecall);
  eq(guard(eating,"Toast.",datedMeal,"Let's change topics."),unknownRecall);
});
