export type GhostMemory = {
  id: string;
  content: string;
  createdAt: string;
  source: "explicit" | "automatic";
};

const MEMORY_KEY = "ghost-long-term-memory";
const MAX_MEMORIES = 100;

export function getMemories(): GhostMemory[] {
  try {
    const saved = localStorage.getItem(MEMORY_KEY);

    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);

    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item): item is GhostMemory =>
          typeof item === "object" &&
          item !== null &&
          typeof item.id === "string" &&
          typeof item.content === "string" &&
          typeof item.createdAt === "string" &&
          (item.source === "explicit" ||
            item.source === "automatic")
      )
      .slice(-MAX_MEMORIES);
  } catch {
    return [];
  }
}

export function addMemory(
  content: string,
  source: "explicit" | "automatic"
): GhostMemory {
  const memories = getMemories();

  const memory: GhostMemory = {
    id: crypto.randomUUID(),
    content: content.trim(),
    createdAt: new Date().toISOString(),
    source,
  };

  memories.push(memory);

  localStorage.setItem(
    MEMORY_KEY,
    JSON.stringify(memories.slice(-MAX_MEMORIES))
  );

  return memory;
}

export function deleteMemory(id: string): void {
  const memories = getMemories().filter(
    (memory) => memory.id !== id
  );

  localStorage.setItem(
    MEMORY_KEY,
    JSON.stringify(memories)
  );
}

export function clearMemories(): void {
  localStorage.removeItem(MEMORY_KEY);
}