import { test } from "node:test";
import { deepStrictEqual, strictEqual as eq, ok } from "node:assert";
import { checkRecall, emptyRecallReply, recallEvidence, unknownRecall } from "../src/companion/recallGuard.ts";
import { chatMessages } from "../src/companion/chatPrompt.ts";
import { selectContext, profileReply } from "../src/companion/conversationContext.ts";
import { decodeConversation } from "../src/companion/ghostReply.ts";

const q = "What did I have for breakfast this morning?";
const invented = "I don't know what you ate, but I remember you saying you wanted a smoothie this morning. How's that going?";
const user = (content: string) => ({ role: "user" as const, content });
const bot = (content: string) => ({ role: "assistant" as const, content });
const saved = "Nathan had toast for breakfast.";

test("RC2 accepted the reported valid JSON; the guard rejects the unsupported claim", () => {
  const decoded = decodeConversation({ done:true, done_reason:"stop", message:{content: JSON.stringify({answer:invented})} });
  eq(decoded.answer, invented);
  eq(checkRecall(decoded.answer, []), unknownRecall);
  eq(checkRecall(decoded.answer, [saved, "Nathan likes smoothies."]), unknownRecall);
});

test("empty personal-event lookups bypass generation; unrelated requests do not", () => {
  for (const prompt of [q, "What did I eat today?", "Do you remember what I had for lunch yesterday?",
    "Ghost, what did I watch last night?"]) {
    eq(emptyRecallReply(prompt, [], []), unknownRecall);
    eq(emptyRecallReply(prompt, ["Nathan prefers to be called Orbit."], [bot("Toast.")]), unknownRecall);
  }
  for (const prompt of ["What should I eat for breakfast?", "What did I say about it?", "Why?",
    "I had toast. What did I eat?", "What did I have to do next?"])
    eq(emptyRecallReply(prompt, [], []), undefined);
});

test("selected saved statement supports first-to-second-person restatement", () => {
  const undated = "What did I have for breakfast?";
  const c = selectContext(undated, [{content:saved}]);
  deepStrictEqual(c.facts,[saved]);
  eq(emptyRecallReply(undated, c.facts, []), undefined);
  const evidence = recallEvidence(c.facts, chatMessages(c, [], undated, true));
  const reply = "I remember you had toast for breakfast.";
  eq(checkRecall(reply, evidence), reply);
  for (const supported of ["You mentioned having toast for breakfast.", "I remember you said you had toast."])
    eq(checkRecall(supported, evidence), supported);
  eq(checkRecall("You said you had eggs for breakfast.", evidence), unknownRecall);
  eq(checkRecall(reply + " You mentioned a smoothie. Was it good?",evidence), reply);
});

test("a genuine earlier turn stays available for the question and its follow-up", () => {
  const prior = [user("I had oats for breakfast."), bot("With fruit?")];
  for (const prompt of [q, "What did I say earlier?", "Would that work with berries?"]) {
    const c = selectContext(prompt, []);
    eq(emptyRecallReply(prompt, c.facts, prior), undefined);
    const turns = chatMessages(c, prior, prompt, true);
    deepStrictEqual(turns.slice(1,-1), prior);
    const reply = "You told me you had oats for breakfast.";
    eq(checkRecall(reply, recallEvidence(c.facts, turns)), prompt === q ? unknownRecall : reply);
  }
});

test("system instructions, assistant guesses, questions and excluded turns are not evidence", () => {
  const text = "I wanted a smoothie this morning.";
  const falseSources = [bot(text), { role:"system", content:text }, user("Did I want a smoothie?"),
    user("Imagine I wanted a smoothie this morning."),user("I never wanted a smoothie this morning.")];
  eq(checkRecall(invented, recallEvidence([],falseSources)), unknownRecall);
  const c = selectContext("Hey buddy, what's up?", []);
  eq(checkRecall(invented, recallEvidence([],chatMessages(c,[user(text)],"Hi",true))),unknownRecall);
  const explicit = "You mentioned you wanted a smoothie this morning.";
  eq(checkRecall(explicit, recallEvidence([], [user(text)])), explicit);
});

test("ordinary dialogue, honest uncertainty and current user statements pass", () => {
  for(const reply of ["I don’t know.", "Maybe try oatmeal.", "I don't remember.", "That's a good question."])
    eq(checkRecall(reply, []),reply);
  const reply = "You said you like tea.";
  eq(checkRecall(reply,recallEvidence([], [user("I like tea. What pairs with it?")])),reply);
  eq(checkRecall(reply,["Nathan likes tea."]),reply);
  eq(checkRecall(reply,["Nathan does not like tea."]),unknownRecall);
});

test("explicit full-list requests explain where to see the rest of the saved records", () => {
  const rows = Array.from({length:8}, (_,i)=>({content:"Nathan likes item "+i+"."}));
  for (const prompt of ["List all my saved memories.", "Tell me everything you know about me.",
    "What do you remember about me? List everything you know without making assumptions."]) {
    const c=selectContext(prompt,rows);
    eq(c.mode,"profile");
    eq(c.facts.length,5);
    const reply=profileReply(c.facts,prompt);
    ok(reply.includes("Review memory") && reply.includes("sample"));
  }
});

const toast = "I remember you had toast.";
const ask = "What did I eat?";
const priorEvidence = (lines:string[], prompt=ask) =>
  recallEvidence([], [...lines.map(user), bot("Synthetic reply."), user(prompt)]);

