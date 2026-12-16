import { useState } from "react";
import { askCompanion } from "./brain.ts";
import { companionSpeak } from "./voice.ts";

export function CompanionChat() {
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendMessage() {
    const text = message.trim();
    if (!text || busy) return;

    setBusy(true);
    setError("");
    setReply("");

    try {
      const response = await askCompanion(text);

      if (!response) {
        throw new Error("The AI returned an empty response.");
      }

      setReply(response);
      await companionSpeak(response);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: "12px", border: "1px solid #555", marginTop: "12px" }}>
      <h3>Companion Chat</h3>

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
    </div>
  );
}