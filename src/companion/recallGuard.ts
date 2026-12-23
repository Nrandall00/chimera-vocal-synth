import { fieldKey, recallTarget, type Target } from "./recallTarget.ts";
// Use only the inputs actually sent for this turn. Never consult storage or prior model output.
type Turn = { role: string; content: string };
export const unknownRecall = "I don’t know from what I have here.";

// Keep this narrow. Ambiguous references ("what did I say about it?") need the full dialogue.
export function emptyRecallReply(message: string, facts: readonly string[], history: readonly Turn[]) {
  if (facts.some(f => !/^Nathan prefers to be called [\p{L}-]+[.!]?$/iu.test(f)) ||
      history.some(t => t.role === "user" && t.content.trim())) return;
  const q = message.trim().toLowerCase().replace(/^(?:hey )?ghost[, ]+/, "").replace(/[?.!]+$/, "");
  const event = q.replace(/ (?:today|this morning|yesterday|last night|this afternoon|tonight)$/, "");
  if (/^(?:what did i (?:eat|drink|have|order|buy|wear|watch)|(?:do you remember|do you know|can you remember) what i (?:ate|drank|had|ordered|bought|wore|watched))(?: for (?:breakfast|lunch|dinner))?$/.test(event)
      || /^what was my (?:breakfast|lunch|dinner)$/.test(event)) return unknownRecall;
}

// Attribution checks are deliberately partial. A matching form is not proof of truth.
// Keep the current question separate from evidence, and never elevate assistant text.
type Input = { text: string; origin: "saved" | "prior" | "current" };
type Evidence = { inputs: Input[]; question: string; followUpScope?: string; priorUser?: string; request?: string };
export function recallEvidence(facts: readonly string[], turns: readonly Turn[]): Evidence {
  const inputs: Input[] = facts.map(text => ({text, origin:"saved"}));
  let question = "";
  for (const [i, turn] of turns.entries()) {
    if (turn.role !== "user") continue;
    const current = i === turns.length - 1;
    const parts = turn.content.trim().split(/(?<=[.!?])\s+|\n/);
    if (current) question = parts.find(part => recallTarget(part)) ?? parts.at(-1) ?? "";
    // A question can mention a candidate answer. It cannot corroborate itself.
    const formatting = /^(?:just )?(?:answer|reply) (?:briefly|in one word|concisely)[.!]?$/i;
    if (formatting.test(parts.at(-1) ?? "") && recallTarget(parts.at(-2) ?? "")) parts.pop();
    const last = parts.at(-1) ?? "";
    if (recallTarget(last) || (/^(?:what|when|who|where|how|do|did|can|could|why)\b/i.test(last) &&
        (parts.length === 1 || /^(?:what|how|why|where)\b/i.test(last)))) parts.pop();
    // Separate multiple assertions only when every sentence is a direct assertion.
    // A correction or uncertain qualifier keeps the whole block ineligible.
    const blocks = parts.every(part => fact(part, "user")) ? parts : [parts.join(" ")];
    for (const text of blocks) {
      if (text) inputs.push({text, origin: current ? "current" : "prior"});
    }
  }
  // A short challenge can still be about the dated event in the preceding user turn.
  // Carry that scope into verification only; never use the previous answer as evidence.
  const challenge = /^(?:why|really|are you sure|how do you know|what did you base that on|are you certain)\?*$/i;
  const priorUsers = turns.slice(0,-1).filter(t => t.role === "user").reverse();
  const previous = priorUsers.find(t => !challenge.test(clean(t.content)));
  const scope = previous?.content.split(/(?<=[.!?])\s+|\n/).find(part => recallTarget(part));
  const shift = /^(?:and|what about|how about) (today|yesterday|this morning|tonight|last night)\?*$/i.exec(clean(question));
  // A new time replaces the previous time, never the requested relation.
  const followUpScope = shift && scope
    ? clean(scope).replace(time,"").trim() + " " + shift[1]
    : challenge.test(clean(question)) ? scope ?? previous?.content : undefined;
  const priorUser = priorUsers[0]?.content;
  const last = turns.at(-1);
  return {inputs, question, followUpScope, priorUser, request:last?.role === "user" ? last.content : undefined};
}

