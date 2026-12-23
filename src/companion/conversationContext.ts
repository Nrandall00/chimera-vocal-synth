type Row = { content: string };
const topics = [
  /\b(magic|mtg|commander|decks?|cards?|oozes?)\b/i,
  /\b(blender|sculpt\w*|3d|modelling|modeling)\b/i,
  /\b(gis|housing|mapping|planning|brownfields?|redevelopment|economic development)\b/i,
  /\b(music\w*|songs?|labounty|listen\w*)\b/i,
  /\b(electronics?|robots?|robotics|arduino|hardware|circuits?)\b/i,
  /\b(powershell|vs code|debug\w*|troubleshoot\w*)\b/i,
];
const name = /\bprefers? to be called\b/i;
// Match complete requests only. Extra detail can change a greeting into a follow-up.
function normalize(input: string) {
  return input.toLowerCase().replace(/’/g, "'").replace(/[.,!?]+/g, " ").trim().replace(/\s+/g, " ");
}
function standalone(q: string) {
  return q.replace(/^please /, "").replace(/^(?:hi|hello|hey|yo) (?:there |man )?/, "")
    .replace(/^(?:ghost|buddy) /, "").replace(/ (?:ghost|buddy|please)$/, "");
}
const greeting = /^(?:hi|hello|hey|yo|good morning|good afternoon|good evening|how are you(?: doing| feeling)?|how's (?:it going|everything(?: going)?|your day(?: going)?)|how have you been|what's up)(?: today| tonight| this morning)?$/;

function profile(q: string) {
  const recall = q.replace(/ (?:without guessing|without making assumptions|without assumptions)$/, "")
    .replace(/ list everything(?: you know)?$/, "").replace(/^(?:can|could) you /, "");
  return /^what (?:do you (?:know|remember)|have you (?:learned|saved)) about me(?: as a person| so far)?$/.test(recall)
    || /^(?:tell me|list|summarize) (?:everything|what) you (?:know|remember) about me$/.test(recall)
    || /^(?:what are my saved memories|tell me about myself|list (?:all )?my saved memories)$/.test(recall);
}

