import { requireMemoryOwner } from "./memoryOwnership.ts";

// Keep original keys and shapes. Do not trim arrays, drop unknown properties, repair corrupt
// storage or substitute [] for malformed data: any subsequent write must fail closed.
export type RecordWithId = { id: string };

export function parseRecords<T extends RecordWithId>(raw: string | null, guard: (value: unknown) => value is T, label: string): T[] {
  if (raw === null) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error(`${label} storage is unreadable. It has not been changed; export a backup before repairing it.`); }
  if (!Array.isArray(parsed) || !parsed.every(guard) || new Set(parsed.map((item) => item.id)).size !== parsed.length) {
    throw new Error(`${label} storage contains unexpected or duplicate records. It has not been changed; export a backup before repairing it.`);
  }
  return parsed;
}

export function readRecords<T extends RecordWithId>(key: string, guard: (value: unknown) => value is T, label: string): T[] {
  return parseRecords(localStorage.getItem(key), guard, label);
}

let version = 0;
const listeners = new Set<() => void>();
export const memoryRevision = () => version;
export function subscribeMemory(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function notifyMemoryChange() {
  version++;
  // A listener must never turn a completed storage write into an apparent write failure.
  for (const listener of listeners) { try { listener(); } catch { /* subscriber failed */ } }
}

export function writeRecords<T>(key: string, rows: T[]) {
  requireMemoryOwner();
  localStorage.setItem(key, JSON.stringify(rows));
  notifyMemoryChange();
}

export function plainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
