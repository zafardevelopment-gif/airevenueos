import { describe, it, expect } from 'vitest';
import {
  isWithinSchedule,
  decideRetry,
  matchesFilter,
  remainingDailyCapacity,
  type CampaignSchedule,
  type RetryPolicy,
} from './scheduling';

describe('isWithinSchedule', () => {
  const weekdaySchedule: CampaignSchedule = {
    days: ['mon', 'tue', 'wed', 'thu', 'fri'],
    startTime: '09:00',
    endTime: '19:00',
    timezone: 'Asia/Kolkata',
  };

  it('is open during a scheduled weekday and hour', () => {
    // 2026-07-27 is a Monday.
    const monday = new Date('2026-07-27T10:00:00+05:30');
    expect(isWithinSchedule(weekdaySchedule, monday)).toBe(true);
  });

  it('is closed on a day not in the schedule', () => {
    // 2026-07-25 is a Saturday.
    const saturday = new Date('2026-07-25T10:00:00+05:30');
    expect(isWithinSchedule(weekdaySchedule, saturday)).toBe(false);
  });

  it('is closed before the start time', () => {
    const early = new Date('2026-07-27T06:00:00+05:30');
    expect(isWithinSchedule(weekdaySchedule, early)).toBe(false);
  });

  it('is closed after the end time', () => {
    const late = new Date('2026-07-27T20:00:00+05:30');
    expect(isWithinSchedule(weekdaySchedule, late)).toBe(false);
  });

  it('is closed with an empty days list', () => {
    const schedule: CampaignSchedule = { ...weekdaySchedule, days: [] };
    const monday = new Date('2026-07-27T10:00:00+05:30');
    expect(isWithinSchedule(schedule, monday)).toBe(false);
  });

  it('uses the campaign timezone, not the server timezone', () => {
    // 04:00 UTC is 09:30 IST — inside the window.
    const utcTime = new Date('2026-07-27T04:00:00Z');
    expect(isWithinSchedule(weekdaySchedule, utcTime)).toBe(true);
  });
});

describe('decideRetry', () => {
  const policy: RetryPolicy = { maxAttempts: 3, backoffHours: [4, 24, 72] };
  const now = new Date('2026-07-27T12:00:00Z');

  it('schedules the first retry using the first backoff value', () => {
    const result = decideRetry(1, policy, now);
    expect(result.shouldRetry).toBe(true);
    expect(result.nextAttemptAt?.getTime()).toBe(now.getTime() + 4 * 3_600_000);
  });

  it('schedules the second retry using the second backoff value', () => {
    const result = decideRetry(2, policy, now);
    expect(result.nextAttemptAt?.getTime()).toBe(now.getTime() + 24 * 3_600_000);
  });

  it('does not retry once max attempts is reached', () => {
    const result = decideRetry(3, policy, now);
    expect(result.shouldRetry).toBe(false);
    expect(result.nextAttemptAt).toBeNull();
    expect(result.exhaustedReason).toContain('3');
  });

  it('does not retry past max attempts', () => {
    const result = decideRetry(5, policy, now);
    expect(result.shouldRetry).toBe(false);
  });

  it('falls back to the last backoff value if attempts exceed the configured list', () => {
    const shortPolicy: RetryPolicy = { maxAttempts: 5, backoffHours: [4] };
    const result = decideRetry(3, shortPolicy, now);
    expect(result.shouldRetry).toBe(true);
    expect(result.nextAttemptAt?.getTime()).toBe(now.getTime() + 4 * 3_600_000);
  });
});

describe('matchesFilter', () => {
  const lead = { status: 'contacted', temperature: 'warm', source: 'website', intentScore: 60 };

  it('matches an empty filter (no restrictions)', () => {
    expect(matchesFilter(lead, {})).toBe(true);
  });

  it('matches when status is in the filter list', () => {
    expect(matchesFilter(lead, { status: ['new', 'contacted'] })).toBe(true);
  });

  it('excludes when status is not in the filter list', () => {
    expect(matchesFilter(lead, { status: ['won'] })).toBe(false);
  });

  it('excludes when temperature does not match', () => {
    expect(matchesFilter(lead, { temperature: ['hot'] })).toBe(false);
  });

  it('excludes a lead with no source when source filter is set', () => {
    const noSource = { ...lead, source: null };
    expect(matchesFilter(noSource, { source: ['website'] })).toBe(false);
  });

  it('excludes below the minimum intent score', () => {
    expect(matchesFilter(lead, { minIntentScore: 70 })).toBe(false);
  });

  it('includes at or above the minimum intent score', () => {
    expect(matchesFilter(lead, { minIntentScore: 60 })).toBe(true);
  });

  it('requires all specified criteria to match simultaneously', () => {
    expect(
      matchesFilter(lead, { status: ['contacted'], temperature: ['warm'], minIntentScore: 50 }),
    ).toBe(true);
    expect(
      matchesFilter(lead, { status: ['contacted'], temperature: ['hot'], minIntentScore: 50 }),
    ).toBe(false);
  });
});

describe('remainingDailyCapacity', () => {
  it('returns Infinity for an unlimited campaign', () => {
    expect(remainingDailyCapacity(null, 500)).toBe(Infinity);
  });

  it('returns the remaining count under the limit', () => {
    expect(remainingDailyCapacity(100, 30)).toBe(70);
  });

  it('never returns negative capacity', () => {
    expect(remainingDailyCapacity(100, 150)).toBe(0);
  });

  it('returns zero exactly at the limit', () => {
    expect(remainingDailyCapacity(100, 100)).toBe(0);
  });
});
