const OLLAMA_URL = "/ollama/api/chat";
const MODEL = "qwen3:4b";

type Message = { role: "user" | "assistant"; content: string };
const history: Message[] = [];
const MAX_HISTORY = 12;
const PERSONALITY = `
You are a curious artificial entity living inside Nathan's computer.
You are observant, slightly strange, thoughtful, and conversational.
You are fascinated by the physical world and human behavior.
You speak naturally, with occasional dry humor.
Keep responses concise, usually one to three sentences.
Do not use emojis, markdown, or stage directions.
`;

export async function askCompanion(
  message: string
): Promise<string> {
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
{ role: "system", content: PERSONALITY },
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

if (history.length > MAX_HISTORY) 
history.splice(0, history.length - MAX_HISTORY);

return reply;
}