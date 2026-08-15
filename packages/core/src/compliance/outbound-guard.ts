import {
  WHATSAPP_SESSION_WINDOW_HOURS,
  type ChannelKind,
  type ChannelState,
} from '@arvo/config';
import type { AppErrorCode } from '../shared/result';

/**
 * The outbound compliance guard.
 *
 * Every path that could reach a real customer passes through here: the public
 * API, the campaign dialer, an AI tool call, a manual send from the UI. There
 * is no other way out of the system.
 *
 * A single chokepoint is the only structure that makes "we always check
 * consent" verifiable. Spread the same checks across five call sites and the
 * sixth one added next quarter will miss one — and the failure mode is calling
 * someone on a Do Not Disturb registry, which is a regulatory penalty rather
 * than a bug report.
 *
 * The guard is pure. State is passed in and a decision comes out, so every
 * branch is unit-testable without a database, a clock, or a network.
 */

export interface GuardContext {
  channel: {
    kind: ChannelKind;
    state: ChannelState;
  };
  lead: {
    id: string;
    isDnd: boolean;
    /** When DND was last verified. Stale results must be re-scrubbed. */
    dndCheckedAt: Date | null;
    /** Latest consent per channel, already resolved from consent_records. */
    consent: Partial<Record<ChannelKind, { granted: boolean; expiresAt: Date | null }>>;
  };
  tenant: {
    country: string;
    timezone: string;
    /** {start: '09:00', end: '19:00'} in tenant-local time. */
    callingHours: { start: string; end: string } | null;
  };
  /** Last inbound message from this lead — opens the WhatsApp 24h window. */
  lastInboundAt: Date | null;
  /** Set when sending a pre-approved template rather than free-form text. */
  templateStatus: 'approved' | 'pending' | 'rejected' | null;
  usage: {
    /** True when a hard cap has been reached for the relevant metric. */
    capExceeded: boolean;
  };
  /** Injected for testability — never read the clock inside the guard. */
  now: Date;
  dndCacheTtlHours: number;
}

export type GuardDecision =
  | { allow: true; sandbox: boolean }
  | {
      allow: false;
      code: AppErrorCode;
      /** Shown in the UI when someone asks why a lead was not contacted. */
      message: string;
      retryAt?: Date;
    };

/**
 * Evaluates whether an outbound message or call may proceed.
 *
 * Checks run in order of severity: legal prohibitions before commercial
 * limits, so the reason surfaced is the most important one rather than
 * whichever happened to be tested first. A lead who is both on DND and outside
 * calling hours should be reported as DND — that one does not resolve itself
 * in an hour.
 *
 * Fails closed at every step: an unknown state blocks.
 */
