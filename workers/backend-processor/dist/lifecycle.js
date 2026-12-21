export class ProcessorLifecycle {
    maxMs;
    idleMs;
    startedAt;
    lastActivityAt;
    constructor(maxMs, idleMs, now = Date.now()) {
        this.maxMs = maxMs;
        this.idleMs = idleMs;
        this.startedAt = now;
        this.lastActivityAt = now;
        if (!Number.isFinite(maxMs) || maxMs < 60_000 || maxMs > 350 * 60_000 ||
            !Number.isFinite(idleMs) || idleMs < 10_000 || idleMs > 15 * 60_000)
            throw new Error('Invalid processor lifetime');
    }
    activity(now = Date.now()) { this.lastActivityAt = now; }
    canClaim(now = Date.now()) { return now < this.startedAt + Math.max(0, this.maxMs - 5 * 60_000); }
    shouldExit(busy, now = Date.now()) {
        return now >= this.startedAt + this.maxMs || (!busy && (!this.canClaim(now) || now - this.lastActivityAt >= this.idleMs));
    }
}
