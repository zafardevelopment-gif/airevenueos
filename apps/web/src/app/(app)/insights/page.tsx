import type { Metadata } from 'next';
import { requireSession, supabaseServer } from '@/lib/auth';
import { InsightList } from './insight-list';

export const metadata: Metadata = { title: 'AI insights' };

/**
 * AI insights feed (screen 47).
 *
 * Shows only `status = 'new'` — accepted/dismissed insights drop off this
 * queue once reviewed, since this screen's job is "what needs my attention,"
 * not a permanent history. Written by the weekly learning-loop worker job
 * (apps/worker/src/jobs/learning-loop.ts).
 */
export default async function InsightsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: insights } = await supabase
    .from('ai_insights')
    .select('id, kind, title, body, confidence, created_at')
    .eq('tenant_id', session.tenantId)
    .eq('status', 'new')
    .order('created_at', { ascending: false });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          AI insights
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Patterns the learning loop found in your conversations — review and decide what to act on.
        </p>
      </div>

      <InsightList insights={insights ?? []} />
    </div>
  );
}
