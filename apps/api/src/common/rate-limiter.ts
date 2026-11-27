import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

interface Bucket { hits: number[]; windowMs: number }

/**
 * Sliding-window limiter, in memory. Correct for one API process only: with several instances each keeps
 * its own counts, so the real limit is multiplied. Swap for a shared store before running more than one
 * instance (tracked in PROJECT_STATUS.md). Each key remembers its own window so pruning never evicts a
 * longer-lived key early.
 */
@Injectable()
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  check(key: string, limit: number, windowMs: number): void {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { hits: [], windowMs };
    bucket.windowMs = windowMs;
    bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
    if (bucket.hits.length >= limit) {
      this.buckets.set(key, bucket);
      throw new HttpException('Too many attempts. Wait a few minutes and try again.', HttpStatus.TOO_MANY_REQUESTS);
    }
    bucket.hits.push(now);
    this.buckets.set(key, bucket);
    if (this.buckets.size > 10_000) this.prune(now);
  }

  reset(): void { this.buckets.clear(); }

  private prune(now: number) {
    for (const [k, b] of this.buckets) if (b.hits.every((t) => now - t >= b.windowMs)) this.buckets.delete(k);
  }
}
