import { useEffect, useState } from "react";
import { getPendingMemories, approveMemory, rejectMemory } from "./pendingMemories";
import { getMemories, deleteMemory } from "./memory";

export function MemoryPanel({ open, onOpen, revision }: {
  open: boolean; onOpen: (open: boolean) => void; revision: number;
}) {
  const [pending, setPending] = useState(getPendingMemories);
  const [saved, setSaved] = useState(getMemories);

  function refresh() {
    setPending(getPendingMemories());
    setSaved(getMemories());
  }

  useEffect(refresh, [revision]);

  function approve(id: string) { approveMemory(id); refresh(); }
  function reject(id: string) { rejectMemory(id); refresh(); }
  function forget(id: string) { deleteMemory(id); refresh(); }

  function exportMemories(doc: Document) {
    const keys = ["ghost-conversation-history", "ghost-long-term-memory", "ghost-pending-memories"];
    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      storage: Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = doc.createElement("a");
    link.href = url;
    link.download = `Ghost-Memories-${new Date().toISOString().slice(0, 10)}.json`;
    doc.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="ghost-memory" aria-label="Ghost memory">
      <button type="button" className="ghost-button" aria-expanded={open} aria-controls="ghost-memory-content" onClick={() => { onOpen(!open); refresh(); }}>
        {open ? "Hide memory" : "Review memory"} ({pending.length} pending)
      </button>
      <div id="ghost-memory-content" hidden={!open}>
        <h3>Suggested memories</h3>
        {pending.length === 0 && <p>No pending memories.</p>}
        {pending.map((memory) => (
          <div key={memory.id} className="ghost-memory-item">
            <p>{memory.content}</p>
            <div className="ghost-actions">
              <button type="button" className="ghost-button" onClick={() => approve(memory.id)}>Remember</button>
              <button type="button" className="ghost-button" onClick={() => reject(memory.id)}>Dismiss</button>
            </div>
          </div>
        ))}
        <h3>Saved memories</h3>
        {saved.length === 0 && <p>Ghost hasn't saved any memories yet.</p>}
        {saved.map((memory) => (
          <div key={memory.id} className="ghost-memory-item">
            <p>{memory.content}</p>
            <button type="button" className="ghost-button" onClick={() => forget(memory.id)}>Forget</button>
          </div>
        ))}
        <div className="ghost-actions">
          <button type="button" className="ghost-button" onClick={refresh}>Refresh memories</button>
          <button type="button" className="ghost-button" onClick={(event) => exportMemories(event.currentTarget.ownerDocument)}>Export memories</button>
        </div>
      </div>
    </section>
  );
}
