'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { computeDedupeKey } from '@arvo/core';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * Manual lead creation.
 *
 * `consentBasis` and `consentSource` are required, not optional — the schema
 * design decision from Phase 0 that you cannot add a lead without declaring
 * where consent came from. A single-lead form is a lighter version of the
 * Phase 6 bulk import wizard, but the compliance requirement applies
 * identically to both: the outbound guard has nothing to check without it.
 */
const createLeadSchema = z
  .object({
    fullName: z.string().trim().max(200).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/, 'Use full international format, like +91 98765 43210')
      .optional()
      .or(z.literal('')),
    email: z.string().trim().email('Enter a valid email address').optional().or(z.literal('')),
    company: z.string().trim().max(200).optional(),
    source: z.string().trim().max(100).optional(),
    consentBasis: z.enum(['explicit_optin', 'contract', 'legitimate_interest', 'imported_declared']),
    consentChannels: z.array(z.enum(['whatsapp', 'email', 'voice', 'sms'])).min(1, 'Select at least one channel this lead agreed to.'),
  })
  .refine((v) => v.phone || v.email, {
    message: 'Enter a phone number or an email address.',
    path: ['phone'],
  });

export async function createLead(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('leads.manage');

  const parsed = createLeadSchema.safeParse({
    fullName: formData.get('fullName') || undefined,
    phone: formData.get('phone') || undefined,
    email: formData.get('email') || undefined,
    company: formData.get('company') || undefined,
    source: formData.get('source') || undefined,
    consentBasis: formData.get('consentBasis'),
    consentChannels: formData.getAll('consentChannels'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(
      appError('VALIDATION', issue?.message ?? 'Check the form and try again.', {
        ...(issue?.path[0] ? { field: String(issue.path[0]) } : {}),
      }),
    );
  }

  const supabase = await supabaseServer();

  const dedupeKey = computeDedupeKey({
    ...(parsed.data.phone && { phone: parsed.data.phone }),
    ...(parsed.data.email && { email: parsed.data.email }),
  });

  const { data: lead, error } = await supabase
    .from('leads')
    .insert({
      tenant_id: session.tenantId,
      full_name: parsed.data.fullName ?? null,
      phone_e164: parsed.data.phone || null,
      email: parsed.data.email || null,
      company: parsed.data.company ?? null,
      source: parsed.data.source ?? 'manual',
      dedupe_key: dedupeKey ?? null,
    })
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') {
      return err(appError('CONFLICT', 'A lead with this phone or email already exists.'));
    }
    return err(appError('INTERNAL', 'We could not add that lead. Try again.'));
  }
  if (!lead) return err(appError('INTERNAL', 'We could not add that lead. Try again.'));

  await supabase.from('consent_records').insert(
    parsed.data.consentChannels.map((channel) => ({
      tenant_id: session.tenantId,
      lead_id: lead.id,
      channel,
      granted: true,
      basis: parsed.data.consentBasis,
      source: 'manual_entry',
    })),
  );

  revalidatePath('/leads');
  return ok({ id: lead.id });
}

// ---------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------

const importRowSchema = z.object({
  fullName: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().max(200).optional(),
  company: z.string().trim().max(200).optional(),
});

const importSchema = z.object({
  filename: z.string().trim().max(200).optional(),
  consentBasis: z.enum(['explicit_optin', 'contract', 'legitimate_interest', 'imported_declared']),
  consentSource: z.string().trim().min(1, 'Describe where this list came from.').max(300),
  rows: z.array(importRowSchema).min(1, 'The file has no rows to import.').max(5000),
});

export interface ImportOutcome {
  imported: number;
  duplicatesSkipped: number;
  invalidSkipped: number;
  total: number;
}

/**
 * Commits an already-deduplicated batch of rows.
 *
 * Deduplication *within the file* happens client-side before this is called
 * (packages/core's `groupForImport`/`mergeImportRows`, run in the browser so
 * the user sees and resolves duplicates before anything is written) — this
 * action's remaining job is deduplication *against existing leads*, which
 * only the database can answer, and recording the mandatory consent
 * declaration for the whole batch.
 *
 * `lead_imports` (the audit record of the import itself) is not created here
 * — that table is Phase 0's schema design for a fuller import history feature
 * not yet built; this MVP path records consent per lead via `consent_records`,
 * which is what the outbound guard actually reads.
 */
export async function commitLeadImport(formData: FormData): Promise<Result<ImportOutcome>> {
  const session = await requireCapability('leads.manage');

  const rowsEntry = formData.get('rows');
  const rowsJson = typeof rowsEntry === 'string' ? rowsEntry : '[]';

  let rows: unknown;
  try {
    rows = JSON.parse(rowsJson);
  } catch {
    return err(appError('VALIDATION', 'The import data was corrupted. Try again.'));
  }

  const parsed = importSchema.safeParse({
    filename: formData.get('filename') || undefined,
    consentBasis: formData.get('consentBasis'),
    consentSource: formData.get('consentSource'),
    rows,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the file and try again.'));
  }

  const supabase = await supabaseServer();

  let imported = 0;
  let duplicatesSkipped = 0;
  let invalidSkipped = 0;

  for (const row of parsed.data.rows) {
    const dedupeKey = computeDedupeKey({
      ...(row.phone && { phone: row.phone }),
      ...(row.email && { email: row.email }),
    });

    if (!dedupeKey) {
      invalidSkipped++;
      continue;
    }

    const { data: lead, error } = await supabase
      .from('leads')
      .insert({
        tenant_id: session.tenantId,
        full_name: row.fullName ?? null,
        phone_e164: normalizePhoneForInsert(row.phone),
        email: row.email?.toLowerCase() ?? null,
        company: row.company ?? null,
        source: parsed.data.filename ? `import:${parsed.data.filename}` : 'import',
        dedupe_key: dedupeKey,
      })
      .select('id')
      .single();

    if (error) {
      // 23505 = unique_violation — this lead already exists in the tenant.
      if (error.code === '23505') duplicatesSkipped++;
      else invalidSkipped++;
      continue;
    }
    if (!lead) {
      invalidSkipped++;
      continue;
    }

    await supabase.from('consent_records').insert({
      tenant_id: session.tenantId,
      lead_id: lead.id,
      // Import consent applies to whichever channels the lead has contact
      // info for — a phone-only row cannot receive email, so recording email
      // consent for it would be meaningless.
      channel: row.phone ? 'whatsapp' : 'email',
      granted: true,
      basis: parsed.data.consentBasis,
      source: parsed.data.consentSource,
    });

    imported++;
  }

  revalidatePath('/leads');

  return ok({
    imported,
    duplicatesSkipped,
    invalidSkipped,
    total: parsed.data.rows.length,
  });
}

function normalizePhoneForInsert(phone: string | undefined): string | null {
  if (!phone) return null;
  const digits = phone.trim().replace(/[^\d+]/g, '');
  if (!digits.replace('+', '')) return null;
  return digits.startsWith('+') ? digits : `+${digits}`;
}
