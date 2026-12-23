/**
 * Runs database work for the game loop without blocking it (`apps/server/src/persistQueue.ts`).
 * Operations sharing a key run strictly in order; a lost database connection is retried with backoff.
 * Callers pass idempotent operations (see `opId` in `GameStore`), so a retry after an unknown outcome is safe.
 */
import { isTransientDbError } from './db/db.ts';
import { StoreError } from './db/gameStore.ts';
import { errorText, log } from './log.ts';

const RETRY_BUDGET_MS = 60_000;

export class PersistQueue {
  private readonly tails = new Map<string, Promise<unknown>>();
  /** Operations waiting or running now. */
  depth = 0;
  /** Operations given up on since start; anything above zero needs a human. */
  failures = 0;
  lastLatencyMs = 0;

  run<T>(key: string, op: () => Promise<T>): Promise<T> {
    this.depth++;
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(() => this.attempt(key, op));
    this.tails.set(key, next);
    const settle = () => {
      this.depth--;
      if (this.tails.get(key) === next) this.tails.delete(key);
    };
    next.then(settle, settle);
    return next;
  }

  private async attempt<T>(key: string, op: () => Promise<T>): Promise<T> {
    const startedAt = performance.now();
    for (let delay = 100; ; delay = Math.min(delay * 2, 5000)) {
      try {
        const out = await op();
        this.lastLatencyMs = performance.now() - startedAt;
        return out;
      } catch (err) {
        if (!isTransientDbError(err)) {
          // A `StoreError` is a normal refusal; anything else is a bug worth an alert.
          if (!(err instanceof StoreError)) this.failures++;
          throw err;
        }
        if (performance.now() - startedAt > RETRY_BUDGET_MS) {
          this.failures++;
          log('error', 'database write abandoned', { key, error: errorText(err) });
          throw err;
        }
        log('warn', 'database unavailable, retrying', { key, delayMs: delay, error: errorText(err) });
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  /** Resolves once everything queued so far (and anything it queued in turn) has settled. */
  async drain(): Promise<void> {
    while (this.tails.size > 0) await Promise.allSettled([...this.tails.values()]);
  }
}
