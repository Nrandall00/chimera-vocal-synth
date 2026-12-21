// One exclusive browser-origin lock for the lifetime of the app document. The controls
// popup is a portal, not a separate owner. Never release on a component unmount or pagehide:
// an in-flight evaluation could still complete (including across BFCache restoration).
// The browser releases the lock when the owning document is destroyed.
type Ownership = "checking" | "owner" | "blocked" | "unavailable";
type LockAccess = Pick<LockManager, "request">;
export const MEMORY_OWNER_LOCK = "ghost-companion-memory-owner-v1";

export class MemoryOwnership {
  private state: Ownership = "checking";
  private started = false;
  private listeners = new Set<() => void>();
  getSnapshot = () => this.state;
  canWrite = () => this.state === "owner";
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private set(state: Ownership) {
    this.state = state;
    for (const listener of this.listeners) { try { listener(); } catch { /* UI subscriber */ } }
  }

  start = (locks?: LockAccess) => {
    if (this.started) return;
    this.started = true;
    try {
      locks ??= globalThis.navigator?.locks;
      if (!locks) { this.set("unavailable"); return; }
      void locks.request(MEMORY_OWNER_LOCK, { mode: "exclusive", ifAvailable: true }, async (lock) => {
        if (!lock) { this.set("blocked"); return; }
        this.set("owner");
        // Deliberately never resolve: only document destruction relinquishes ownership.
        await new Promise<void>(() => {});
      }).catch(() => this.set("unavailable"));
    } catch { this.set("unavailable"); }
  };
}

export const memoryOwnership = new MemoryOwnership();
export function requireMemoryOwner() {
  if (!memoryOwnership.canWrite()) throw new Error("This Ghost tab does not own companion memory. Close the owning tab and reload, or use a browser with Web Locks support.");
}
