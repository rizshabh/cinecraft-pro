/** Bounded, sequential export queue. One export runs at a time (memory-bounded); everything is injected so it is fully unit-testable. */
export type ExportJobState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export interface ExportJob<TRequest, TResult> {
  id: string; request: TRequest; state: ExportJobState; attempts: number; progress: number;
  result?: TResult; error?: string;
}
export interface ExportRunnerContext { isCancelled: () => boolean; onProgress: (fraction: number) => void }
export interface ExportQueueOptions<TRequest, TResult> {
  runner: (job: ExportJob<TRequest, TResult>, ctx: ExportRunnerContext) => Promise<TResult | 'cancelled'>;
  /** Called after a job fails or is cancelled so temporary files can be removed. Errors here are swallowed. */
  cleanup?: (job: ExportJob<TRequest, TResult>) => Promise<void>;
  /** Gate evaluated before each job starts (storage, thermal, battery). Returning ok:false pauses the queue until kick(). */
  canStart?: () => Promise<{ ok: boolean; reason?: string }> | { ok: boolean; reason?: string };
  maxQueued?: number; maxAttempts?: number;
  onChange?: (jobs: ReadonlyArray<ExportJob<TRequest, TResult>>, pausedReason?: string) => void;
}

export class ExportQueue<TRequest, TResult> {
  private jobs: ExportJob<TRequest, TResult>[] = [];
  private cancelFlags = new Set<string>();
  private running = false;
  private pausedReason: string | undefined;
  private seq = 0;
  private readonly maxQueued: number;
  private readonly maxAttempts: number;
  constructor(private readonly o: ExportQueueOptions<TRequest, TResult>) {
    this.maxQueued = o.maxQueued ?? 8; this.maxAttempts = o.maxAttempts ?? 2;
  }
  list(): ReadonlyArray<ExportJob<TRequest, TResult>> { return this.jobs.map(j => ({ ...j })); }
  get paused(): string | undefined { return this.pausedReason; }

  enqueue(request: TRequest): string {
    const waiting = this.jobs.filter(j => j.state === 'queued' || j.state === 'running').length;
    if (waiting >= this.maxQueued) throw new Error(`Export queue is full (${this.maxQueued}).`);
    const id = `export-${++this.seq}`;
    this.jobs.push({ id, request, state: 'queued', attempts: 0, progress: 0 });
    this.emit(); void this.pump();
    return id;
  }
  cancel(id: string): boolean {
    const j = this.jobs.find(x => x.id === id); if (!j) return false;
    if (j.state === 'queued') { j.state = 'cancelled'; this.emit(); return true; }
    if (j.state === 'running') { this.cancelFlags.add(id); return true; }
    return false;
  }
  /** Re-queue a failed job (manual retry) if attempts remain. */
  retry(id: string): boolean {
    const j = this.jobs.find(x => x.id === id);
    if (!j || j.state !== 'failed' || j.attempts >= this.maxAttempts) return false;
    j.state = 'queued'; j.error = undefined; j.progress = 0; this.emit(); void this.pump(); return true;
  }
  /** Re-evaluate the gate after conditions change (device cooled, storage freed). */
  kick(): Promise<void> { this.pausedReason = undefined; return this.pump(); }
  /** Resolves when nothing is queued or running (or the queue is paused). */
  async idle(): Promise<void> { while (this.running || (!this.pausedReason && this.jobs.some(j => j.state === 'queued'))) await new Promise<void>(r => setTimeout(r, 0)); }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const job = this.jobs.find(j => j.state === 'queued'); if (!job) break;
        if (this.o.canStart) {
          const gate = await this.o.canStart();
          if (!gate.ok) { this.pausedReason = gate.reason ?? 'Paused'; this.emit(); break; }
        }
        this.pausedReason = undefined;
        job.state = 'running'; job.attempts++; this.emit();
        try {
          const res = await this.o.runner({ ...job }, {
            isCancelled: () => this.cancelFlags.has(job.id),
            onProgress: f => { job.progress = Math.max(job.progress, Math.min(1, Math.max(0, f))); this.emit(); },
          });
          if (res === 'cancelled' || this.cancelFlags.has(job.id)) { job.state = 'cancelled'; await this.safeCleanup(job); }
          else { job.state = 'completed'; job.progress = 1; job.result = res; }
        } catch (e) {
          job.state = 'failed'; job.error = e instanceof Error ? e.message : String(e); await this.safeCleanup(job);
        }
        this.cancelFlags.delete(job.id); this.emit();
      }
    } finally { this.running = false; }
  }
  private async safeCleanup(job: ExportJob<TRequest, TResult>) { try { await this.o.cleanup?.({ ...job }); } catch { /* cleanup must never mask the real outcome */ } }
  private emit() { try { this.o.onChange?.(this.list(), this.pausedReason); } catch { /* observers must not break exports */ } }
}
