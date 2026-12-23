import { profileRows, saveProfile } from "./profileImport.ts";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { getPendingMemories, approveMemory, rejectMemory, PENDING_KEY, type PendingMemory } from "./pendingMemories.ts";
import { getMemories, updateMemory, deleteMemory, MEMORY_KEY, type GhostMemory } from "./memory.ts";
import { validFactText } from "./memoryFacts.ts";
import { memoryRevision, notifyMemoryChange, subscribeMemory } from "./memoryStorage.ts";
import { EVALUATION_KEY, memoryQueue } from "./memoryQueue.ts";

export type MemoryReview = {
  kind: "approve" | "edit" | "dismiss" | "delete";
  id: string; original: string; draft: string; error?: string;
};

function readSafely<T>(read: () => T[]): { items: T[]; error: string } {
  try { return { items: read(), error: "" }; }
  catch (err) { return { items: [], error: err instanceof Error ? err.message : "Memory storage is unavailable." }; }
}

export function MemoryPanel({ open, onOpen, review, onReview, canWrite }: {
  open: boolean; onOpen: (open: boolean) => void;
  review: MemoryReview | null; onReview: (review: MemoryReview | null) => void;
  canWrite: boolean;
}) {
  const version = useSyncExternalStore(subscribeMemory, memoryRevision);
  const pending = useMemo(() => readSafely(getPendingMemories), [version]);
  const saved = useMemo(() => readSafely(getMemories), [version]);
  const queue = useSyncExternalStore(memoryQueue.subscribe, memoryQueue.getSnapshot);
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  const rows = profileRows(draft, [...saved.items, ...pending.items]);
  const chosen = rows.filter(row => !row.reason && selected.includes(row.content));
  const locked = !canWrite || !!review || !!saved.error || !!pending.error;
  function importSelected() {
    if (locked || !chosen.length) return;
    try {
      saveProfile(chosen.map(row => row.content));
      setFeedback("Saved " + chosen.length + " selected memories.");
      setDraft("");
      setSelected([]);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not save memories.");
    }
  }
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === MEMORY_KEY || event.key === PENDING_KEY) notifyMemoryChange();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  function begin(kind: MemoryReview["kind"], item: PendingMemory | GhostMemory) {
    onReview({ kind, id: item.id, original: item.content, draft: item.content });
  }

  function confirm() {
    if (!canWrite || !review) return;
    try {
      switch (review.kind) {
        case "approve": approveMemory(review.id, review.original, review.draft); break;
        case "edit": updateMemory(review.id, review.original, review.draft); break;
        case "dismiss": rejectMemory(review.id, review.original); break;
        case "delete": deleteMemory(review.id, review.original); break;
      }
      onReview(null);
    } catch (err) {
      onReview({ ...review, error: err instanceof Error ? err.message : "Memory change failed. Your draft is retained." });
    }
    notifyMemoryChange();
  }

  function exportMemories(doc: Document) {
    try {
      // Preserve exact existing raw values, even malformed legacy records. The first three keys
      // and backup version remain unchanged; the optional queue key only contains unfinished work.
      const keys = ["ghost-conversation-history", MEMORY_KEY, PENDING_KEY, EVALUATION_KEY];
      const storage = Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)]));
      const backup = { version: 1, exportedAt: new Date().toISOString(), storage,
        ...(queue.storageError ? { evaluationWorkHeldInWindow: queue.jobs } : {}) };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = doc.createElement("a");
      link.href = url;
      link.download = `Ghost-Memories-${new Date().toISOString().slice(0, 10)}.json`;
      doc.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportError("");
    } catch { setExportError("Export failed; existing storage has not been changed."); }
  }

  function editor(item: PendingMemory | GhostMemory, isPending: boolean) {
    if (!review || review.id !== item.id) return null;
    const pendingAction = review.kind === "approve" || review.kind === "dismiss";
    if (pendingAction !== isPending) return null;
    const editing = review.kind === "approve" || review.kind === "edit";
    const stale = review.original !== item.content;
    return (
      <div>
        {editing ? <>
          <label htmlFor="ghost-memory-draft">{pendingAction ? "Review and edit candidate" : "Edit saved fact"}</label>
          <textarea id="ghost-memory-draft" rows={3} value={review.draft} onChange={(event) => onReview({ ...review, draft: event.target.value, error: undefined })} />
          {!validFactText(review.draft) && <p className="ghost-note">Enter one clear factual statement before saving.</p>}
        </> : <p>{review.kind === "delete" ? "Permanently delete this saved fact?" : "Dismiss this pending candidate?"}</p>}
        {stale && <p role="alert" className="ghost-error">This record changed. Cancel and review the current version.</p>}
        {review.error && <p role="alert" className="ghost-error">{review.error}</p>}
        <div className="ghost-actions">
          <button type="button" className="ghost-button ghost-primary" disabled={!canWrite || stale || (editing && (!validFactText(review.draft) || !!saved.error || (pendingAction && !!pending.error)))} onClick={confirm}>
            {review.kind === "approve" ? "Accept reviewed fact" : review.kind === "edit" ? "Save changes" : review.kind === "delete" ? "Confirm delete" : "Confirm dismiss"}
          </button>
          <button type="button" className="ghost-button" onClick={() => onReview(null)}>Cancel</button>
        </div>
      </div>
    );
  }

  const pendingCount = pending.error ? "unavailable" : `${pending.items.length} pending`;
  const failed = queue.jobs.filter((job) => job.status === "failed" || (job.status === "ready" && !!job.error));
  const active = queue.jobs.length - failed.length;
  const reviewExists = review && (review.kind === "approve" || review.kind === "dismiss" ? pending.items : saved.items).some((item) => item.id === review.id);
  return (
    <section className="ghost-memory" aria-label="Ghost memory">
      <button type="button" className="ghost-button" aria-expanded={open} aria-controls="ghost-memory-content" onClick={() => { onOpen(!open); notifyMemoryChange(); }}>
        {open ? "Hide memory" : "Review memory"} ({pendingCount})
      </button>
      <p role="status" className="ghost-note">{canWrite ? `Memory evaluation: ${active} unfinished, ${failed.length} need attention.` : "Memory evaluation is disabled in this tab."}</p>
      {queue.storageError && <p role="alert" className="ghost-error">{queue.storageError}</p>}
      <div id="ghost-memory-content" hidden={!open}>
        <details className="ghost-memory-item">
          <summary>Import profile</summary>
          <p>Paste one fact per line. Check only facts you want saved. Editing clears the selection.</p>
          <textarea aria-label="Profile facts" rows={5} maxLength={16000}
            style={{width:"100%", boxSizing:"border-box"}}
            value={draft} onChange={e => {
              setDraft(e.target.value); setSelected([]); setFeedback("");
            }} />
          {rows.map(({content, reason}, index) => (
            <label key={index} style={{display:"block", marginBlock:10, overflowWrap:"anywhere"}}>
              <input type="checkbox" style={{width:"auto"}} disabled={locked || !!reason}
                checked={!reason && selected.includes(content)}
                onChange={e => {
                  const checked = e.target.checked;
                  setSelected(prev => checked ? [...prev, content] : prev.filter(x => x !== content));
                }} /> {content} {reason && <strong>({reason})</strong>}
            </label>
          ))}
          <button type="button" className="ghost-button ghost-primary"
            disabled={locked || !chosen.length} onClick={importSelected}>
            Save selected ({chosen.length})
          </button>
          <p role="status">{feedback}</p>
        </details>
        <h3>Evaluation queue</h3>
        <p className="ghost-note">Facts are evaluated in the background. Nothing automatic becomes a saved memory without your review.</p>
        {queue.storageError && <button type="button" className="ghost-button" disabled={!canWrite} onClick={memoryQueue.retryStorage}>Retry queue storage</button>}
        {failed.map((job) => <div key={job.id} className="ghost-memory-item">
          <p>{job.text}</p><p role="status" className="ghost-error">{job.error}</p>
          {job.candidate && <p>Validated candidate: {job.candidate}</p>}
          <div className="ghost-actions">
            <button type="button" className="ghost-button" disabled={!canWrite || !!queue.storageError} onClick={() => memoryQueue.retry(job.id)}>{job.status === "ready" ? "Retry saving candidate" : "Retry evaluation"}</button>
            <button type="button" className="ghost-button" disabled={!canWrite || !!queue.storageError} onClick={() => memoryQueue.discard(job.id)}>Discard evaluation</button>
          </div>
        </div>)}
        {review && !reviewExists && <div role="alert" className="ghost-error">This record is no longer available. Your edit has not been saved.
          <p>{review.draft}</p><button type="button" className="ghost-button" onClick={() => onReview(null)}>Cancel review</button>
        </div>}
        <h3>Suggested memories</h3>
        {pending.error ? <p role="alert" className="ghost-error">{pending.error}</p> : pending.items.length === 0 && <p>No pending memories.</p>}
        {pending.items.map((memory) => (
          <div key={memory.id} className="ghost-memory-item">
            <p>{memory.content}</p>
            {!validFactText(memory.content) && <p className="ghost-note">Needs correction before it can be accepted.</p>}
            <div className="ghost-actions">
              <button type="button" className="ghost-button" disabled={!canWrite || !!review} onClick={() => begin("approve", memory)}>Review &amp; edit</button>
              <button type="button" className="ghost-button" disabled={!canWrite || !!review} onClick={() => begin("dismiss", memory)}>Dismiss</button>
            </div>
            {editor(memory, true)}
          </div>
        ))}
        <h3>Saved memories</h3>
        {saved.items.filter((memory) => validFactText(memory.content)).length > 100 && <p className="ghost-note">Ghost uses the latest 100 usable saved facts in its prompt. Older records are retained for review.</p>}
        {saved.error ? <p role="alert" className="ghost-error">{saved.error}</p> : saved.items.length === 0 && <p>Ghost hasn't saved any memories yet.</p>}
        {saved.items.map((memory) => (
          <div key={memory.id} className="ghost-memory-item">
            <p>{memory.content}</p>
            {!validFactText(memory.content) && <p className="ghost-note">Needs review; excluded from conversation context until corrected. Original record is preserved.</p>}
            <div className="ghost-actions">
              <button type="button" className="ghost-button" disabled={!canWrite || !!review} onClick={() => begin("edit", memory)}>Edit</button>
              <button type="button" className="ghost-button" disabled={!canWrite || !!review} onClick={() => begin("delete", memory)}>Delete</button>
            </div>
            {editor(memory, false)}
          </div>
        ))}
        <div className="ghost-actions">
          <button type="button" className="ghost-button" onClick={notifyMemoryChange}>Refresh memories</button>
          <button type="button" className="ghost-button" onClick={(event) => exportMemories(event.currentTarget.ownerDocument)}>Export memories</button>
        </div>
        {exportError && <p role="alert" className="ghost-error">{exportError}</p>}
      </div>
    </section>
  );
}
