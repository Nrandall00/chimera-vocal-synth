import { useState } from "react";
import {
  getPendingMemories,
  approveMemory,
  rejectMemory,
} from "./pendingMemories";
import {
  getMemories,
  deleteMemory,
} from "./memory";

export function MemoryPanel() {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(getPendingMemories);
  const [saved, setSaved] = useState(getMemories);

  function refresh() {
    setPending(getPendingMemories());
    setSaved(getMemories());
  }

  function approve(id: string) {
    approveMemory(id);
    refresh();
  }

  function reject(id: string) {
    rejectMemory(id);
    refresh();
  }

  function forget(id: string) {
    deleteMemory(id);
    refresh();
  }
    function exportMemories() {
    const keys = [
      "ghost-conversation-history",
      "ghost-long-term-memory",
      "ghost-pending-memories",
    ];

    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      storage: Object.fromEntries(
        keys.map((key) => [key, localStorage.getItem(key)])
      ),
    };

    const blob = new Blob(
      [JSON.stringify(backup, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `Ghost-Memories-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div style={{
      marginTop: 12,
      padding: 12,
      border: "1px solid #555",
      borderRadius: 6,
    }}>
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          refresh();
        }}
      >
        {open ? "Hide Memory" : "Memory"}
        {pending.length > 0 ? ` (${pending.length})` : ""}
      </button>

      {open && (
        <div style={{ marginTop: 12 }}>
          <h4>Suggested Memories</h4>

          {pending.length === 0 && (
            <p>No pending memories.</p>
          )}

          {pending.map((memory) => (
            <div key={memory.id} style={{ marginBottom: 12 }}>
              <p>{memory.content}</p>

              <button
                type="button"
                onClick={() => approve(memory.id)}
              >
                Remember
              </button>

              <button
                type="button"
                onClick={() => reject(memory.id)}
                style={{ marginLeft: 8 }}
              >
                Dismiss
              </button>
            </div>
          ))}

          <h4>Saved Memories</h4>

          {saved.length === 0 && (
            <p>Ghost hasn't saved any memories yet.</p>
          )}

          {saved.map((memory) => (
            <div key={memory.id} style={{ marginBottom: 12 }}>
              <p>{memory.content}</p>

              <button
                type="button"
                onClick={() => forget(memory.id)}
              >
                Forget
              </button>
            </div>
          ))}

          <button type="button" onClick={refresh}>
            Refresh Memories
          </button>
          
                    <button
            type="button"
            onClick={exportMemories}
            style={{ marginLeft: 8 }}
          >
            Export Memories
          </button>

        </div>
      )}
    </div>
  );
}