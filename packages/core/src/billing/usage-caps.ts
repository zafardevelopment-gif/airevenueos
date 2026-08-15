/**
 * Usage cap evaluation.
 *
 * Pure decision function — same shape as the outbound compliance guard
 * (packages/core/src/compliance/outbound-guard.ts): state in, decision out,
 * no database or clock read inside. The outbound guard's `usage.capExceeded`
 * input is exactly the `shouldThrottle` result of this function, computed by
 * the caller before invoking the guard.
 */

export interface UsageCapConfig {
  monthlyLimit: number;
  action: 'notify' | 'throttle';
  alertThresholdPct: number;
  /** Already sent this billing period — do not re-send on every check. */
  alertAlreadySent: boolean;
}

export interface UsageCapDecision {
  /** True once usage has crossed the alert threshold and no alert has gone out yet. */
  shouldSendAlert: boolean;
  /** True only when the cap's action is 'throttle' AND usage has reached the limit. */
  shouldThrottle: boolean;
  usedPct: number;
}

export function evaluateUsageCap(
  currentUsage: number,
  cap: UsageCapConfig,
): UsageCapDecision {
  const usedPct = cap.monthlyLimit > 0 ? currentUsage / cap.monthlyLimit : 0;
  const overThreshold = usedPct * 100 >= cap.alertThresholdPct;
  const atLimit = currentUsage >= cap.monthlyLimit;

  return {
    shouldSendAlert: overThreshold && !cap.alertAlreadySent,
    shouldThrottle: cap.action === 'throttle' && atLimit,
    usedPct,
  };
}
