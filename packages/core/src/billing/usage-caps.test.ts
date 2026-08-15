import { describe, it, expect } from 'vitest';
import { evaluateUsageCap } from './usage-caps';

describe('evaluateUsageCap', () => {
  it('does not alert below the threshold', () => {
    const result = evaluateUsageCap(50, {
      monthlyLimit: 100,
      action: 'notify',
      alertThresholdPct: 80,
      alertAlreadySent: false,
    });
    expect(result.shouldSendAlert).toBe(false);
  });

  it('alerts once usage crosses the threshold', () => {
    const result = evaluateUsageCap(85, {
      monthlyLimit: 100,
      action: 'notify',
      alertThresholdPct: 80,
      alertAlreadySent: false,
    });
    expect(result.shouldSendAlert).toBe(true);
  });

  it('does not re-alert once already sent', () => {
    const result = evaluateUsageCap(95, {
      monthlyLimit: 100,
      action: 'notify',
      alertThresholdPct: 80,
      alertAlreadySent: true,
    });
    expect(result.shouldSendAlert).toBe(false);
  });

  it('never throttles a notify-only cap, even over the limit', () => {
    const result = evaluateUsageCap(150, {
      monthlyLimit: 100,
      action: 'notify',
      alertThresholdPct: 80,
      alertAlreadySent: true,
    });
    expect(result.shouldThrottle).toBe(false);
  });

  it('throttles a throttle-action cap once at the limit', () => {
    const result = evaluateUsageCap(100, {
      monthlyLimit: 100,
      action: 'throttle',
      alertThresholdPct: 80,
      alertAlreadySent: true,
    });
    expect(result.shouldThrottle).toBe(true);
  });

  it('does not throttle a throttle-action cap below the limit', () => {
    const result = evaluateUsageCap(99, {
      monthlyLimit: 100,
      action: 'throttle',
      alertThresholdPct: 80,
      alertAlreadySent: false,
    });
    expect(result.shouldThrottle).toBe(false);
  });

  it('computes usedPct correctly', () => {
    const result = evaluateUsageCap(25, {
      monthlyLimit: 100,
      action: 'notify',
      alertThresholdPct: 80,
      alertAlreadySent: false,
    });
    expect(result.usedPct).toBeCloseTo(0.25, 5);
  });

  it('does not divide by zero when the limit is zero', () => {
    const result = evaluateUsageCap(10, {
      monthlyLimit: 0,
      action: 'notify',
      alertThresholdPct: 80,
      alertAlreadySent: false,
    });
    expect(Number.isFinite(result.usedPct)).toBe(true);
  });
});
