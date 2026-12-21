import { factKey, requireFactText, validFactText } from "./memoryFacts.ts";
import { plainRecord, readRecords, writeRecords } from "./memoryStorage.ts";
import { requireMemoryOwner } from "./memoryOwnership.ts";

export type GhostMemory = {
  id: string;
  content: string;
  createdAt: string;
  source: "explicit" | "automatic";
};

export const MEMORY_KEY = "ghost-long-term-memory";

function isMemory(value: unknown): value is GhostMemory {
  return plainRecord(value) && typeof value.id === "string" && typeof value.content === "string"
    && typeof value.createdAt === "string" && (value.source === "explicit" || value.source === "automatic");
}

export function getMemories(): GhostMemory[] {
  return readRecords(MEMORY_KEY, isMemory, "Saved memory");
}

// Retain the old prompt-size policy without using it as a destructive storage cap.
export function getContextMemories(): GhostMemory[] {
  return getMemories().filter((memory) => validFactText(memory.content)).slice(-100);
}

/** Explicit user commands or explicitly approved candidates only. Never evict an older record. */
export function addMemory(content: string, source: GhostMemory["source"], identity?: { id: string; createdAt: string }): GhostMemory {
  requireMemoryOwner();
  const text = requireFactText(content);
  const memories = getMemories();
  const sameId = identity && memories.find((memory) => memory.id === identity.id);
  if (sameId) {
    // Retrying a partial approval after the saved write succeeded is idempotent.
    if (sameId.content !== text || sameId.source !== source) throw new Error("This candidate was already saved with different text. Review the saved fact and dismiss the pending copy explicitly.");
    return sameId;
  }
  const duplicate = memories.find((memory) => factKey(memory.content) === factKey(text));
  if (duplicate) {
    if (source === "explicit") return duplicate;
    throw new Error("This fact is already saved. Edit the candidate or dismiss it explicitly.");
  }
  const memory: GhostMemory = {
    id: identity?.id ?? crypto.randomUUID(),
    content: text,
    createdAt: identity?.createdAt ?? new Date().toISOString(),
    source,
  };
  writeRecords(MEMORY_KEY, [...memories, memory]);
  return memory;
}

function findCurrent(memories: GhostMemory[], id: string, expected: string): GhostMemory {
  const memory = memories.find((item) => item.id === id);
  if (!memory || memory.content !== expected) throw new Error("This saved fact changed. Refresh and review it again.");
  return memory;
}

export function updateMemory(id: string, expected: string, content: string): void {
  requireMemoryOwner();
  const text = requireFactText(content);
  const memories = getMemories();
  const current = findCurrent(memories, id, expected);
  if (memories.some((memory) => memory.id !== id && factKey(memory.content) === factKey(text))) throw new Error("Another saved fact already contains this text.");
  if (current.content === text) return;
  writeRecords(MEMORY_KEY, memories.map((memory) => memory.id === id ? { ...memory, content: text } : memory));
}

export function deleteMemory(id: string, expected: string): void {
  requireMemoryOwner();
  const memories = getMemories();
  findCurrent(memories, id, expected);
  writeRecords(MEMORY_KEY, memories.filter((memory) => memory.id !== id));
}
