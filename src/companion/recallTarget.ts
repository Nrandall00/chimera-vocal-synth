// Closed set of personal lookups. Opaque recall requests abstain rather than
// letting an unmarked one-word answer through. Ordinary advice stays in chat.
export type Target = { verbs: string[]; slot?: string; field?: string };

const actions: Record<string, string[]> = {
  eat: ["ate","had"], ate: ["ate","had"], have: ["had","ate","drank"], had: ["had","ate","drank"],
  drink: ["drank"], drank: ["drank"], buy: ["bought"], bought: ["bought"], purchase: ["bought"],
  purchased: ["bought"], order: ["ordered"], ordered: ["ordered"], wear: ["wore"], wore: ["wore"],
  watch: ["watched"], watched: ["watched"], visit: ["visited"], visited: ["visited"],
  read: ["read"], play: ["played"], played: ["played"], go: ["went to"], went: ["went to"],
};
const nouns: Record<string, string> = {
  order:"ordered", purchase:"bought", outfit:"wore", destination:"went to",
};
export const fieldKey = (text: string) => text.replace(/\bfavourite\b/g,"favorite").replace(/\bcolour\b/g,"color");

export function recallTarget(question: string): Target | undefined {
  const q = fieldKey(question.toLowerCase().replace(/’/g,"'").replace(/[,.!?]+/g," ")
    .trim().replace(/\s+/g," ").replace(/^(?:hey )?ghost /,"").replace(/^please | please$/g,""));
  const stem = q.replace(/^(?:(?:do|can|could|would) you (?:still )?(?:recall|remember|know)|(?:(?:can|could|would) you )?remind me(?: of| about)?|tell me) /,"");
  if (/^(?:what did i have to |what (?:can|should|could|would) i |how (?:do|can) i )/.test(stem)) return;
  const personal = /^(?:(?:what|who|where)(?:'s| is| was| are| were) my |(?:what|who|where) my |my )(.+)$/.exec(stem);
  if (personal && (stem !== q || !q.startsWith("my "))) {
    const name = personal[1].replace(/ (?:is|was|again)$/,"");
    if (/^(?:next (?:step|move)|(?:best |other )?options?|previous question|last question|choices?|alternatives?)\b/.test(name)) return;
    const slot = name.match(/\b(breakfast|lunch|dinner|supper)\b/)?.[1];
    if (slot) return {verbs: actions.have, slot};
    if (Object.hasOwn(nouns, name)) return {verbs:[nouns[name]]};
    return {verbs:[], field:name};
  }
  if (/^where (?:do i live|i live)$/.test(stem)) return {verbs:["live in"]};
  const action = /^(?:what|where|which)(?: (?:book|movie|game|city|place|film|show))? (?:did i (?:say i |tell you i )?|i )([a-z]+)\b/.exec(stem)?.[1];
  if (action && Object.hasOwn(actions,action)) {
    const slot = stem.match(/\b(breakfast|lunch|dinner|supper)\b/)?.[1];
    return {verbs:actions[action],slot};
  }
  if (/^(?:do|can|could) you (?:still )?(?:recall|remember) (?:what|where|when|who|which|if|whether) i\b/.test(q))
    return {verbs:[]};
}
