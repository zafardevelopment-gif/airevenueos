import { describe, it, expect } from 'vitest';
import { calculateSubtotal, applyCoupon, calculateInvoice, applyResellerMarkup } from './invoicing';

describe('calculateSubtotal', () => {
  it('sums base price, per-employee, and per-call-minute charges', () => {
    const subtotal = calculateSubtotal({
      basePrice: 999,
      pricePerEmployee: 200,
      employeeCount: 3,
      pricePerCallMinute: 2,
      callMinutes: 100,
    });
    expect(subtotal).toBe(999 + 600 + 200);
  });

  it('handles zero usage', () => {
    const subtotal = calculateSubtotal({
      basePrice: 999,
      pricePerEmployee: 200,
      employeeCount: 0,
      pricePerCallMinute: 2,
      callMinutes: 0,
    });
    expect(subtotal).toBe(999);
  });
});

describe('applyCoupon', () => {
  it('returns 0 discount when there is no coupon', () => {
    expect(applyCoupon(1000, null)).toBe(0);
  });

  it('applies a percentage discount', () => {
    expect(applyCoupon(1000, { discountType: 'percent', discountValue: 20 })).toBe(200);
  });

  it('applies a fixed discount', () => {
    expect(applyCoupon(1000, { discountType: 'fixed', discountValue: 150 })).toBe(150);
  });

  it('never discounts more than the subtotal', () => {
    expect(applyCoupon(100, { discountType: 'fixed', discountValue: 500 })).toBe(100);
  });
});

describe('calculateInvoice', () => {
  it('computes subtotal, discount, GST and total together', () => {
    const result = calculateInvoice(
      { basePrice: 1000, pricePerEmployee: 0, employeeCount: 0, pricePerCallMinute: 0, callMinutes: 0 },
      { discountType: 'percent', discountValue: 10 },
    );
    expect(result.subtotal).toBe(1000);
    expect(result.discountAmount).toBe(100);
    expect(result.gstAmount).toBe(162); // 18% of (1000 - 100)
    expect(result.total).toBe(1062);
  });

  it('applies GST to the full subtotal when there is no coupon', () => {
    const result = calculateInvoice({
      basePrice: 1000,
      pricePerEmployee: 0,
      employeeCount: 0,
      pricePerCallMinute: 0,
      callMinutes: 0,
    });
    expect(result.gstAmount).toBe(180);
    expect(result.total).toBe(1180);
  });

  it('supports a zero GST rate for non-India tenants', () => {
    const result = calculateInvoice(
      { basePrice: 1000, pricePerEmployee: 0, employeeCount: 0, pricePerCallMinute: 0, callMinutes: 0 },
      null,
      0,
    );
    expect(result.gstAmount).toBe(0);
    expect(result.total).toBe(1000);
  });
});

describe('applyResellerMarkup', () => {
  it('applies a percentage markup', () => {
    expect(applyResellerMarkup(1000, { markupType: 'percent', markupValue: 15 })).toBe(1150);
  });

  it('applies a fixed markup', () => {
    expect(applyResellerMarkup(1000, { markupType: 'fixed', markupValue: 200 })).toBe(1200);
  });

  it('never returns a negative amount', () => {
    expect(applyResellerMarkup(50, { markupType: 'fixed', markupValue: -200 })).toBe(0);
  });
});
