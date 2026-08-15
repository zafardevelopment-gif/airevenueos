import { describe, it, expect } from 'vitest';
import {
  guardOutbound,
  isSessionWindowOpen,
  nextCallingWindow,
  type GuardContext,
} from './outbound-guard';

/**
 * Outbound guard tests.
 *
 * This is the code that stands between the product and a regulatory penalty.
 * Every branch is tested, and the tests are written to fail loudly if someone
 * later "simplifies" a check away.
 */

const NOW = new Date('2026-07-26T12:00:00+05:30'); // midday IST

function context(overrides: Partial<GuardContext> = {}): GuardContext {
  return {
    channel: { kind: 'whatsapp', state: 'live' },
    lead: {
      id: 'lead-1',
      isDnd: false,
      dndCheckedAt: new Date(NOW.getTime() - 3_600_000),
      consent: { whatsapp: { granted: true, expiresAt: null } },
    },
    tenant: { country: 'IN', timezone: 'Asia/Kolkata', callingHours: null },
    lastInboundAt: new Date(NOW.getTime() - 3_600_000),
    templateStatus: null,
    usage: { capExceeded: false },
    now: NOW,
    dndCacheTtlHours: 168,
    ...overrides,
  };
}

describe('channel state', () => {
  it('allows a live channel', () => {
    const decision = guardOutbound(context());
    expect(decision).toEqual({ allow: true, sandbox: false });
  });

  it('allows sandbox but flags it for simulation', () => {
    // Sandbox is the normal state while approvals are pending — the product
    // must stay fully usable, just without reaching anyone real.
    const decision = guardOutbound(
      context({ channel: { kind: 'whatsapp', state: 'sandbox' } }),
    );
    expect(decision).toEqual({ allow: true, sandbox: true });
  });

  it('blocks a channel awaiting approval, and says testing still works', () => {
    const decision = guardOutbound(
      context({ channel: { kind: 'whatsapp', state: 'pending_approval' } }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) {
      expect(decision.code).toBe('CHANNEL_NOT_LIVE');
      expect(decision.message).toContain('sandbox');
    }
  });

  it('blocks rejected and suspended channels', () => {
    for (const state of ['rejected', 'suspended'] as const) {
      const decision = guardOutbound(context({ channel: { kind: 'whatsapp', state } }));
      expect(decision.allow).toBe(false);
    }
  });

  it('sandbox short-circuits every later check', () => {
    // A tenant testing in sandbox must not be blocked by DND, caps, or hours —
    // nothing is actually being sent.
    const decision = guardOutbound(
      context({
        channel: { kind: 'voice', state: 'sandbox' },
        lead: {
          id: 'lead-1',
          isDnd: true,
          dndCheckedAt: null,
          consent: {},
        },
        usage: { capExceeded: true },
      }),
    );
    expect(decision).toEqual({ allow: true, sandbox: true });
  });
});

describe('consent', () => {
  it('blocks when no consent record exists', () => {
    const decision = guardOutbound(
      context({
        lead: { id: 'l', isDnd: false, dndCheckedAt: NOW, consent: {} },
      }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('CONSENT_MISSING');
  });

  it('blocks when consent was explicitly withdrawn', () => {
    const decision = guardOutbound(
      context({
        lead: {
          id: 'l',
          isDnd: false,
          dndCheckedAt: NOW,
          consent: { whatsapp: { granted: false, expiresAt: null } },
        },
      }),
    );
    expect(decision.allow).toBe(false);
  });

  it('blocks when consent has expired', () => {
    const decision = guardOutbound(
      context({
        lead: {
          id: 'l',
          isDnd: false,
          dndCheckedAt: NOW,
          consent: {
            whatsapp: { granted: true, expiresAt: new Date(NOW.getTime() - 1000) },
          },
        },
      }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.message).toContain('expired');
  });

  it('does not treat consent for one channel as consent for another', () => {
    const decision = guardOutbound(
      context({
        channel: { kind: 'email', state: 'live' },
        lead: {
          id: 'l',
          isDnd: false,
          dndCheckedAt: NOW,
          consent: { whatsapp: { granted: true, expiresAt: null } },
        },
      }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('CONSENT_MISSING');
  });
});

describe('DND registry', () => {
  const voiceContext = (overrides: Partial<GuardContext['lead']> = {}) =>
    context({
      channel: { kind: 'voice', state: 'live' },
      lead: {
        id: 'l',
        isDnd: false,
        dndCheckedAt: new Date(NOW.getTime() - 3_600_000),
        consent: { voice: { granted: true, expiresAt: null } },
        ...overrides,
      },
    });

  it('allows a non-DND number with a fresh check', () => {
    expect(guardOutbound(voiceContext()).allow).toBe(true);
  });

  it('blocks when the DND check is stale', () => {
    // Numbers are added to the registry continuously, so an expired result is
    // not evidence of anything.
    const decision = guardOutbound(
      voiceContext({ dndCheckedAt: new Date(NOW.getTime() - 200 * 3_600_000) }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('DND_BLOCKED');
  });

  it('blocks when the number has never been checked', () => {
    const decision = guardOutbound(voiceContext({ dndCheckedAt: null }));
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('DND_BLOCKED');
  });

  it('does not apply the Indian DND regime outside India', () => {
    const decision = guardOutbound(
      context({
        channel: { kind: 'voice', state: 'live' },
        tenant: { country: 'US', timezone: 'America/New_York', callingHours: null },
        lead: {
          id: 'l',
          isDnd: true,
          dndCheckedAt: null,
          consent: { voice: { granted: true, expiresAt: null } },
        },
      }),
    );
    expect(decision.allow).toBe(true);
  });

  it('does not apply DND to WhatsApp or email', () => {
    for (const kind of ['whatsapp', 'email'] as const) {
      const decision = guardOutbound(
        context({
          channel: { kind, state: 'live' },
          lead: {
            id: 'l',
            isDnd: true,
            dndCheckedAt: null,
            consent: { [kind]: { granted: true, expiresAt: null } },
          },
        }),
      );
      expect(decision.allow).toBe(true);
    }
  });
});

describe('calling hours', () => {
  const hours = { start: '09:00', end: '19:00' };

  it('allows a call inside the window', () => {
    const decision = guardOutbound(
      context({
        channel: { kind: 'voice', state: 'live' },
        tenant: { country: 'IN', timezone: 'Asia/Kolkata', callingHours: hours },
        lead: {
          id: 'l',
          isDnd: false,
          dndCheckedAt: NOW,
          consent: { voice: { granted: true, expiresAt: null } },
        },
      }),
    );
    expect(decision.allow).toBe(true);
  });

  it('defers a call outside the window and says when to retry', () => {
    const night = new Date('2026-07-26T22:30:00+05:30');
    const decision = guardOutbound(
      context({
        now: night,
        channel: { kind: 'voice', state: 'live' },
        tenant: { country: 'IN', timezone: 'Asia/Kolkata', callingHours: hours },
        lead: {
          id: 'l',
          isDnd: false,
          dndCheckedAt: night,
          consent: { voice: { granted: true, expiresAt: null } },
        },
      }),
    );

    expect(decision.allow).toBe(false);
    if (!decision.allow) {
      expect(decision.code).toBe('OUTSIDE_HOURS');
      expect(decision.retryAt).toBeInstanceOf(Date);
      expect(decision.retryAt!.getTime()).toBeGreaterThan(night.getTime());
    }
  });

  it('uses the tenant timezone, not the server timezone', () => {
    // 06:00 UTC is 11:30 IST — inside the window. A server reading its own
    // clock would wrongly defer this.
    const decision = guardOutbound(
      context({
        now: new Date('2026-07-26T06:00:00Z'),
        channel: { kind: 'voice', state: 'live' },
        tenant: { country: 'IN', timezone: 'Asia/Kolkata', callingHours: hours },
        lead: {
          id: 'l',
          isDnd: false,
          dndCheckedAt: new Date('2026-07-26T06:00:00Z'),
          consent: { voice: { granted: true, expiresAt: null } },
        },
      }),
    );
    expect(decision.allow).toBe(true);
  });

  it('does not apply calling hours to messaging channels', () => {
    const night = new Date('2026-07-26T23:00:00+05:30');
    const decision = guardOutbound(
      context({
        now: night,
        lastInboundAt: night,
        tenant: { country: 'IN', timezone: 'Asia/Kolkata', callingHours: hours },
      }),
    );
    expect(decision.allow).toBe(true);
  });
});

describe('WhatsApp session window', () => {
  it('allows free-form inside 24 hours', () => {
    const decision = guardOutbound(
      context({ lastInboundAt: new Date(NOW.getTime() - 23 * 3_600_000) }),
    );
    expect(decision.allow).toBe(true);
  });

  it('blocks free-form after 24 hours', () => {
    const decision = guardOutbound(
      context({ lastInboundAt: new Date(NOW.getTime() - 25 * 3_600_000) }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('SESSION_WINDOW_CLOSED');
  });

  it('allows an approved template after the window closes', () => {
    const decision = guardOutbound(
      context({
        lastInboundAt: new Date(NOW.getTime() - 48 * 3_600_000),
        templateStatus: 'approved',
      }),
    );
    expect(decision.allow).toBe(true);
  });

  it('blocks an unapproved template after the window closes', () => {
    const decision = guardOutbound(
      context({
        lastInboundAt: new Date(NOW.getTime() - 48 * 3_600_000),
        templateStatus: 'pending',
      }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('TEMPLATE_NOT_APPROVED');
  });

  it('treats a lead who never messaged as outside the window', () => {
    const decision = guardOutbound(context({ lastInboundAt: null }));
    expect(decision.allow).toBe(false);
  });
});

describe('usage caps', () => {
  it('blocks when a hard cap is reached', () => {
    const decision = guardOutbound(context({ usage: { capExceeded: true } }));
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('USAGE_CAP_EXCEEDED');
  });
});

describe('check ordering', () => {
  it('reports the most severe reason first', () => {
    // Both DND-stale and over cap. DND is the one that does not resolve by
    // itself, so it must be what the operator is told.
    const decision = guardOutbound(
      context({
        channel: { kind: 'voice', state: 'live' },
        lead: {
          id: 'l',
          isDnd: true,
          dndCheckedAt: null,
          consent: { voice: { granted: true, expiresAt: null } },
        },
        usage: { capExceeded: true },
      }),
    );

    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('DND_BLOCKED');
  });

  it('reports missing consent before a usage cap', () => {
    const decision = guardOutbound(
      context({
        lead: { id: 'l', isDnd: false, dndCheckedAt: NOW, consent: {} },
        usage: { capExceeded: true },
      }),
    );
    expect(decision.allow).toBe(false);
    if (!decision.allow) expect(decision.code).toBe('CONSENT_MISSING');
  });
});

describe('isSessionWindowOpen', () => {
  it('is closed with no inbound message', () => {
    expect(isSessionWindowOpen(null, NOW)).toBe(false);
  });

  it('is open just inside the boundary and closed just outside', () => {
    expect(isSessionWindowOpen(new Date(NOW.getTime() - 23.9 * 3_600_000), NOW)).toBe(true);
    expect(isSessionWindowOpen(new Date(NOW.getTime() - 24.1 * 3_600_000), NOW)).toBe(false);
  });
});

describe('nextCallingWindow', () => {
  const hours = { start: '09:00', end: '19:00' };

  it('returns null while the window is open', () => {
    expect(
      nextCallingWindow(new Date('2026-07-26T12:00:00+05:30'), hours, 'Asia/Kolkata'),
    ).toBeNull();
  });

  it('returns a time later today when called before the window', () => {
    const early = new Date('2026-07-26T06:00:00+05:30');
    const next = nextCallingWindow(early, hours, 'Asia/Kolkata');
    expect(next).not.toBeNull();
    // 06:00 → 09:00 is three hours.
    expect(next!.getTime() - early.getTime()).toBeCloseTo(3 * 3_600_000, -5);
  });

  it('wraps to the next day when called after the window', () => {
    const late = new Date('2026-07-26T20:00:00+05:30');
    const next = nextCallingWindow(late, hours, 'Asia/Kolkata');
    expect(next).not.toBeNull();
    expect(next!.getTime()).toBeGreaterThan(late.getTime());
    // 20:00 → 09:00 next day is thirteen hours.
    expect(next!.getTime() - late.getTime()).toBeCloseTo(13 * 3_600_000, -5);
  });

  it('defers rather than dialling when the timezone is invalid', () => {
    const next = nextCallingWindow(NOW, hours, 'Not/AZone');
    expect(next).not.toBeNull();
  });
});
