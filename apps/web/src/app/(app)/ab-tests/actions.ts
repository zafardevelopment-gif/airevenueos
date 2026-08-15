'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { evaluateAbTest } from '@arvo/core';
import { requireCapability, supabaseServer } from '@/lib/auth';

const createTestSchema = z.object({
  name: z.string().trim().min(1, 'Give the test a name.').max(200),
  employeeId: z.string().uuid('Choose an AI employee.'),
  campaignId: z.string().uuid().optional(),
  variantAVersionId: z.string().uuid('Choose variant A.'),
  variantBVersionId: z.string().uuid('Choose variant B.'),
});

export async function createAbTest(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('ab_tests.manage');

  const parsed = createTestSchema.safeParse({
    name: formData.get('name'),
    employeeId: formData.get('employeeId'),
    campaignId: formData.get('campaignId') || undefined,
    variantAVersionId: formData.get('variantAVersionId'),
    variantBVersionId: formData.get('variantBVersionId'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  if (parsed.data.variantAVersionId === parsed.data.variantBVersionId) {
    return err(appError('VALIDATION', 'Variant A and B must be different prompt versions.'));
  }

  const supabase = await supabaseServer();
  const { data: test, error } = await supabase
    .from('prompt_ab_tests')
    .insert({
      tenant_id: session.tenantId,
      employee_id: parsed.data.employeeId,
      campaign_id: parsed.data.campaignId ?? null,
      name: parsed.data.name,
      variant_a_version_id: parsed.data.variantAVersionId,
      variant_b_version_id: parsed.data.variantBVersionId,
    })
    .select('id')
    .single();

  if (error || !test) return err(appError('INTERNAL', 'We could not create that test.'));

  revalidatePath('/ab-tests');
  return ok({ id: test.id });
}

/**
 * Stops a running test and records the winner.
 *
 * The winner is computed here from `prompt_ab_assignments` joined against
 * conversation outcomes, using the same `evaluateAbTest` function the
 * insights engine uses — one significance rule everywhere, not a second
 * ad-hoc comparison written for this screen.
 */
export async function stopAbTest(testId: string): Promise<Result<null>> {
  await requireCapability('ab_tests.manage');

  const parsed = z.object({ testId: z.string().uuid() }).safeParse({ testId });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown test.'));

  const supabase = await supabaseServer();

  const { data: assignments } = await supabase
    .from('prompt_ab_assignments')
    .select('variant, conversation_id')
    .eq('test_id', parsed.data.testId);

  const conversationIds = (assignments ?? []).map((a) => a.conversation_id);
  const { data: conversations } =
    conversationIds.length > 0
      ? await supabase.from('conversations').select('id, outcome').in('id', conversationIds)
      : { data: [] };

  const outcomeByConversation = new Map((conversations ?? []).map((c) => [c.id, c.outcome]));

  let variantATotal = 0;
  let variantAConversions = 0;
  let variantBTotal = 0;
  let variantBConversions = 0;

  for (const assignment of assignments ?? []) {
    const outcome = outcomeByConversation.get(assignment.conversation_id);
    const converted = outcome === 'demo_booked' || outcome === 'won';
    if (assignment.variant === 'a') {
      variantATotal += 1;
      if (converted) variantAConversions += 1;
    } else {
      variantBTotal += 1;
      if (converted) variantBConversions += 1;
    }
  }

  const verdict = evaluateAbTest({ variantAConversions, variantATotal, variantBConversions, variantBTotal });

  const { error } = await supabase
    .from('prompt_ab_tests')
    .update({ status: 'completed', winner: verdict.winner, ended_at: new Date().toISOString() })
    .eq('id', parsed.data.testId);

  if (error) return err(appError('INTERNAL', 'We could not stop that test.'));

  revalidatePath('/ab-tests');
  revalidatePath(`/ab-tests/${parsed.data.testId}`);
  return ok(null);
}
