/**
 * Lead deduplication.
 *
 * Used both by manual/API lead creation (one row at a time, computing a
 * `dedupe_key` before insert) and by the bulk import wizard (many rows at
 * once, needing to catch duplicates *within the file* before they ever reach
 * the database's unique constraint). Phone takes priority over email as the
 * dedupe key because a phone number is the channel the AI actually calls or
 * WhatsApps on — two rows sharing a phone number are almost certainly the same
 * person even with different email addresses (a work email vs. a personal
 * one is common; a shared phone number is not).
 */

export interface DedupeCandidate {
  phone?: string;
  email?: string;
}

/**
 * Computes the key `leads.dedupe_key` should hold for a candidate.
 *
 * Returns null when neither phone nor email is present — such a lead cannot
 * be deduplicated and the unique index (which is a partial index excluding
 * null keys) correctly does not constrain it.
 */
export function computeDedupeKey(candidate: DedupeCandidate): string | null {
  const phone = normalizePhone(candidate.phone);
  if (phone) return phone;

  const email = normalizeEmail(candidate.email);
  if (email) return email;

  return null;
}

/** Strips everything but leading + and digits, so formatting differences never cause a false miss. */
function normalizePhone(phone: string | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/[^\d+]/g, '');
  if (!digits.replace('+', '')) return null;

  return digits.startsWith('+') ? digits : `+${digits}`;
}

function normalizeEmail(email: string | undefined): string | null {
  const trimmed = email?.trim().toLowerCase();
  return trimmed || null;
}

// ---------------------------------------------------------------------------
// Batch dedup (import wizard)
// ---------------------------------------------------------------------------

export interface ImportRow {
  rowIndex: number;
  phone?: string;
  email?: string;
  fullName?: string;
}

export interface DedupeGroup {
  dedupeKey: string;
  rows: ImportRow[];
}

export interface BatchDedupeResult {
  /** Rows with no phone or email — cannot be deduplicated or usefully contacted. */
  unmatchable: ImportRow[];
  /** Rows whose dedupe key appears only once in this batch. */
  unique: ImportRow[];
  /** Rows sharing a dedupe key with at least one other row in this batch. */
  duplicateGroups: DedupeGroup[];
}

/**
 * Groups import rows by dedupe key so the import wizard can show "these 3
 * rows are the same person" before anything is written — catching duplicates
 * within the uploaded file itself, which the database's unique constraint
 * cannot do (it only catches a new row colliding with an existing one, not
 * two new rows colliding with each other in the same transaction).
 */
export function groupForImport(rows: ImportRow[]): BatchDedupeResult {
  const byKey = new Map<string, ImportRow[]>();
  const unmatchable: ImportRow[] = [];

  for (const row of rows) {
    const key = computeDedupeKey({
      ...(row.phone !== undefined && { phone: row.phone }),
      ...(row.email !== undefined && { email: row.email }),
    });
    if (!key) {
      unmatchable.push(row);
      continue;
    }
    const group = byKey.get(key) ?? [];
    group.push(row);
    byKey.set(key, group);
  }

  const unique: ImportRow[] = [];
  const duplicateGroups: DedupeGroup[] = [];

  for (const [key, group] of byKey) {
    if (group.length === 1) unique.push(group[0]!);
    else duplicateGroups.push({ dedupeKey: key, rows: group });
  }

  return { unmatchable, unique, duplicateGroups };
}

/**
 * Merges a group of duplicate rows into one, preferring the most complete
 * field values — a later row that fills in a name a blank earlier row lacked
 * should not lose that name just because it appeared first.
 */
export function mergeImportRows(rows: ImportRow[]): ImportRow {
  const base = rows[0];
  if (!base) throw new Error('Cannot merge an empty group.');

  return rows.reduce((merged, row) => {
    const phone = merged.phone ?? row.phone;
    const email = merged.email ?? row.email;
    const fullName = longerOf(merged.fullName, row.fullName);

    return {
      rowIndex: merged.rowIndex,
      ...(phone !== undefined && { phone }),
      ...(email !== undefined && { email }),
      ...(fullName !== undefined && { fullName }),
    };
  }, base);
}

function longerOf(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.trim().length > a.trim().length ? b : a;
}
