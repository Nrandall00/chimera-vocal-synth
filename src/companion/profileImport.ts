import { getMemories, MEMORY_KEY, type GhostMemory } from "./memory.ts";
import { getPendingMemories } from "./pendingMemories.ts";
import { validFactText, factKey, hasMemoryOptOut } from "./memoryFacts.ts";
import { requireMemoryOwner } from "./memoryOwnership.ts";
import { writeRecords } from "./memoryStorage.ts";

export function profileRows(text: string, existing: readonly { content: string }[]) {
  const seen = new Set(existing.map(row => factKey(row.content)));
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(content => {
    const key = factKey(content);
    const reason = !validFactText(content) || hasMemoryOptOut(content)
      ? "Check wording" : seen.has(key) ? "Duplicate" : "";
    if (!reason) seen.add(key);
    return { content, reason };
  });
}

export function saveProfile(selected: string[]) {
  requireMemoryOwner();
  const saved = getMemories();
  const rows = profileRows(selected.join("\n"), [...saved, ...getPendingMemories()]);
  if (!rows.length || rows.length !== selected.length ||
      rows.some((r, i) => r.reason || r.content !== selected[i])) {
    throw new Error("Selection changed or contains an invalid fact. Review again.");
  }
  const additions: GhostMemory[] = rows.map(({ content }) => ({
    content, id: crypto.randomUUID(), source: "explicit", createdAt: new Date().toISOString()
  }));
  writeRecords(MEMORY_KEY, [...saved, ...additions]);
}