function identity(q: string) {
  return /^(?:who are you|what are you like|tell me about yourself|how would you describe yourself)$/.test(q)
    || /^(?:how would you describe|describe|what's|what is) (?:your|my) personality(?: like)?$/.test(q)
    || /^(?:what makes your personality different from mine|how is your personality different from mine|how are you different from me|how do our personalities differ)$/.test(q);
}

function ownInterest(q: string) {
  const ask = q.replace(/ and why$/, "");
  return /^if you could (?:develop|choose|pick|have) (?:a|any|one) hobby(?: of your own)? what would (?:it be|you (?:pick|choose))$/.test(ask)
    || /^what (?:hobby|hobbies) would you (?:choose|pick|have|take up)(?: for yourself)?$/.test(ask)
    || /^what (?:do you|would you) do for fun$/.test(ask)
    || /^(?:what are your (?:own )?|do you have (?:any )?)(?:interests|hobbies)(?: of your own)?$/.test(ask);
}

// Local help only. These patterns never turn a natural-language request into a command.
export function capabilityReply(input: string, enabled: boolean): string | undefined {
  const q = standalone(normalize(input));
  if (/^(?:can you|could you|are you able to) (?:search|browse|access|use) (?:the )?(?:web|internet|net)(?: for me| right now)?$/.test(q)
    || /^do you have (?:internet access|web access|web search|access to the internet)$/.test(q)
    || /^can you (?:search online|do a web search|look (?:things|stuff) up online)$/.test(q)
    || /^(?:is web search (?:available|enabled)|how (?:do i|can i) (?:use |enable )?(?:web search|\/web))$/.test(q)) {
    return (enabled ? "Yes. " : "Web search is off. Type /web on to enable it. ") +
      "Use /web followed by your query. I ask for confirmation before sending it to Mwmbl. This message didn't run a search.";
  }
  const sense = q.replace(/ right now$/, "");
  if (/^can you (?:see (?:me|my screen|my desktop|my camera)|hear me|access my (?:camera|microphone))$/.test(sense)
    || /^what(?: can you see|'s| is) on my screen$/.test(sense)) {
    return "This message came through as text only. You can check device and screen sharing status in Ghost controls.";
  }
}

export function selectContext(input: string, rows: readonly Row[]) {
  const q = normalize(input);
  const short = standalone(q);
  const facts = rows.map(row => row.content);
  const names = facts.filter(f => name.test(f)).slice(-1);
  const other = facts.filter(f => !name.test(f));
  if (profile(short)) {
    // Quote saved records directly. Avoid reintroducing the profile through chat history.
    const sample = [...names];
    for (const pattern of [/\bworks? (in|as|at)\b/i, /\b(enjoys?|loves?|plays?)\b/i,
      /\b(favorite|favourite)\b/i, /\bprefers?\b/i]) {
      const match = [...other].reverse().find(f => pattern.test(f) && !sample.includes(f));
      if (match) sample.push(match);
    }
    for (const fact of [...other].reverse()) {
      if (sample.length >= 5) break;
      if (!sample.includes(fact)) sample.push(fact);
    }
    return { mode: "profile", facts: sample, useHistory: false, instruction: "" };
  }
  if (greeting.test(q) || greeting.test(short) || /^(?:hi|hello|hey|yo) (?:there|man|buddy|ghost)$/.test(q)) return {
    mode: "greeting", facts: names, useHistory: false,
    instruction: "Give a simple, friendly greeting in one sentence. Skip hobbies and projects.",
  };
  if (ownInterest(short)) return {
    mode: "independent", facts: [], useHistory: false,
    instruction: "Give a hypothetical choice and your own reason. Leave Nathan's interests out of it.",
  };
  if (identity(short)) {
    return { mode: "identity", facts: [...names, ...other.filter(f => /\b(prefers?|likes?|enjoys?|dislikes?)\b/i.test(f)).slice(-2)],
      useHistory: false, instruction: "Describe your conversational style. Compare it only with stated user preferences. Avoid invented observations." };
  }
  const groups = topics.filter(re => re.test(q));
  const terms = new Set(q.match(/[\p{L}\p{N}]{4,}/gu)?.filter(t =>
    !/^(?:about|that|this|what|which|some|know|have|want|like|your|could|would|nathan|ghost|enjoy|project|with|when|from|remember|favorite|prefer|give|tell|really|more|should|does|help)$/.test(t)) ?? []);
  const project = /\b(project|projects)\b/.test(q) && /\b(suggest|recommend|idea|ideas|creative)\b/.test(q);
  const ranked = other.map((fact, i) => {
    const words = new Set(fact.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const score = [...terms].filter(t => words.has(t)).length * 3 +
      groups.filter(g => g.test(fact)).length * 2 +
      (project && /\b(build\w*|creat\w*|enjoys|interested|passionate)\b/i.test(fact) ? 1 : 0);
    return { fact, score, i };
  }).filter(row => row.score > 0).sort((a,b) => b.score - a.score || b.i - a.i);
  return { mode: project ? "project" : "chat", facts: [...names, ...ranked.slice(0, 4).map(r => r.fact)],
    useHistory: !project || /\b(that|this|it|those|these|them|earlier|above|another|instead|previous|same|again|second|first|last|more|discussed|mentioned)\b/.test(q),
    instruction: project ? "Suggest a concrete project using one or two relevant interests. Describe it as a new idea." : "" };
}

export function profileReply(facts: string[], request = "") {
  if (!facts.length) return "I have no usable saved facts. You can check Review memory.";
  const full = /\b(?:everything|all|every)\b/i.test(request);
  const intro = full
    ? "For the full list, open Review memory and look under Saved memories. Here’s a short sample. "
    : "Here’s a sample from your saved memories. ";
  return intro + facts.map(f => /[.!]$/.test(f) ? f : f + ".").join(" ");
}
