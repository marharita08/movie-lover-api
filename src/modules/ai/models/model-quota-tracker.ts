/** Remembers which models ran out of daily quota and until when. */
export class ModelQuotaTracker {
  private readonly blockedUntil = new Map<string, number>();

  /** Marks `model` as unavailable for `delayMs` from `now`. */
  block(model: string, delayMs: number, now = Date.now()): void {
    this.blockedUntil.set(model, now + delayMs);
  }

  /** Returns whether `model` is still marked as unavailable at `now`. */
  isBlocked(model: string, now = Date.now()): boolean {
    const until = this.blockedUntil.get(model);
    if (until === undefined) {
      return false;
    }
    if (until <= now) {
      this.blockedUntil.delete(model);
      return false;
    }
    return true;
  }
}
