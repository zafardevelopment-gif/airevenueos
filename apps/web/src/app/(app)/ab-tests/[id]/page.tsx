import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { evaluateAbTest } from '@arvo/core';
import { Card, CardHeader, Badge, StatTile } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { StopTestButton } from './stop-test-button';

export const metadata: Metadata = { title: 'A/B test results' };

/**
 * A/B test results (screen 23, detail view).
 *
 * Live conversion rates are computed the same way for a running test as for
 * a completed one — `evaluateAbTest` is the single significance rule used
 * everywhere (also in the learning loop's insights and `stopAbTest`), so a
 * number shown here never disagrees with what stopping the test will record.
 */
export default async function AbTestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: test } = await supabase
    .from('prompt_ab_tests')
    .select('id, name, status, winner, started_at, ended_at, employee_id, variant_a_version_id, variant_b_version_id')
    .eq('tenant_id', session.tenantId)
    .eq('id', id)
    .maybeSingle();

  if (!test) notFound();

  const [{ data: employee }, { data: versions }, { data: assignments }] = await Promise.all([
    supabase.from('ai_employees').select('name').eq('id', test.employee_id).maybeSingle(),
    supabase
      .from('prompt_versions')
      .select('id, version, change_note')
      .in('id', [test.variant_a_version_id, test.variant_b_version_id]),
    supabase.from('prompt_ab_assignments').select('variant, conversation_id').eq('test_id', test.id),
  ]);

  const versionById = new Map((versions ?? []).map((v) => [v.id, v]));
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

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/ab-tests"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← A/B tests
        </Link>
        <div className="mt-2 flex items-center gap-3">
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            {test.name}
          </h1>
          {test.status === 'running' && <Badge tone="teal">Running</Badge>}
          {test.status === 'completed' && <Badge tone="amber">Completed</Badge>}
          {test.status === 'stopped' && <Badge tone="steel">Stopped</Badge>}
        </div>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">{employee?.name ?? 'Unknown employee'}</p>
      </div>

      {test.status === 'running' && <StopTestButton testId={test.id} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <VariantCard
          label="Variant A"
          version={versionById.get(test.variant_a_version_id)}
          total={variantATotal}
          conversions={variantAConversions}
          rate={verdict.variantARate}
          isWinner={verdict.winner === 'a'}
        />
        <VariantCard
          label="Variant B"
          version={versionById.get(test.variant_b_version_id)}
          total={variantBTotal}
          conversions={variantBConversions}
          rate={verdict.variantBRate}
          isWinner={verdict.winner === 'b'}
        />
      </div>

      <Card>
        <CardHeader title="Verdict" />
        {!verdict.hasSufficientSample ? (
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            Not enough conversations yet to draw a conclusion — each variant needs at least 30 before a winner
            can be called.
          </p>
        ) : verdict.winner === 'inconclusive' ? (
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            Both variants are performing within a few points of each other — not a meaningful enough gap to call
            a winner yet.
          </p>
        ) : (
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            Variant {verdict.winner.toUpperCase()} is meaningfully outperforming the other.
          </p>
        )}
      </Card>
    </div>
  );
}

function VariantCard({
  label,
  version,
  total,
  conversions,
  rate,
  isWinner,
}: {
  label: string;
  version: { version: number; change_note: string | null } | undefined;
  total: number;
  conversions: number;
  rate: number;
  isWinner: boolean;
}) {
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="m-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
          {label} {version && `— v${version.version}`}
        </p>
        {isWinner && <Badge tone="amber">Leading</Badge>}
      </div>
      {version?.change_note && (
        <p className="m-0 mb-3 text-[12px] text-[var(--text-tertiary)]">{version.change_note}</p>
      )}
      <StatTile
        label="Conversion rate"
        value={`${Math.round(rate * 100)}%`}
        hint={`${conversions} of ${total} conversations`}
      />
    </Card>
  );
}
