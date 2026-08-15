import { serviceClient } from '../internal/service-client';

/**
 * Enqueues invoice generation for any subscription whose current period has
 * ended, then advances that subscription to the next period.
 *
 * Checks every few hours rather than daily — a subscription's period end is
 * a specific timestamp, not a calendar day, so a coarser check would let a
 * tenant's next-period usage start accruing before this period's invoice is
 * cut.
 */
export function startInvoiceScheduler(intervalMs = 6 * 60 * 60_000): () => void {
  const check = () => {
    generateDueInvoices().catch((cause: unknown) => {
      console.error('[invoice-scheduler] enqueue failed', cause);
    });
  };

  check();
  const timer = setInterval(check, intervalMs);
  return () => clearInterval(timer);
}

async function generateDueInvoices(): Promise<void> {
  const db = serviceClient();

  const { data: dueSubscriptions } = await db
    .from('subscriptions')
    .select('id, tenant_id, current_period_start, current_period_end')
    .in('status', ['trialing', 'active'])
    .lte('current_period_end', new Date().toISOString());

  for (const subscription of dueSubscriptions ?? []) {
    await db.from('jobs').insert({
      tenant_id: subscription.tenant_id,
      kind: 'invoice_generation',
      payload: { subscriptionId: subscription.id },
    } as never);

    const periodLengthMs =
      new Date(subscription.current_period_end).getTime() -
      new Date(subscription.current_period_start).getTime();

    await db
      .from('subscriptions')
      .update({
        current_period_start: subscription.current_period_end,
        current_period_end: new Date(
          new Date(subscription.current_period_end).getTime() + periodLengthMs,
        ).toISOString(),
      } as never)
      .eq('id', subscription.id);
  }
}