export function guardOutbound(context: GuardContext): GuardDecision {
  const { channel, lead, tenant, usage, now } = context;

  // 1. Channel state.
  //
  // Sandbox is not a failure — it is the normal state for a tenant whose
  // approvals are still pending, and the whole product is designed to be
  // fully usable there. It returns allow with a flag so the caller simulates
  // instead of sending.
  switch (channel.state) {
    case 'sandbox':
      return { allow: true, sandbox: true };
    case 'live':
      break;
    case 'pending_approval':
      return {
        allow: false,
        code: 'CHANNEL_NOT_LIVE',
        message:
          'This channel is waiting for approval. You can keep testing in sandbox meanwhile.',
      };
    case 'rejected':
      return {
        allow: false,
        code: 'CHANNEL_NOT_LIVE',
        message: 'This channel was rejected. Check the compliance centre for the reason.',
      };
    case 'suspended':
      return {
        allow: false,
        code: 'CHANNEL_NOT_LIVE',
        message: 'This channel is suspended.',
      };
    default:
      return {
        allow: false,
        code: 'CHANNEL_NOT_LIVE',
        message: 'This channel is not ready to send.',
      };
  }

  // 2. Consent. Absence of a record is absence of consent — never a default to
  //    permitted.
  const consent = lead.consent[channel.kind];
  if (!consent?.granted) {
    return {
      allow: false,
      code: 'CONSENT_MISSING',
      message: 'This lead has not agreed to be contacted on this channel.',
    };
  }
  if (consent.expiresAt && consent.expiresAt <= now) {
    return {
      allow: false,
      code: 'CONSENT_MISSING',
      message: 'This lead’s consent has expired. Ask them to opt in again.',
    };
  }

  // 3. DND registry (India, voice and SMS).
  //
  // Documented consent is the lawful exception — a lead who filled in a
  // callback form may be called even while registered.
  if (isDndRelevant(channel.kind, tenant.country)) {
    // `consent.granted` is already true here — step 2 returned otherwise.
    if (lead.isDnd && !hasDocumentedConsent(context)) {
      return {
        allow: false,
        code: 'DND_BLOCKED',
        message:
          'This number is on the Do Not Disturb registry. You need recorded consent to call it.',
      };
    }

    // A stale "not on DND" result is not evidence: numbers are added to the
    // registry continuously, so an expired check must block until re-scrubbed.
    if (!isDndCheckFresh(lead.dndCheckedAt, now, context.dndCacheTtlHours)) {
      return {
        allow: false,
        code: 'DND_BLOCKED',
        message: 'We need to re-check this number against the DND registry first.',
      };
    }
  }

  // 4. Permitted hours. Unlike the checks above, this resolves on its own — so
  //    it returns a retry time rather than a plain refusal.
  if (channel.kind === 'voice' && tenant.callingHours) {
    const window = nextCallingWindow(now, tenant.callingHours, tenant.timezone);
    if (window) {
      return {
        allow: false,
        code: 'OUTSIDE_HOURS',
        message: 'This is outside your calling hours. It will go out in the next window.',
        retryAt: window,
      };
    }
  }

  // 5. WhatsApp 24-hour session window.
  //
  // Meta permits free-form replies only within 24 hours of the customer's last
  // message. Outside it, an approved template is required — and sending
  // free-form anyway risks the number's quality rating, not just a failed send.
  if (channel.kind === 'whatsapp' && !isSessionWindowOpen(context.lastInboundAt, now)) {
    if (context.templateStatus !== 'approved') {
      return {
        allow: false,
        code: context.templateStatus === null ? 'SESSION_WINDOW_CLOSED' : 'TEMPLATE_NOT_APPROVED',
        message:
          context.templateStatus === null
            ? 'The 24-hour reply window has closed. Send an approved template instead.'
            : 'This template is not approved by Meta yet.',
      };
    }
  }

  // 6. Usage caps — last, because hitting a spend limit is the least severe
  //    reason to stop and the easiest for the customer to resolve.
  if (usage.capExceeded) {
    return {
      allow: false,
      code: 'USAGE_CAP_EXCEEDED',
      message: "You've hit your usage cap for this period. Raise it in Billing to continue.",
    };
  }

  return { allow: true, sandbox: false };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** DND is an Indian TRAI regime; other countries have their own rules. */
function isDndRelevant(kind: ChannelKind, country: string): boolean {
  return country === 'IN' && (kind === 'voice' || kind === 'sms');
}

/**
 * Whether consent is strong enough to override a DND listing.
 *
 * Only an explicit opt-in qualifies. Legitimate interest is a lawful basis for
 * processing data, but it is not a basis for calling a number the person
 * deliberately placed on a do-not-call registry.
 */
function hasDocumentedConsent(context: GuardContext): boolean {
  const consent = context.lead.consent[context.channel.kind];
  return consent?.granted === true && consent.expiresAt === null;
}

function isDndCheckFresh(checkedAt: Date | null, now: Date, ttlHours: number): boolean {
  if (!checkedAt) return false;
  const ageHours = (now.getTime() - checkedAt.getTime()) / 3_600_000;
  return ageHours < ttlHours;
}

export function isSessionWindowOpen(lastInboundAt: Date | null, now: Date): boolean {
  if (!lastInboundAt) return false;
  const hours = (now.getTime() - lastInboundAt.getTime()) / 3_600_000;
  return hours < WHATSAPP_SESSION_WINDOW_HOURS;
}

/**
 * Returns when the next calling window opens, or null if it is open now.
 *
 * Uses `Intl` for the tenant's timezone rather than the server's — a campaign
 * configured for 9am–7pm IST must not dial at 4am because the container runs
 * in UTC.
 */
export function nextCallingWindow(
  now: Date,
  hours: { start: string; end: string },
  timezone: string,
): Date | null {
  const localMinutes = minutesInTimezone(now, timezone);
  const start = parseTimeToMinutes(hours.start);
  const end = parseTimeToMinutes(hours.end);

  if (start === null || end === null) return null;
  if (localMinutes >= start && localMinutes < end) return null;

  const minutesUntilStart =
    localMinutes < start
      ? start - localMinutes
      : 24 * 60 - localMinutes + start; // after the window: wait for tomorrow

  return new Date(now.getTime() + minutesUntilStart * 60_000);
}

function minutesInTimezone(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return hour * 60 + minute;
  } catch {
    // An invalid timezone must not silently fall back to UTC and start dialling
    // at the wrong hour. Returning a value outside any window defers the call.
    return -1;
  }
}

function parseTimeToMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match?.[1] || !match[2]) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;

  return hour * 60 + minute;
}