test("whole sources only: no extraction from denial, reported speech, guesses or hypotheticals", () => {
  for (const line of [
    "I did not have toast; you guessed I had toast", "I never said I had toast.",
    "I didn't eat toast.", "I had toast, I guess.", "I had toast. Actually I didn't.",
    "Maybe I had toast.", "I'm not sure whether I had toast.", "I might have had toast.",
    "Alex said I had toast.", "You thought I had toast.", 'Alex said “I had toast.”',
    "If I had toast, would I like it?", "Did I have toast?", "I had toast?",
    "I usually have toast.", "I wanted toast.", "You had toast.", "Nathan had toast."
  ]) eq(checkRecall(toast, priorEvidence([line])), unknownRecall, line);
});

test("conflict veto works in either order and across selected facts and user turns", () => {
  for (const other of ["I never said I had toast.", "I didn't have toast.", "I had cereal.",
    "I ate eggs.", "I am unsure about the toast.", "Actually I was wrong."]) {
    for(const pair of [["I had toast.", other], [other, "I had toast."]])
      eq(checkRecall(toast,priorEvidence(pair)),unknownRecall,other);
    eq(checkRecall(toast,recallEvidence(["Nathan had toast."],[user(other),user(ask)])),unknownRecall);
  }
  eq(checkRecall(toast,priorEvidence(["I had toast.", "I like tea."])),toast);
  eq(checkRecall(toast,priorEvidence(["I had toast for breakfast.", "I had eggs for dinner."],
    "What did I have for breakfast?")),toast);
});

test("time belongs to the request even if omitted from the answer", () => {
  for(const prompt of ["What did I eat today?", "What did I have this morning?", "What about today?"]) {
    for(const text of ["I had toast yesterday.", "I had toast.", "I had toast today.", "Yesterday I had toast."]) {
      eq(checkRecall(toast,priorEvidence([text],prompt)),unknownRecall,text);
      eq(checkRecall(toast,[text],prompt),unknownRecall);
    }
  }
  eq(checkRecall(toast,priorEvidence(["I had toast yesterday."])),unknownRecall);
  eq(checkRecall("I remember you had toast today.",["I had toast."]),unknownRecall);
  eq(checkRecall(toast,recallEvidence([], [user("I had toast today. What did I eat today?")])),toast);
  eq(checkRecall(toast,recallEvidence([], [user("I had toast yesterday. What did I eat today?")])),unknownRecall);
});

test("oatmeal and oats are a bounded meal paraphrase, not generic word overlap", () => {
  const oats="I remember you had oats.";
  for (const text of ["I had oatmeal.", "I ate oatmeal.", "I had oats."])
    eq(checkRecall(oats,priorEvidence([text])),oats);
  eq(checkRecall(oats,["Nathan had oatmeal."]),oats);
  eq(checkRecall(oats,["I had oatmeal cookies."]),unknownRecall);
  eq(checkRecall(oats,["I bought oats."]),unknownRecall);
  eq(checkRecall(oats,["I had oatmeal.", "I never had oats."]),unknownRecall);
  eq(checkRecall("You said you like oats.",["Nathan likes oatmeal."]),unknownRecall);
});

test("assistant echoes, unrelated facts and the user's question cannot establish an event", () => {
  const inputs = recallEvidence(["Nathan likes toast.", "Nathan plays chess."],
    [bot("I had toast."),bot(toast),user("Did I say I had toast?")]);
  eq(checkRecall(toast,inputs),unknownRecall);
  eq(checkRecall(toast,recallEvidence([], [bot("I had toast."),user("I had toast."),user(ask)])),toast);
  eq(checkRecall(toast,priorEvidence(["I had toast for dinner."],"What did I have for breakfast?")),unknownRecall);
  eq(checkRecall("I remember you like tea.",priorEvidence(["I like tea."])),unknownRecall);
});

test("discard unsupported sentence and its dependent tail without losing a good prefix", () => {
  const evidence=priorEvidence(["I had toast."]);
  eq(checkRecall(toast+" You said you had eggs. Was it nice?", evidence),toast);
  eq(checkRecall("I remember you had eggs. "+toast,evidence),unknownRecall);
  eq(checkRecall("I remember you had toast and eggs.",evidence),unknownRecall);
  eq(checkRecall("You had eggs.",evidence),unknownRecall);
  eq(checkRecall("Eggs.",evidence),unknownRecall);
  eq(checkRecall(toast+" Eggs too.",evidence),toast);
});

test("follow-ups stay conversational, including conditional suggestions", () => {
  const response="If you had more time, you could try berries.";
  eq(checkRecall(response,priorEvidence(["I like oats."],"What would you try next?")),response);
  eq(checkRecall("You can try tea.",priorEvidence([],"What did I have to do next?")),"You can try tea.");
});

test("multiple affirmative statements survive together, a qualification blocks extraction", () => {
  eq(checkRecall(toast, priorEvidence(["I like tea. I had toast."])), toast);
  eq(checkRecall(toast, priorEvidence(["I had toast. Maybe."])), unknownRecall);
  eq(checkRecall(toast, priorEvidence(["I had toast. Or did I?"])), unknownRecall);
  eq(checkRecall(toast, priorEvidence(["I had toast."],"What did I buy?")), unknownRecall);
  eq(checkRecall("Try berries.", priorEvidence(["I had toast."],"Given what I had, what would you add?")), "Try berries.");
});

test("short challenges retain the time constraint without replaying assistant claims as evidence", () => {
  const challenge = (prompt: string) => recallEvidence([], [
    user("I had toast."), bot("Okay."), user(prompt), bot(toast), user("Are you sure?")
  ]);
  eq(checkRecall(toast,challenge("What did I eat today?")),unknownRecall);
  eq(checkRecall(toast,challenge("What did I eat?")),toast);
  eq(checkRecall("I can't verify it.",challenge("What did I eat today?")), "I can't verify it.");
});
