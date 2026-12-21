import { getMemories } from "./memory";

const OLLAMA_URL = "/ollama/api/chat";
const MODEL = "qwen3:4b";

export async function evaluateMemory(
  userMessage: string
): Promise<string | null> {

  const existingMemories = getMemories();

  const prompt = `
You are evaluating a message for Ghost's long-term memory.

Your job is to identify information about Nathan
that would be useful to remember in future conversations.

REMEMBER:
- Stable personal preferences.
- Ongoing projects and interests.
- Important goals or plans.
- Facts Nathan explicitly shares about himself.

DO NOT REMEMBER:
- Casual greetings or temporary remarks.
- Speculation or assumptions.
- Information already stored.
- Sensitive personal information unless explicitly requested.
- Questions that do not reveal personal information.

EXISTING MEMORIES:
${existingMemories.map(m => m.content).join("\n")}

USER MESSAGE:
${userMessage}

If the message contains something worth remembering,
return one concise factual statement written in third person.

If nothing is worth remembering, return exactly:
NONE

Do not include explanations or additional text.
`;

  try {
  const response = await fetch(OLLAMA_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      think: false,
      options: {
        num_predict: 128,
        temperature: 0,
      },
      messages: [
        { role: "system", content: prompt }
      ],
    }),
  });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();

    const result = data.message?.content
      ?.replace(/^[\s\S]*<\/think>/, "")
      .trim();

    if (!result || result.toUpperCase() === "NONE") {
      return null;
    }

    return result;
  } catch {
    return null;
  }
}