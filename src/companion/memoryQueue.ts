import { evaluateMemory, MemoryOutputRejected } from "./memoryEvaluator.ts";
import { eligibleQuotes, hasMemoryOptOut, isSourceFact } from "./memoryFacts.ts";
import { suggestMemory } from "./pendingMemories.ts";
import { parseRecords, plainRecord } from "./memoryStorage.ts";
import { memoryOwnership } from "./memoryOwnership.ts";

export const EVALUATION_KEY = "ghost-memory-evaluation-queue";
type JobStatus = "queued" | "running" | "failed" | "ready";
export type MemoryJob = {
  id: string; text: string; createdAt: string; status: JobStatus;
  candidate?: string; error?: string;
};
type Snapshot = { jobs: readonly MemoryJob[]; storageError: string };
type StorageAccess = Pick<Storage, "getItem" | "setItem">;

function isJob(value: unknown): value is MemoryJob {
  return plainRecord(value) && typeof value.id === "string" && typeof value.text === "string"
    && typeof value.createdAt === "string" && (value.error === undefined || typeof value.error === "string")
    && (value.status === "ready" ? typeof value.candidate === "string" && (hasMemoryOptOut(value.text) || isSourceFact(value.candidate, value.text))
      : (value.status === "queued" || value.status === "running" || value.status === "failed") && value.candidate === undefined);
}

/** Single owner in the opener. Each turn ID is queued once; serialized work is durable before
 *  evaluation. A validated result is persisted before attempting the pending-memory write.
 *  No raw model response or error payload is retained. */
export class MemoryEvaluationQueue {
  private jobs: MemoryJob[] = [];
  private snapshot: Snapshot = { jobs: [], storageError: "" };
  private listeners = new Set<() => void>();
  private seen = new Set<string>();
  private loaded = false;
  private lastRaw: string | null = null;
  private storageError = "";
  private running = false;
  private scheduled = false;

  constructor(
    private readonly storage: () => StorageAccess,
    private readonly evaluate: (text: string) => Promise<string | null>,
    private readonly suggest: (candidate: string, identity: { id: string; createdAt: string }) => unknown,
    private readonly canWrite: () => boolean = memoryOwnership.canWrite,
  ) {}

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish() {
    this.snapshot = { jobs: this.jobs, storageError: this.storageError };
    for (const listener of this.listeners) { try { listener(); } catch { /* a UI subscriber is not a queue failure */ } }
  }

  private load() {
    if (!this.canWrite() || this.loaded) return;
    try {
      const raw = this.storage().getItem(EVALUATION_KEY);
      const stored = parseRecords(raw, isJob, "Evaluation queue");
      // Earlier builds may have persisted an opted-out turn. Do not recover, replay, expose
      // in queue UI, or rewrite those bytes. Block the queue until explicitly repaired.
      if (stored.some((job) => hasMemoryOptOut(job.text))) {
        this.storageError = "Evaluation queue contains a previous turn that opted out of memory. No queued work will run; the original queue is untouched. Review and repair the queue storage explicitly, then retry.";
        this.publish();
        return;
      }
      // A previous owner may have died after sending a request. Never automatically issue it
      // again: the user can explicitly retry the interrupted turn.
      const recovered = stored.map((job): MemoryJob => job.status === "running"
        ? { ...job, status: "failed", error: "Interrupted before completion. Retry explicitly." } : job);
      const held = this.jobs;
      if (held.some((job) => recovered.some((old) => old.id === job.id && old.text !== job.text))) throw new Error("Queue ID conflict");
      this.jobs = [...recovered, ...held.filter((job) => !recovered.some((old) => old.id === job.id))];
      for (const job of this.jobs) this.seen.add(job.id);
      this.lastRaw = raw;
      this.loaded = true;
      this.storageError = "";
      if (held.length || stored.some((job) => job.status === "running")) this.persist(this.jobs);
      else this.publish();
    } catch {
      this.storageError = "Evaluation queue could not be read. Existing storage is untouched; new work is held in this window. Export and repair storage, then retry.";
      this.publish();
    }
  }

  /** Keep intended work in memory on a quota/storage error. Never overwrite a malformed or
   *  externally changed queue, and never start another request until persistence succeeds. */
  private persist(next: MemoryJob[], retry = false): boolean {
    if (!this.canWrite() || next.some((job) => hasMemoryOptOut(job.text))) return false;
    this.jobs = next;
    if (!this.loaded || (this.storageError && !retry)) { this.publish(); return false; }
    try {
      const store = this.storage();
      if (store.getItem(EVALUATION_KEY) !== this.lastRaw) throw new Error("Queue changed externally");
      const raw = JSON.stringify(next);
      store.setItem(EVALUATION_KEY, raw);
      this.lastRaw = raw;
      this.storageError = "";
      this.publish();
      return true;
    } catch {
      this.storageError = "Evaluation queue could not be saved. Work is held in this window; retry storage before closing it. An externally changed queue is never overwritten.";
      this.publish();
      return false;
    }
  }

