import { describe, it, expect } from 'vitest';
import { computeDedupeKey, groupForImport, mergeImportRows } from './dedupe';

describe('computeDedupeKey', () => {
  it('prefers phone over email when both are present', () => {
    const key = computeDedupeKey({ phone: '+919876543210', email: 'a@b.com' });
    expect(key).toBe('+919876543210');
  });

  it('normalizes phone formatting differences to the same key', () => {
    const a = computeDedupeKey({ phone: '+91 98765 43210' });
    const b = computeDedupeKey({ phone: '+919876543210' });
    const c = computeDedupeKey({ phone: '91-9876-543210' });
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('adds a leading + if missing', () => {
    expect(computeDedupeKey({ phone: '919876543210' })).toBe('+919876543210');
  });

  it('falls back to email when no phone is given', () => {
    expect(computeDedupeKey({ email: 'Rohan@Example.com' })).toBe('rohan@example.com');
  });

  it('normalizes email case', () => {
    const a = computeDedupeKey({ email: 'ROHAN@EXAMPLE.COM' });
    const b = computeDedupeKey({ email: 'rohan@example.com' });
    expect(a).toBe(b);
  });

  it('returns null when neither phone nor email is present', () => {
    expect(computeDedupeKey({})).toBeNull();
  });

  it('returns null for a phone that is only punctuation', () => {
    expect(computeDedupeKey({ phone: '---' })).toBeNull();
  });

  it('returns null for an empty-string email', () => {
    expect(computeDedupeKey({ email: '   ' })).toBeNull();
  });
});

describe('groupForImport', () => {
  it('separates unmatchable rows with no phone or email', () => {
    const result = groupForImport([{ rowIndex: 0, fullName: 'No Contact Info' }]);
    expect(result.unmatchable).toHaveLength(1);
    expect(result.unique).toHaveLength(0);
    expect(result.duplicateGroups).toHaveLength(0);
  });

  it('treats a single occurrence as unique', () => {
    const result = groupForImport([{ rowIndex: 0, phone: '+919876543210' }]);
    expect(result.unique).toHaveLength(1);
    expect(result.duplicateGroups).toHaveLength(0);
  });

  it('groups two rows with the same phone as duplicates', () => {
    const result = groupForImport([
      { rowIndex: 0, phone: '+91 98765 43210', fullName: 'Rohan' },
      { rowIndex: 1, phone: '+919876543210', fullName: 'Rohan Sharma' },
    ]);
    expect(result.unique).toHaveLength(0);
    expect(result.duplicateGroups).toHaveLength(1);
    expect(result.duplicateGroups[0]?.rows).toHaveLength(2);
  });

  it('does not conflate two different people', () => {
    const result = groupForImport([
      { rowIndex: 0, phone: '+919876543210' },
      { rowIndex: 1, phone: '+911234567890' },
    ]);
    expect(result.unique).toHaveLength(2);
    expect(result.duplicateGroups).toHaveLength(0);
  });

  it('handles a mix of unique, duplicate, and unmatchable rows', () => {
    const result = groupForImport([
      { rowIndex: 0, phone: '+919876543210' },
      { rowIndex: 1, phone: '+919876543210' },
      { rowIndex: 2, phone: '+911111111111' },
      { rowIndex: 3, fullName: 'No contact' },
    ]);
    expect(result.unique).toHaveLength(1);
    expect(result.duplicateGroups).toHaveLength(1);
    expect(result.unmatchable).toHaveLength(1);
  });
});

describe('mergeImportRows', () => {
  it('fills in a missing name from a later row', () => {
    const merged = mergeImportRows([
      { rowIndex: 0, phone: '+919876543210' },
      { rowIndex: 1, phone: '+919876543210', fullName: 'Rohan Sharma' },
    ]);
    expect(merged.fullName).toBe('Rohan Sharma');
  });

  it('prefers the longer, more complete name when both rows have one', () => {
    const merged = mergeImportRows([
      { rowIndex: 0, phone: '+919876543210', fullName: 'Rohan' },
      { rowIndex: 1, phone: '+919876543210', fullName: 'Rohan Sharma' },
    ]);
    expect(merged.fullName).toBe('Rohan Sharma');
  });

  it('fills in an email absent from the first row', () => {
    const merged = mergeImportRows([
      { rowIndex: 0, phone: '+919876543210' },
      { rowIndex: 1, phone: '+919876543210', email: 'rohan@example.com' },
    ]);
    expect(merged.email).toBe('rohan@example.com');
  });

  it('keeps the first row index for traceability', () => {
    const merged = mergeImportRows([
      { rowIndex: 5, phone: '+919876543210' },
      { rowIndex: 9, phone: '+919876543210', fullName: 'Rohan' },
    ]);
    expect(merged.rowIndex).toBe(5);
  });

  it('throws on an empty group rather than silently returning something wrong', () => {
    expect(() => mergeImportRows([])).toThrow();
  });
});
