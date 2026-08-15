/**
 * Campaign scheduling and retry policy.
 *
 * Pure functions the worker's `campaign_tick` job calls to decide which leads
 * are due right now and when a failed attempt should retry — same reasoning
 * as the outbound guard: a scheduling decision that lives only inside a
 * worker loop cannot be unit tested without a running queue, and this is
 * exactly the kind of "why didn't my campaign call this lead" logic that
 * needs to be auditable independent of any database state.
 */

export interface CampaignSchedule {
  /** Lowercase three-letter days: 'mon', 'tue', ... */
  days: string[];
  startTime: string; // "09:00"
  endTime: string; // "19:00"
  timezone: string;
}

export interface RetryPolicy {
  maxAttempts: number;
  /** Hours to wait before each subsequent attempt — index 0 is the first retry. */
  backoffHours: number[];
}

const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * Whether the campaign's calling/sending window is open right now, in the
 * campaign's configured timezone.
 *
 * Deliberately independent of the outbound guard's own calling-hours check
 * (packages/core/src/compliance/outbound-guard.ts) — that check is per-lead
 * and per-channel compliance; this is per-campaign scheduling. A campaign
 * might schedule sends for 10am–2pm even though the tenant's broader calling
 * hours run 9am–7pm, and the guard still applies on top regardless.
 */
export function isWithinSchedule(schedule: CampaignSchedule, now: Date): boolean {
  if (schedule.days.length === 0) return false;

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: schedule.timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const weekday = parts.find((p) => p.type === 'weekday')?.value.toLowerCase().slice(0, 3);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  if (!weekday || !DAY_CODES.includes(weekday as (typeof DAY_CODES)[number])) return false;
  if (!schedule.days.includes(weekday)) return false;

  const nowMinutes = hour * 60 + minute;
  const start = parseTime(schedule.startTime);
  const end = parseTime(schedule.endTime);
  if (start === null || end === null) return false;

  return nowMinutes >= start && nowMinutes < end;
}

function parseTime(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match?.[1] || !match[2]) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export interface RetryDecision {
  shouldRetry: boolean;
  nextAttemptAt: Date | null;
  /** Set when shouldRetry is false — the reason a lead moves to 'failed' rather than being rescheduled. */
  exhaustedReason?: string;
}

/**
 * Decides whether a failed campaign attempt should be retried and when.
 *
 * `attemptCount` is the count AFTER the attempt that just failed (i.e. 1 means
 * the first attempt just failed) — this is what `backoffHours[attemptCount - 1]`
 * indexes into, so attempt 1 failing looks up backoffHours[0].
 */
export function decideRetry(
  attemptCount: number,
  policy: RetryPolicy,
  now: Date,
): RetryDecision {
  if (attemptCount >= policy.maxAttempts) {
    return {
      shouldRetry: false,
      nextAttemptAt: null,
      exhaustedReason: `Reached the maximum of ${policy.maxAttempts} attempts`,
    };
  }

  const backoffIndex = attemptCount - 1;
  const hours = policy.backoffHours[backoffIndex] ?? policy.backoffHours.at(-1) ?? 24;

  return {
    shouldRetry: true,
    nextAttemptAt: new Date(now.getTime() + hours * 3_600_000),
  };
}

// ---------------------------------------------------------------------------
// Lead filter matching
// ---------------------------------------------------------------------------

export interface LeadFilter {
  status?: string[];
  temperature?: string[];
  source?: string[];
  minIntentScore?: number;
}

export interface FilterableLead {
  status: string;
  temperature: string;
  source: string | null;
  intentScore: number;
}

/**
 * Whether a lead matches a campaign's targeting filter.
 *
 * An empty/absent criterion means "no restriction on this dimension," not
 * "matches nothing" — a filter with no `status` key should not exclude every
 * lead, since most campaigns only care about one or two dimensions.
 */
export function matchesFilter(lead: FilterableLead, filter: LeadFilter): boolean {
  if (filter.status?.length && !filter.status.includes(lead.status)) return false;
  if (filter.temperature?.length && !filter.temperature.includes(lead.temperature)) return false;
  if (filter.source?.length && (!lead.source || !filter.source.includes(lead.source))) return false;
  if (filter.minIntentScore !== undefined && lead.intentScore < filter.minIntentScore) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Daily limit
// ---------------------------------------------------------------------------

/**
 * How many more sends a campaign may make today, given its daily limit and
 * how many it has already made.
 *
 * A `null` limit means unlimited — returns Infinity so callers can compare
 * without a special case.
 */
export function remainingDailyCapacity(dailyLimit: number | null, sentToday: number): number {
  if (dailyLimit === null) return Infinity;
  return Math.max(0, dailyLimit - sentToday);
}
