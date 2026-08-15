import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, Alert } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { FaqRow } from './faq-row';

export const metadata: Metadata = { title: 'FAQs' };

/**
 * FAQ manager (screen 27).
 *
 * AI-generated FAQs land here unapproved. Nothing unapproved is used in a
 * conversation — the brief requires a human to review generated assets, and an
 * unreviewed AI answer about refunds or guarantees is a liability with the
 * company's name on it.
 *
 * Pending items sort first because reviewing them is the only action this page
 * exists for.
 */
export default async function FaqsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: faqs } = await supabase
    .from('kb_faqs')
    .select('id, question, answer, is_approved, source, sort_order')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('is_approved')
    .order('sort_order');

  const list = faqs ?? [];
  const pending = list.filter((f) => !f.is_approved);
  const approved = list.filter((f) => f.is_approved);

  const canEdit =
    session.role === 'owner' || session.role === 'admin' || session.role === 'manager';

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href="/knowledge"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Knowledge
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          FAQs
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Answers your AI gives word for word. Review anything it wrote before it
          goes out.
        </p>
      </div>

      {pending.length > 0 && (
        <Alert
          tone="amber"
          title={`${pending.length} answer${pending.length === 1 ? '' : 's'} need${pending.length === 1 ? 's' : ''} your review`}
        >
          Your AI wrote these from your documents. It will not use them until you
          approve them — read each one and edit anything that is not quite right.
        </Alert>
      )}

      {list.length === 0 ? (
        <EmptyState
          title="No FAQs yet"
          description="Add documents or crawl your website, then generate FAQs during setup."
        />
      ) : (
        <>
          {pending.length > 0 && (
            <section aria-label="Awaiting review">
              <h2 className="m-0 mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                Awaiting review
              </h2>
              <div className="flex flex-col gap-3">
                {pending.map((faq) => (
                  <FaqRow key={faq.id} faq={faq} canEdit={canEdit} />
                ))}
              </div>
            </section>
          )}

          {approved.length > 0 && (
            <section aria-label="Approved">
              <h2 className="m-0 mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                Approved ({approved.length})
              </h2>
              <div className="flex flex-col gap-3">
                {approved.map((faq) => (
                  <FaqRow key={faq.id} faq={faq} canEdit={canEdit} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

