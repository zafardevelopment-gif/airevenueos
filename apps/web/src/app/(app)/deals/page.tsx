import type { Metadata } from 'next';
import { requireSession, supabaseServer } from '@/lib/auth';
import { DealsBoard } from './deals-board';

export const metadata: Metadata = { title: 'Deals' };

/**
 * Deals pipeline (screen 36).
 *
 * Board rendering and stage-move interaction live in the client component —
 * per the design system's keyboard-navigability requirement, moving a card
 * works via an accessible control (not drag-only), since drag-and-drop alone
 * is unusable without a mouse.
 */
export default async function DealsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: deals } = await supabase
    .from('deals')
    .select('id, title, stage, value, currency, lead_id, expected_close_date')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  const leadIds = [...new Set((deals ?? []).map((d) => d.lead_id).filter((id): id is string => Boolean(id)))];
  const { data: leads } =
    leadIds.length > 0
      ? await supabase.from('leads').select('id, full_name, phone_e164').in('id', leadIds)
      : { data: [] };

  const leadsById = new Map((leads ?? []).map((l) => [l.id, l]));

  const enriched = (deals ?? []).map((deal) => ({
    ...deal,
    leadName: deal.lead_id
      ? leadsById.get(deal.lead_id)?.full_name ?? leadsById.get(deal.lead_id)?.phone_e164 ?? null
      : null,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Deals
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Track what&apos;s in progress, from first conversation to close.
        </p>
      </div>

      <DealsBoard deals={enriched} />
    </div>
  );
}
