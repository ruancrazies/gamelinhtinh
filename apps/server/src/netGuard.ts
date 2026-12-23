/** Who may talk to this server and how often (`apps/server/src/netGuard.ts`). */
import type { IncomingMessage } from 'node:http';

/** Token bucket; `take` is false when the caller is over its rate. */
export class RateLimit {
  private tokens: number;
  private at = performance.now();

  constructor(
    private readonly perSecond: number,
    private readonly burst: number,
  ) {
    this.tokens = burst;
  }

  take(cost = 1): boolean {
    this.refill();
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }

  /** True once the bucket is full again, i.e. forgetting it changes nothing. */
  get idle(): boolean {
    this.refill();
    return this.tokens >= this.burst;
  }

  private refill(): void {
    const now = performance.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) / 1000) * this.perSecond);
    this.at = now;
  }
}

/** One bucket per key (client address), forgetting idle ones. */
export class KeyedRateLimit {
  private readonly buckets = new Map<string, RateLimit>();

  constructor(
    private readonly perSecond: number,
    private readonly burst: number,
  ) {}

  take(key: string): boolean {
    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets) if (b.idle) this.buckets.delete(k);
    }
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = new RateLimit(this.perSecond, this.burst)));
    return b.take();
  }
}

/**
 * Address of the real client. Behind our proxy that is the LAST `X-Forwarded-For` entry, the one the proxy itself
 * appended; earlier entries are whatever the client chose to send.
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = trustProxy ? req.headers['x-forwarded-for'] : undefined;
  const last = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded)?.split(',').pop()?.trim();
  return last || (req.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
}

export function isLoopback(ip: string): boolean {
  return ip === '::1' || ip.startsWith('127.');
}

/** Browsers always send Origin; bots and native clients may not, and gain nothing by omitting it. */
export function isOriginAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  if (!origin) return true;
  if (allowed.includes(origin)) return true;
  // The desktop app (Tauri) and local development servers.
  return /^(tauri:\/\/localhost|https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|tauri\.localhost)(:\d+)?)$/.test(origin);
}
