import { describe, it, expect } from 'vitest';
import { assignAbVariant } from './ab-assignment';

describe('assignAbVariant', () => {
  it('assigns variant A when it has fewer conversations', () => {
    expect(assignAbVariant({ variantACount: 3, variantBCount: 5 })).toBe('a');
  });

  it('assigns variant B when it has fewer conversations', () => {
    expect(assignAbVariant({ variantACount: 5, variantBCount: 3 })).toBe('b');
  });

  it('assigns variant A on a tie', () => {
    expect(assignAbVariant({ variantACount: 4, variantBCount: 4 })).toBe('a');
  });

  it('assigns variant A when both counts are zero', () => {
    expect(assignAbVariant({ variantACount: 0, variantBCount: 0 })).toBe('a');
  });

  it('converges to an even split across repeated assignments', () => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 100; i++) {
      const variant = assignAbVariant({ variantACount: a, variantBCount: b });
      if (variant === 'a') a += 1;
      else b += 1;
    }
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
  });
});
