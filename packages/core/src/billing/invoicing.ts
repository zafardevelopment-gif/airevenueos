/**
 * Invoice line-item and total calculation.
 *
 * Pure arithmetic, deliberately separate from any provider/DB code so the
 * exact GST/discount math an invoice PDF shows is unit-testable without a
 * database — and so the reseller markup calculation (also here) uses the
 * same rounding rule as everything else on the invoice.
 */

export interface PlanCharge {
  basePrice: number;
  pricePerEmployee: number;
  employeeCount: number;
  pricePerCallMinute: number;
  callMinutes: number;
}

export interface Coupon {
  discountType: 'percent' | 'fixed';
  discountValue: number;
}

export interface InvoiceCalculation {
  subtotal: number;
  discountAmount: number;
  gstAmount: number;
  total: number;
}

const GST_RATE = 0.18;

/** Rounds to 2 decimal places — every money value on an invoice does this once, at the end of each calculation. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateSubtotal(charge: PlanCharge): number {
  return round2(
    charge.basePrice +
      charge.pricePerEmployee * charge.employeeCount +
      charge.pricePerCallMinute * charge.callMinutes,
  );
}

/**
 * Applies a coupon to a subtotal.
 *
 * The discount can never exceed the subtotal — a coupon does not produce a
 * negative invoice, it simply zeroes it out.
 */
export function applyCoupon(subtotal: number, coupon: Coupon | null): number {
  if (!coupon) return 0;

  const raw =
    coupon.discountType === 'percent'
      ? subtotal * (coupon.discountValue / 100)
      : coupon.discountValue;

  return round2(Math.min(raw, subtotal));
}

export function calculateInvoice(
  charge: PlanCharge,
  coupon: Coupon | null = null,
  gstRate = GST_RATE,
): InvoiceCalculation {
  const subtotal = calculateSubtotal(charge);
  const discountAmount = applyCoupon(subtotal, coupon);
  const taxableAmount = subtotal - discountAmount;
  const gstAmount = round2(taxableAmount * gstRate);
  const total = round2(taxableAmount + gstAmount);

  return { subtotal, discountAmount, gstAmount, total };
}

export interface ResellerMarkup {
  markupType: 'percent' | 'fixed';
  markupValue: number;
}

/**
 * What a reseller's sub-tenant actually pays, given the platform's own cost
 * for that sub-tenant. Returned alongside the unmarked-up `platformCost` so
 * both the sub-tenant's invoice total and the reseller's margin are visible
 * from the same calculation — see `invoices.platform_cost` (migration 0017).
 */
export function applyResellerMarkup(platformCost: number, markup: ResellerMarkup): number {
  const marked =
    markup.markupType === 'percent'
      ? platformCost * (1 + markup.markupValue / 100)
      : platformCost + markup.markupValue;

  return round2(Math.max(marked, 0));
}
