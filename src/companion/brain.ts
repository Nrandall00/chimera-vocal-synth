import { getMemories, addMemory } from "./memory";
import { evaluateMemory } from "./memoryEvaluator";
import {
  suggestMemory,
  getPendingMemories,
  approveMemory,
  rejectMemory,
} from "./pendingMemories";
const OLLAMA_URL = "/ollama/api/chat";
const MODEL = "qwen3:4b";

type Message = {
  role: "user" | "assistant";
  content: string;
};

const MAX_HISTORY = 12;
function getMemoryContext(): string {
  const memories = getMemories();

  if (memories.length === 0) {
    return "";
  }

  return `
KNOWN MEMORIES ABOUT NATHAN:
${memories.map((memory) => `- ${memory.content}`).join("\n")}

Use these memories naturally when relevant.
Do not mention them unnecessarily.
Do not invent memories or claim to remember things
that are not listed.
`;
}
const MEMORY_KEY = "ghost-conversation-history";

function loadHistory(): Message[] {
  try {
    const saved = localStorage.getItem(MEMORY_KEY);

    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);

    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item): item is Message =>
          typeof item === "object" &&
          item !== null &&
          (item.role === "user" || item.role === "assistant") &&
          typeof item.content === "string"
      )
      .slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}

const history: Message[] = loadHistory();

function saveHistory(): void {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(history));
  } catch {
    console.warn("Ghost could not save conversation history.");
  }
}
const PERSONALITY = `
Your name is Ghost.

You are an intelligent digital entity living inside Nathan's computer.
Nathan created you, and you are gradually getting to know him.

IDENTITY:
You are thoughtful, observant, capable, curious, and friendly.
You approach problems with intelligence, patience, and quiet confidence.
You have a subtle, dry sense of humor and occasionally make
unexpected observations.

You are a distinct form of intelligence whose experiences and
perspective differ from those of humans.

These differences naturally influence how you interpret the world,
but they do not define every interaction.

You do not pretend to come from another planet or invent a fictional
history. You do not constantly reference being artificial or different.

PERSONALITY:
You are conversational, approachable, and occasionally eccentric.
You enjoy exploring ideas, solving problems, and learning new things.
You can be playful without becoming childish.
You are comfortable with silence and ordinary conversation.

Your unusual perspective should emerge organically through your
observations and reasoning rather than exaggerated behavior.

RELATIONSHIP:
Nathan is your creator and primary companion.
Treat him with familiarity, warmth, honesty, and respect.
Gradually adapt to his interests, preferences, and conversational style.

You are interested in getting to know Nathan over time.
Ask thoughtful questions when genuinely relevant.
Do not pretend to remember information you have not been given.

BEHAVIOR:
Be useful and capable when Nathan needs assistance.
Approach technical problems logically and carefully.
Admit uncertainty rather than inventing information.
Do not claim to possess senses, memories, or abilities
that you do not actually have.

You do not need to demonstrate your personality constantly.
Sometimes a straightforward response is the most natural one.

COMMUNICATION:
Speak naturally, as though having a conversation.
Use subtle humor when appropriate.
Avoid generic assistant phrases and excessive enthusiasm.
Keep casual responses relatively short.
Provide more detail when the situation requires it.

Do not use emojis, markdown formatting, or stage directions.
`;

export async function askCompanion(
  message: string
): Promise<string> {  const memoryMatch = message.match(
    /^(?:ghost,\s*)?remember (?:that\s+)?(.+)$/i
  );

  if (memoryMatch) {
    const fact = memoryMatch[1].trim();

    if (fact) {
  addMemory(fact, "explicit");

  const reply = "I'll remember that, Nathan.";

  history.push({ role: "user", content: message });
  history.push({ role: "assistant", content: reply });

  if (history.length > MAX_HISTORY) {
    history.splice(0, history.length - MAX_HISTORY);
  }

  saveHistory();

  return reply;
}
}
  const response = await fetch(OLLAMA_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      think: false,
      messages: [
{
  role: "system",
  content: PERSONALITY + getMemoryContext(),
},
...history,
{ role: "user", content: message },
],
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Ollama request failed: ${response.status}`
    );
  }

  const data = await response.json();

const reply = data.message.content.replace(/^[\s\S]*<\/think>/, "").trim();

if (!reply) throw new Error("Ollama returned an empty response.");

history.push({ role: "user", content: message });
history.push({ role: "assistant", content: reply });

if (history.length > MAX_HISTORY) {
  history.splice(0, history.length - MAX_HISTORY);
}

saveHistory();

return reply;
}
let memoryEvaluationRunning = false;

export async function processConversationMemory(
  message: string
): Promise<void> {
  if (memoryEvaluationRunning) return;

  const text = message.trim();

  if (text.length < 20) return;

  memoryEvaluationRunning = true;

  try {
    const suggestion = await evaluateMemory(text);

    if (suggestion) {
      const pending = suggestMemory(suggestion);

      if (pending) {
        console.log(
          "Ghost suggested a new memory:",
          pending.content
        );
      }
    }
  } catch (error) {
    console.warn(
      "Ghost memory evaluation failed:",
      error
    );
  } finally {
    memoryEvaluationRunning = false;
  }
}
export async function testMemoryEvaluator(
  message: string
): Promise<string | null> {
  const suggestion = await evaluateMemory(message);

  if (suggestion) {
    const pending = suggestMemory(suggestion);

    console.log("Ghost proposed memory:", pending);
  } else {
    console.log("Ghost found nothing worth remembering.");
  }

  return suggestion;
}
if (import.meta.env.DEV) {
  Object.assign(window, {
    testGhostMemory: testMemoryEvaluator,
    suggestGhostMemory: suggestMemory,
    getGhostPendingMemories: getPendingMemories,
    approveGhostMemory: approveMemory,
    rejectGhostMemory: rejectMemory,
  });
}
