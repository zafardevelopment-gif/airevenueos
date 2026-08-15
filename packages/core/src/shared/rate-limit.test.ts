import { describe, it, expect } from 'vitest';
import { checkRateLimit, resetRateLimit, createMemoryRateLimitStore } from './rate-limit';

describe('checkRateLimit', () => {
  it('allows attempts under the limit', () => {
    const store = createMemoryRateLimitStore();
    const opts = { limit: 3, windowMs: 60_000 };
    const now = 1_000;

    expect(checkRateLimit(store, 'a@b.com', opts, now)).toEqual({ allowed: true, remaining: 2 });
    expect(checkRateLimit(store, 'a@b.com', opts, now)).toEqual({ allowed: true, remaining: 1 });
    expect(checkRateLimit(store, 'a@b.com', opts, now)).toEqual({ allowed: true, remaining: 0 });
  });

  it('blocks once the limit is reached, returning when it resets', () => {
    const store = createMemoryRateLimitStore();
    const opts = { limit: 2, windowMs: 60_000 };
    const now = 1_000;

    checkRateLimit(store, 'a@b.com', opts, now);
    checkRateLimit(store, 'a@b.com', opts, now);
    const blocked = checkRateLimit(store, 'a@b.com', opts, now);

    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAt).toBe(now + 60_000);
  });

  it('resets the window once it has elapsed', () => {
    const store = createMemoryRateLimitStore();
    const opts = { limit: 1, windowMs: 1_000 };

    checkRateLimit(store, 'a@b.com', opts, 0);
    expect(checkRateLimit(store, 'a@b.com', opts, 500).allowed).toBe(false);
    expect(checkRateLimit(store, 'a@b.com', opts, 1_001).allowed).toBe(true);
  });

  it('tracks keys independently', () => {
    const store = createMemoryRateLimitStore();
    const opts = { limit: 1, windowMs: 60_000 };
    const now = 0;

    expect(checkRateLimit(store, 'a@b.com', opts, now).allowed).toBe(true);
    expect(checkRateLimit(store, 'b@c.com', opts, now).allowed).toBe(true);
    expect(checkRateLimit(store, 'a@b.com', opts, now).allowed).toBe(false);
  });

  it('resetRateLimit clears a key so the next attempt starts a fresh window', () => {
    const store = createMemoryRateLimitStore();
    const opts = { limit: 1, windowMs: 60_000 };
    const now = 0;

    checkRateLimit(store, 'a@b.com', opts, now);
    expect(checkRateLimit(store, 'a@b.com', opts, now).allowed).toBe(false);

    resetRateLimit(store, 'a@b.com');
    expect(checkRateLimit(store, 'a@b.com', opts, now).allowed).toBe(true);
  });
});
