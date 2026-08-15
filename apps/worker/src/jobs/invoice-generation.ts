import { calculateInvoice } from '@arvo/core';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

export interface InvoiceGenerationPayload {
  subscriptionId: string;
}

/**
 * Generates a draft invoice for one subscription's current billing period.
 *
 * Draft, not open/paid — this job only computes what is owed from the plan
 * and this period's actual usage (AI employee count, call minutes). Moving
 * an invoice to 'open' and collecting payment is the checkout/webhook path,
 * which is the honest gap in this phase (no live Razorpay/Stripe
 * credentials — see docs/PHASE-8-SUMMARY.md). A tenant can see exactly what
 * they will be charged before any payment integration exists.
 */
export const invoiceGeneration: JobHandler = async (job) => {
  const payload = job.payload as unknown as InvoiceGenerationPayload;
  const db = serviceClient();

  const { data: subscription } = await db
    .from('subscriptions')
    .select('id, tenant_id, plan_id, current_period_start, current_period_end')
    .eq('id', payload.subscriptionId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (!subscription) return;

  const { data: plan } = await db
    .from('plans')
    .select('base_price, price_per_employee, price_per_call_minute, currency')
    .eq('id', subscription.plan_id)
    .maybeSingle();

  if (!plan) return;

  const [{ count: employeeCount }, { data: usageRows }] = await Promise.all([
    db
      .from('ai_employees')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', job.tenant_id)
      .is('deleted_at', null),
    db
      .from('usage_daily')
      .select('quantity')
      .eq('tenant_id', job.tenant_id)
      .eq('metric', 'call_seconds')
      .gte('day', subscription.current_period_start.slice(0, 10))
      .lt('day', subscription.current_period_end.slice(0, 10)),
  ]);

  const callSeconds = (usageRows ?? []).reduce((sum, r) => sum + Number(r.quantity), 0);
  const callMinutes = callSeconds / 60;

  const { subtotal, discountAmount, gstAmount, total } = calculateInvoice({
    basePrice: Number(plan.base_price),
    pricePerEmployee: Number(plan.price_per_employee),
    employeeCount: employeeCount ?? 0,
    pricePerCallMinute: Number(plan.price_per_call_minute),
    callMinutes,
  });

  await db.from('invoices').insert({
    tenant_id: job.tenant_id,
    subscription_id: subscription.id,
    period_start: subscription.current_period_start,
    period_end: subscription.current_period_end,
    subtotal,
    discount_amount: discountAmount,
    gst_amount: gstAmount,
    total,
    currency: plan.currency,
    status: 'draft',
    line_items: [
      { label: 'Base plan', amount: Number(plan.base_price) },
      ...(employeeCount
        ? [{ label: `${employeeCount} AI employee(s)`, amount: Number(plan.price_per_employee) * employeeCount }]
        : []),
      ...(callMinutes > 0
        ? [{ label: `${Math.round(callMinutes)} call minutes`, amount: Number(plan.price_per_call_minute) * callMinutes }]
        : []),
    ],
  } as never);
};
