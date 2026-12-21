export class ProcessorLifecycle {
  readonly startedAt: number;
  lastActivityAt: number;
  constructor(readonly maxMs: number, readonly idleMs: number, now = Date.now()) {
    this.startedAt = now;
    this.lastActivityAt = now;
    if (!Number.isFinite(maxMs) || maxMs < 60_000 || maxMs > 350 * 60_000 ||
        !Number.isFinite(idleMs) || idleMs < 10_000 || idleMs > 15 * 60_000) throw new Error('Invalid processor lifetime');
  }
  activity(now = Date.now()) { this.lastActivityAt = now; }
  canClaim(now = Date.now()) { return now < this.startedAt + Math.max(0, this.maxMs - 5 * 60_000); }
  shouldExit(busy: boolean, now = Date.now()) {
    return now >= this.startedAt + this.maxMs || (!busy && (!this.canClaim(now) || now - this.lastActivityAt >= this.idleMs));
  }
}
