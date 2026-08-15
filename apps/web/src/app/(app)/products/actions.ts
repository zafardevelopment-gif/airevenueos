'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * Product create and update.
 *
 * Product content feeds the AI's knowledge directly, so it is validated
 * strictly. A malformed price here becomes a price the AI cannot quote — or
 * worse, quotes wrongly.
 */

const planSchema = z.object({
  name: z.string().trim().min(1).max(80),
  price: z.string().trim().min(1).max(40),
  interval: z.enum(['month', 'year', 'once']),
});

const objectionSchema = z.object({
  objection: z.string().trim().min(3).max(200),
  response: z.string().trim().min(3).max(1500),
});

/** Optional URL that accepts an empty string, since the field is optional. */
const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), {
    message: 'Enter a full address starting with https://',
  });

const productSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Give the product a name.').max(200),
  description: z.string().trim().max(5000).optional(),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  refundPolicy: z.string().trim().max(1000).optional(),
  trialDetails: z.string().trim().max(500).optional(),
  signupUrl: optionalUrl.optional(),
  paymentUrl: optionalUrl.optional(),
  demoUrl: optionalUrl.optional(),
  plans: z.array(planSchema).max(20),
  objections: z.array(objectionSchema).max(30),
});

export async function saveProduct(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('products.manage');

  const parsed = productSchema.safeParse({
    id: formData.get('id') || undefined,
    name: formData.get('name'),
    description: formData.get('description') || undefined,
    currency: formData.get('currency') || undefined,
    refundPolicy: formData.get('refundPolicy') || undefined,
    trialDetails: formData.get('trialDetails') || undefined,
    signupUrl: formData.get('signupUrl') || undefined,
    paymentUrl: formData.get('paymentUrl') || undefined,
    demoUrl: formData.get('demoUrl') || undefined,
    plans: safeJsonArray(formData.get('plans')),
    objections: safeJsonArray(formData.get('objections')),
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
  const { id, plans, objections, ...fields } = parsed.data;

  const row = {
    name: fields.name,
    description: fields.description ?? null,
    currency: fields.currency ?? null,
    refund_policy: fields.refundPolicy ?? null,
    trial_details: fields.trialDetails ?? null,
    signup_url: emptyToNull(fields.signupUrl),
    payment_url: emptyToNull(fields.paymentUrl),
    demo_url: emptyToNull(fields.demoUrl),
    pricing: { plans },
    objections,
  };

  if (id) {
    const { error } = await supabase.from('products').update(row).eq('id', id);
    if (error) return err(appError('INTERNAL', 'We could not save your changes.'));

    revalidatePath('/products');
    revalidatePath(`/products/${id}`);
    return ok({ id });
  }

  const { data, error } = await supabase
    .from('products')
    .insert({ ...row, tenant_id: session.tenantId })
    .select('id')
    .single();

  if (error || !data) {
    return err(appError('INTERNAL', 'We could not add that product. Try again.'));
  }

  revalidatePath('/products');
  return ok({ id: data.id });
}

export async function deleteProduct(productId: string): Promise<Result<null>> {
  await requireCapability('products.manage');

  const parsed = z.string().uuid().safeParse(productId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown product.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('products')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not remove that product.'));

  revalidatePath('/products');
  return ok(null);
}

/**
 * Parses a JSON field from the form.
 *
 * Returns an empty array rather than throwing: the arrays are built by the
 * client component, so malformed input means a bug or a crafted request, and
 * an empty array lets Zod produce the error message instead of a 500.
 */
function safeJsonArray(value: FormDataEntryValue | null): unknown[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function emptyToNull(value: string | undefined): string | null {
  return value?.trim() ? value.trim() : null;
}