  start = () => { this.load(); this.schedule(); };

  enqueue = (id: string, text: string) => {
    // Skip only inputs with no eligible factual sentence. A short preference is still eligible.
    if (!this.canWrite() || !eligibleQuotes(text).length) return;
    this.load();
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.persist([...this.jobs, { id, text, createdAt: new Date().toISOString(), status: "queued" }]);
    this.schedule();
  };

  retryStorage = () => {
    if (!this.canWrite()) return;
    if (!this.loaded) this.load();
    else if (this.storageError) {
      // A failed transition to running was never issued. An actively running request is owned
      // by drain(); do not reset it while it awaits the model.
      const jobs = this.running ? this.jobs : this.jobs.map((job): MemoryJob => job.status === "running"
        ? { ...job, status: "queued" } : job);
      this.persist(jobs, true);
    }
    this.schedule();
  };

  retry = (id: string) => {
    if (!this.canWrite() || this.storageError) return;
    const job = this.jobs.find((item) => item.id === id);
    if (!job || (job.status !== "failed" && !(job.status === "ready" && job.error))) return;
    this.replace(id, { ...job, status: job.candidate ? "ready" : "queued", error: undefined });
    this.schedule();
  };

  discard = (id: string) => {
    if (!this.canWrite() || this.storageError) return;
    const job = this.jobs.find((item) => item.id === id);
    if (!job || (job.status !== "failed" && !(job.status === "ready" && job.error))) return;
    this.replace(id, null);
    this.schedule();
  };

  private replace(id: string, replacement: MemoryJob | null): boolean {
    return this.persist(this.jobs.flatMap((item) => item.id === id ? (replacement ? [replacement] : []) : [item]));
  }

  private schedule() {
    if (!this.canWrite() || !this.loaded || this.storageError || this.running || this.scheduled || !this.jobs.some((job) => job.status === "queued" || (job.status === "ready" && !job.error))) return;
    this.scheduled = true;
    // Separate task, never awaited by the text reply or CHIMERA speech path.
    setTimeout(() => { this.scheduled = false; void this.drain(); }, 0);
  }

  private async drain() {
    if (!this.canWrite() || this.running || this.storageError) return;
    this.running = true;
    try {
      while (this.canWrite() && !this.storageError) {
        let job = this.jobs.find((item) => item.status === "queued" || (item.status === "ready" && !item.error));
        if (!job) break;
        if (job.status === "queued") {
          if (!this.replace(job.id, { ...job, status: "running" })) break;
          let candidate: string | null;
          try { candidate = await this.evaluate(job.text); }
          catch (err) {
            this.replace(job.id, { ...job, status: "failed", error: err instanceof MemoryOutputRejected
              ? "Evaluator output rejected: not a valid source-backed fact. Retry or discard this turn."
              : "Evaluation failed or timed out. Retry or discard this turn." });
            continue;
          }
          if (!this.canWrite()) break;
          if (candidate === null) { this.replace(job.id, null); continue; }
          if (!isSourceFact(candidate, job.text)) {
            this.replace(job.id, { ...job, status: "failed", error: "Evaluator output rejected: not a valid source-backed fact. Retry or discard this turn." });
            continue;
          }
          job = { ...job, status: "ready", candidate };
          if (!this.replace(job.id, job)) break;
        }
        if (!this.canWrite() || !isSourceFact(job.candidate!, job.text)) break;
        try { this.suggest(job.candidate!, { id: job.id, createdAt: job.createdAt }); }
        catch {
          // The evaluated result stays durable; retry the storage step, not the model call.
          this.replace(job.id, { ...job, error: "Validated candidate could not be stored. Retry after checking saved/pending storage, or discard this evaluation." });
          continue;
        }
        this.replace(job.id, null);
      }
    } catch {
      // Defensive boundary for unexpected programmer/storage errors: do not leave a rejected
      // background promise or automatically loop an uncertain request.
      const active = this.jobs.find((job) => job.status === "running");
      if (active) this.replace(active.id, { ...active, status: "failed", error: "Unexpected evaluation error. Retry explicitly." });
      else { this.storageError = "Evaluation queue stopped unexpectedly. Retry storage to resume."; this.publish(); }
    } finally {
      this.running = false;
      this.schedule();
    }
  }
}

export const memoryQueue = new MemoryEvaluationQueue(() => localStorage, evaluateMemory, suggestMemory);
