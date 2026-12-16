const OLLAMA_URL = "/ollama/api/chat";
const MODEL = "qwen3:4b";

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

  return data.message.content.replace(/^[\s\S]*<\/think>/, "").trim();
}