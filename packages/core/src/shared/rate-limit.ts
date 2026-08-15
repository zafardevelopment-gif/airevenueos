/**
 * Fixed-window rate limiter.
 *
 * Pure and storage-agnostic: callers own the store (a `Map` in-process, or
 * anything with the same shape) so the same logic works whether it is backed
 * by memory in a single Node process or, later, a shared cache once the app
 * runs across multiple instances.
 *
 * Used first for login throttling — `signIn` in the web app keys attempts by
 * normalized email so a script guessing passwords against one account gets
 * locked out without needing to know which requests came from which IP.
 */

export interface RateLimitEntry {
  count: number;
  /** Epoch ms when this window resets. */
  resetAt: number;
}

export interface RateLimitStore {
  get(key: string): RateLimitEntry | undefined;
  set(key: string, entry: RateLimitEntry): void;
  delete(key: string): void;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Attempts remaining in the current window, floored at 0. */
  remaining: number;
  /** Epoch ms when the caller may retry, only set when blocked. */
  retryAt?: number;
}

export interface RateLimitOptions {
  /** Max attempts allowed per window. */
  limit: number;
  /** Window length in ms. */
  windowMs: number;
}

/**
 * Checks and records one attempt against `key`. Call this once per attempt —
 * it is not a peek. A caller that wants to check without consuming a slot
 * should read the store directly.
 */
export function checkRateLimit(
  store: RateLimitStore,
  key: string,
  { limit, windowMs }: RateLimitOptions,
  now: number = Date.now(),
): RateLimitResult {
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, retryAt: existing.resetAt };
  }

  const count = existing.count + 1;
  store.set(key, { count, resetAt: existing.resetAt });
  return { allowed: true, remaining: limit - count };
}

/** Clears a key — call on successful auth so a real user isn't left throttled. */
export function resetRateLimit(store: RateLimitStore, key: string): void {
  store.delete(key);
}

/** In-memory store. Good for a single Node process; not shared across instances. */
export function createMemoryRateLimitStore(): RateLimitStore {
  const map = new Map<string, RateLimitEntry>();
  return {
    get: (key) => map.get(key),
    set: (key, entry) => map.set(key, entry),
    delete: (key) => map.delete(key),
  };
}
