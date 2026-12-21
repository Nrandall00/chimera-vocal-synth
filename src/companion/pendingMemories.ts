import { addMemory, getMemories } from "./memory.ts";
import { factKey, validAutomaticFact } from "./memoryFacts.ts";
import { plainRecord, readRecords, writeRecords } from "./memoryStorage.ts";
import { requireMemoryOwner } from "./memoryOwnership.ts";

export type PendingMemory = { id: string; content: string; createdAt: string };
export const PENDING_KEY = "ghost-pending-memories";

function isPending(value: unknown): value is PendingMemory {
  return plainRecord(value) && typeof value.id === "string" && typeof value.content === "string" && typeof value.createdAt === "string";
}

export function getPendingMemories(): PendingMemory[] {
  return readRecords(PENDING_KEY, isPending, "Pending memory");
}

/** Only the evaluator's validated, source-derived facts reach this function. Re-read both stores
 *  at completion time: the user may have reviewed or edited memories during the model request. */
export function suggestMemory(content: string, identity: { id: string; createdAt: string }): PendingMemory | null {
  requireMemoryOwner();
  if (!validAutomaticFact(content)) return null;
  const text = content.trim();
  const saved = getMemories();
  const pending = getPendingMemories();
  if ([...saved, ...pending].some((memory) => memory.id === identity.id || factKey(memory.content) === factKey(text))) return null;
  const suggestion = { ...identity, content: text };
  writeRecords(PENDING_KEY, [...pending, suggestion]);
  return suggestion;
}

function findPending(pending: PendingMemory[], id: string, expected: string): PendingMemory {
  const selected = pending.find((memory) => memory.id === id);
  if (!selected || selected.content !== expected) throw new Error("This pending candidate changed. Refresh and review it again.");
  return selected;
}

export function approveMemory(id: string, expected: string, edited: string): void {
  requireMemoryOwner();
  const pending = getPendingMemories();
  const selected = findPending(pending, id, expected);
  // Save first, retaining the pending identity. If removing the pending record fails, both copies
  // remain readable, and retrying the identical approval cannot create another saved record.
  addMemory(edited, "automatic", selected);
  try { writeRecords(PENDING_KEY, pending.filter((memory) => memory.id !== id)); }
  catch { throw new Error("The fact was saved, but the pending record could not be removed. Retry the same approval or explicitly dismiss the pending copy."); }
}

export function rejectMemory(id: string, expected: string): void {
  requireMemoryOwner();
  const pending = getPendingMemories();
  findPending(pending, id, expected);
  writeRecords(PENDING_KEY, pending.filter((memory) => memory.id !== id));
}
