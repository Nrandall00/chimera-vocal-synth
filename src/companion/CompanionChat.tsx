import { useState } from "react";
import {
  askCompanion,
  processConversationMemory,
} from "./brain.ts";
import { companionSpeak } from "./voice.ts";
import { useCompanionExpression } from "./expression.ts";
import { speakingNow } from "../ui/speech.ts";
import { MemoryPanel } from "./MemoryPanel.tsx";

async function waitForSpeech(): Promise<void> {
  const deadline = Date.now() + 30000;

  while (Date.now() < deadline) {
    if (!speakingNow()) return;

    await new Promise<void>((resolve) =>
      setTimeout(resolve, 100)
    );
  }
}
export function CompanionChat() {
const companionState = useCompanionExpression((s) => s.state);
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendMessage() {
    const text = message.trim();
    if (!text || busy) return;

    setBusy(true);
useCompanionExpression.getState().setState("thinking");
    setError("");
    setReply("");

    try {
      const response = await askCompanion(text);

      if (!response) {
        throw new Error("The AI returned an empty response.");
      }

      setReply(response);

useCompanionExpression.getState().setState("speaking");

      await companionSpeak(response);
await waitForSpeech();

useCompanionExpression.getState().setState("idle");

// Evaluate memories after Ghost finishes speaking.
void processConversationMemory(text);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
useCompanionExpression.getState().setState("idle");
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: "12px", border: "1px solid #555", marginTop: "12px" }}>
      <h3>Companion Chat</h3>
<p>Current state: <strong>{companionState}</strong></p>

      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Say something to your companion..."
        rows={3}
        style={{ width: "100%", boxSizing: "border-box" }}
      />

      <button
        type="button"
        onClick={() => void sendMessage()}
        disabled={busy || !message.trim()}
      >
        {busy ? "Thinking..." : "Ask Companion"}
      </button>

      {reply && <p><strong>Companion:</strong> {reply}</p>}
      {error && <p style={{ color: "salmon" }}>{error}</p>}

      <MemoryPanel />
    </div>
  );
}