const time = /\b(?:this morning|this afternoon|this evening|today|tonight|yesterday|tomorrow|last night|last week|this week|earlier|recently|now|then|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g;
const meal = /\b(?:breakfast|lunch|dinner|supper)\b/;
const unsafe = /[?;"“”‘’\x27]|\b(?:no|not|never|almost|allegedly|unlikely|likely|doubt|unclear|rarely|hardly|possibly|seems?|seemed|dreamt|supposedly|none|nothing|without|neither|nor|except|instead|wrong|false|incorrect|mistaken|guess\w*|assum\w*|claim\w*|said|say\w*|told|quoted?|heard|thought|think|imagine|if|wish|hope|may|might|maybe|perhaps|probably|apparently|unsure|uncertain|could|would|should|usually|sometimes|always|often|only|actually|but|or|correction|joking)\b/i;
const clean = (s:string) => s.toLowerCase().trim().replace(/[.!]+$/, "").replace(/\s+/g," ");
const objectKey = (s:string) => s === "oatmeal" ? "oats" : s;

type Fact = { verb:string; item:string; when:string; slot:string };
function fact(raw:string, subject:"saved"|"user"|"reply"):Fact | undefined {
  let s = clean(raw);
  // A possessive field is a different relation from merely liking an item.
  const named = /^(my|your|nathan's) ((?:favorite [\p{L} -]+|name|nickname|hometown|pet name)) is ([\p{L}\d -]+)$/u.exec(fieldKey(s.replace(/’/g,"'")));
  if (named && !unsafe.test(named[3]) && !named[3].match(time)) {
    const owner = named[1];
    if (subject === "reply" ? owner !== "your" : owner !== "my" && !(subject === "saved" && owner === "nathan's")) return;
    return {verb:"field",slot:named[2],item:named[3],when:""};
  }
  if (unsafe.test(s)) return;
  const dates = s.match(time) ?? [];
  if (dates.length > 1) return;
  const when = dates[0] ?? "";
  if (when && s.startsWith(when+" ")) s = s.slice(when.length+1);
  else if (when && s.endsWith(" "+when)) s = s.slice(0,-when.length-1);
  else if (when) return;
  if (subject === "reply") s = s.replace(/^having /,"you had ").replace(/^eating /,"you ate ");
  const match = /^(i|nathan|you) (had|ate|drank|bought|purchased|ordered|wore|watched|visited|read|played|went to|lives? in|likes?|loves?|prefers?|enjoys?|plays?|wants?|wanted) ([\p{L}\d -]+?)(?: for (breakfast|lunch|dinner|supper))?$/u.exec(s);
  if (!match) return;
  const [, who, action, item, slot = ""] = match;
  if (subject === "reply" ? who !== "you" : who !== "i" && !(subject === "saved" && who === "nathan")) return;
  if (/\b(?:for|on|before|after|ago|during|at|since|until|and|from|to|in|because|that|according|rather|last|this|next)\b/.test(item)) return;
  const verb = action.replace(/^purchased$/, "bought").replace(/^lives in$/, "live in").replace(/s$/, "");
  return {verb, item:/^(had|ate)$/.test(verb) ? objectKey(item) : item, when, slot};
}

function fits(claim: Fact, target: Target): boolean {
  if (target.field) return claim.verb === "field" && claim.slot === target.field;
  return target.verbs.includes(claim.verb) && (!target.slot || !claim.slot || target.slot === claim.slot);
}

function supported(claim: Fact, evidence: Evidence, target?: Target):boolean {
  if (target && !fits(claim,target)) return false;
  const q = clean(evidence.followUpScope ?? evidence.question);
  const times = q.replace(/\b(?:say|tell you|mention) earlier\b/, "").match(time) ?? [];
  const event = /^(had|ate|drank|ordered|bought|watched|wore|wanted|visited|played|went to|read)$/.test(claim.verb);
  if (!event && target && times.length) return false;
  if (event && (times.length > 1 || (times[0] && claim.when && times[0] !== claim.when))) return false;
  const requiredTime = claim.when || (event ? times[0] : "") || "";
  if (event && /\b(?:last|ago|before|after|other day|week|month|year|on \d|on the|at \d)\b/.test(q)) return false;
  if (/\bwhat (?:did i (?:eat|have|drink)|i (?:had|ate|drank))\b/.test(q) && !/^(had|ate|drank)$/.test(claim.verb)) return false;
  if (/\bwhat did i eat\b/.test(q) && claim.verb === "drank") return false;
  if (/\bwhat did i drink\b/.test(q) && claim.verb === "ate") return false;
  const slot = target?.slot || target?.field || (claim.verb === "field" ? claim.slot : q.match(meal)?.[0]) || "";
  if (slot && claim.verb !== "field" && (!/^(had|ate|drank)$/.test(claim.verb) || (claim.slot && claim.slot !== slot))) return false;
  let found = false;
  for (const {text,origin} of evidence.inputs) {
    const src = fact(text,origin === "saved" ? "saved" : "user");
    if (!src) {
      // Never mine a fragment of a denial, quotation, qualified or compound statement.
      const line = clean(text).replace(/\boatmeal\b/g,"oats");
      if ((" " + line.replace(/[^\p{L}\d-]+/gu," ") + " ").includes(" " + claim.item + " ") || ((slot || claim.slot) && line.includes(slot || claim.slot))
          || /^(?:no[,.! ]|no$|actually|correction|i (?:didn't|did not|never)\s*$)/.test(line)) return false;
      continue;
    }
    const sameEvent = /^(had|ate)$/.test(src.verb) && /^(had|ate)$/.test(claim.verb);
    if (src.verb !== claim.verb && !sameEvent) continue;
    if ((slot || claim.slot) && src.slot && src.slot !== (slot || claim.slot)) continue;
    if (src.item !== claim.item) {
      if ((event || claim.verb === "field" || claim.verb === "live in") && (src.slot === (slot || claim.slot) || !src.slot || !(slot || claim.slot))) return false;
      continue;
    }
    // History and saved facts carry no trustworthy event timestamps. Relative
    // references can only be anchored within the same message.
    if (src.when !== requiredTime || (src.when && origin !== "current")) continue;
    if (src.when && !/^(today|this morning|this afternoon|this evening|tonight|yesterday|last night)$/.test(src.when)) continue;
    if ((slot || claim.slot) && src.slot !== (slot || claim.slot)) continue;
    if (src.verb !== claim.verb && !(sameEvent && (claim.verb === "had" || src.slot || src.item === "oats"))) continue;
    found = true;
  }
  return found;
}

const attribution = /\b(?:i (?:remember|recall)(?: you (?:saying|telling me|mentioning|said|told me|mentioned))?|you (?:once |previously |earlier )?(?:told me|mentioned|said|shared)|you['’]ve (?:told me|mentioned|said))(?: that)?[,:]?\s+/i;
const directEvent = /^\s*(?:you (?:had|ate|drank|bought|purchased|ordered|wore|watched|visited|played|went to|live in)|your favou?rite [\p{L} -]+ is)\b/iu;

// A fragment can only name the complete value of an independently parsed
// statement for the requested relation. Never search raw transcript substrings.
function supportedFragment(sentence: string, target: Target, evidence: Evidence): boolean {
  const value = clean(sentence);
  if (!value || unsafe.test(value)) return false;
  return evidence.inputs.some(({text,origin}) => {
    const src = fact(text,origin === "saved" ? "saved" : "user");
    if (!src || !fits(src,target)) return false;
    const key = /^(had|ate)$/.test(src.verb) ? objectKey(value) : value;
    return key === src.item && supported(src,evidence,target);
  });
}

// Report a prior mention, never a calendar event. Require a standalone
// follow-up and a complete first-person meal statement in the last user turn.
// Do not strip dates from general evidence or promote an assistant's answer.
function mealMention(answer: string, evidence: Evidence): string | undefined {
  if (!answer.trim() || !evidence.priorUser || evidence.followUpScope || evidence.request?.trim() !== evidence.question) return;
  const lookup = /^what did i (?:eat|have)(?: for (breakfast|lunch|dinner|supper))?\??$/i.exec(evidence.question);
  if (!lookup) return;
  const src = fact(evidence.priorUser, "user");
  if (!src || !src.slot || !/^(ate|had)$/.test(src.verb) ||
      !/^(this morning|this afternoon|this evening|today|yesterday|last night|tonight)$/.test(src.when)) return;
  if (lookup[1] && lookup[1].toLowerCase() !== src.slot) return;
  // Keep the original food wording, including oatmeal. Limit output to a short noun-like span.
  const item = clean(evidence.priorUser).match(/\bi (?:had|ate) ([\p{L}-]+(?: [\p{L}-]+){0,3}) for /u)?.[1];
  if (!item || objectKey(item) !== src.item) return;
  for (const {text,origin} of evidence.inputs) {
    const other = fact(text,origin === "saved" ? "saved" : "user");
    if (other) {
      if (/^(had|ate|drank)$/.test(other.verb) && other.item !== src.item) return unknownRecall;
    } else if (meal.test(clean(text)) || clean(text).replace(/\boatmeal\b/g,"oats").includes(src.item) ||
               /\b(?:ate|eat|eaten|had|food|meal|skip(?:ped)?)\b/i.test(text) ||
               /^(?:actually|correction|wrong|no|i (?:didn['’]t|did not|never|was wrong))\b/i.test(text)) return unknownRecall;
  }
  const value = clean(answer).replace(/^(?:you (?:had|ate)|you previously mentioned) /,"");
  const abstained = /^(?:i don['’]t know(?: from what i have here)?|i['’]m not sure)$/i.test(clean(answer));
  const reply = fact(answer, "reply");
  const matches = reply && !reply.when && /^(had|ate)$/.test(reply.verb) &&
    reply.slot === src.slot && reply.item === src.item;
  if (!abstained && !matches && objectKey(value) !== src.item) return unknownRecall;
  return "You previously mentioned " + item + ".";
}

export function checkRecall(answer:string, source:Evidence | readonly string[], question?:string):string {
  const evidence: Evidence = "inputs" in source ? {...source,question:question ?? source.question}
    : {...recallEvidence(source,[]),question:question ?? ""};
  const mention = mealMention(answer,evidence);
  if (mention) return mention;
  const target = recallTarget(evidence.followUpScope ?? evidence.question);
  let end = 0;
  for (const sentence of answer.split(/(?<=[.!?])\s+|\n/)) {
    const marker = attribution.exec(sentence);
    const direct = directEvent.exec(sentence);
    const start = marker ? marker.index + marker[0].length : direct?.index;
    if (start !== undefined) {
      if (marker && marker.index && !/^\s*(?:as |yes,? |earlier,? )?$/i.test(sentence.slice(0, marker.index)))
        return answer.slice(0,end).trim() || unknownRecall;
      const parsed = fact(sentence.slice(start), "reply");
      if (!parsed || !supported(parsed,evidence,target)) return answer.slice(0,end).trim() || unknownRecall;
    } else if (target && sentence.trim() && !supportedFragment(sentence,target,evidence)) {
      if (evidence.followUpScope && /^i(?: (?:can['’]t|cannot) verify (?:it|that)| don['’]t know|['’]m not sure)$/i.test(clean(sentence)))
        return answer.slice(0,answer.indexOf(sentence,end) + sentence.length).trim();
      // Do not let a terse guess or a second, ungrounded detail bypass the guard.
      return answer.slice(0,end).trim() || unknownRecall;
    }
    end = answer.indexOf(sentence,end) + sentence.length;
  }
  return answer;
}
