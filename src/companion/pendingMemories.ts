import { addMemory, getMemories } from "./memory";

export type PendingMemory = {
  id: string;
  content: string;
  createdAt: string;
};

const PENDING_KEY = "ghost-pending-memories";
const MAX_PENDING = 25;

export function getPendingMemories(): PendingMemory[] {
  try {
    const saved = localStorage.getItem(PENDING_KEY);

    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (item): item is PendingMemory =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.content === "string" &&
        typeof item.createdAt === "string"
    ).slice(-MAX_PENDING);
  } catch {
    return [];
  }
}

export function suggestMemory(
  content: string
): PendingMemory | null {
  const text = content.trim();

  if (!text) return null;

  const normalized = text.toLowerCase();

  const alreadySaved = getMemories().some(
    (memory) => memory.content.trim().toLowerCase() === normalized
  );

  const alreadyPending = getPendingMemories().some(
    (memory) => memory.content.trim().toLowerCase() === normalized
  );

  if (alreadySaved || alreadyPending) {
    return null;
  }

  const pending = getPendingMemories();

  const suggestion: PendingMemory = {
    id: crypto.randomUUID(),
    content: text,
    createdAt: new Date().toISOString(),
  };

  pending.push(suggestion);

  localStorage.setItem(
    PENDING_KEY,
    JSON.stringify(pending.slice(-MAX_PENDING))
  );

  return suggestion;
}

export function approveMemory(id: string): boolean {
  const pending = getPendingMemories();
  const selected = pending.find((memory) => memory.id === id);

  if (!selected) return false;

  addMemory(selected.content, "automatic");
  rejectMemory(id);

  return true;
}

export function rejectMemory(id: string): void {
  const remaining = getPendingMemories().filter(
    (memory) => memory.id !== id
  );

  localStorage.setItem(
    PENDING_KEY,
    JSON.stringify(remaining)
  );
}