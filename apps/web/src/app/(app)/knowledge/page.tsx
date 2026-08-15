import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState, Button, Alert } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { UploadPanel } from './upload-panel';
import { CrawlPanel } from './crawl-panel';

export const metadata: Metadata = { title: 'Knowledge' };

/**
 * Document library (screen 24) with the crawl manager (26) alongside.
 *
 * Indexing status is prominent because a document that silently failed to
 * extract is the difference between an AI that answers and one that says "let
 * me check" to everything — and the customer would otherwise have no way to
 * tell which they had.
 */
export default async function KnowledgePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const [{ data: documents }, { data: crawls }, { data: faqs }] = await Promise.all([
    supabase
      .from('kb_documents')
      .select('id, title, source, status, error_message, chunk_count, byte_size, created_at, indexed_at')
      .eq('tenant_id', session.tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('crawl_jobs')
      .select('id, root_url, status, pages_found, pages_indexed, error_message, created_at')
      .eq('tenant_id', session.tenantId)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('kb_faqs')
      .select('id, is_approved')
      .eq('tenant_id', session.tenantId)
      .is('deleted_at', null),
  ]);

  const docs = documents ?? [];
  const failed = docs.filter((d) => d.status === 'failed');
  const indexing = docs.filter((d) => d.status !== 'indexed' && d.status !== 'failed');
  const pendingFaqs = (faqs ?? []).filter((f) => !f.is_approved).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Knowledge
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            What your AI employees know. They answer only from what is here.
          </p>
        </div>
        <Link href="/knowledge/faqs" className="no-underline">
          <Button variant="secondary">
            FAQs{pendingFaqs > 0 ? ` · ${pendingFaqs} to review` : ''}
          </Button>
        </Link>
      </div>

      {failed.length > 0 && (
        <Alert tone="coral" title={`${failed.length} document${failed.length === 1 ? '' : 's'} could not be read`}>
          Your AI cannot use them. The most common cause is a scanned PDF with no
          text layer — upload a text-based version instead.
        </Alert>
      )}

      {indexing.length > 0 && (
        <Alert tone="amber" title={`${indexing.length} document${indexing.length === 1 ? '' : 's'} still indexing`}>
          This usually takes a minute or two. Your AI will start using them
          automatically once done.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <UploadPanel />
        <CrawlPanel recentCrawls={crawls ?? []} />
      </div>

      <Card padded={false}>
        <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
          <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
            Documents{docs.length > 0 ? ` (${docs.length})` : ''}
          </h2>
        </div>

        {docs.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="Nothing here yet"
              description="Upload a price list or brochure, or paste your website URL above. Your AI learns from whatever you add."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Knowledge base documents</caption>
              <thead>
                <tr style={{ background: 'var(--surface-2)' }}>
                  <Th>Document</Th>
                  <Th>Source</Th>
                  <Th>Status</Th>
                  <Th>Chunks</Th>
                  <Th>Added</Th>
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => (
                  <tr
                    key={doc.id}
                    className="border-t"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/knowledge/${doc.id}`}
                        className="text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]"
                      >
                        {doc.title}
                      </Link>
                      {doc.error_message && (
                        <p className="m-0 mt-0.5 text-[12px] text-[var(--ember-coral)]">
                          {doc.error_message}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                      {formatSource(doc.source)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="tabular px-4 py-3 text-right font-[family-name:var(--font-plex-mono)] text-[var(--text-secondary)]">
                      {doc.chunk_count || '—'}
                    </td>
                    <td className="px-4 py-3 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                      {new Date(doc.created_at).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th
      scope="col"
      className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]"
    >
      {children}
    </th>
  );
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { tone: 'teal' | 'amber' | 'coral' | 'steel'; label: string }> = {
    indexed: { tone: 'teal', label: 'Ready' },
    queued: { tone: 'steel', label: 'Queued' },
    extracting: { tone: 'amber', label: 'Reading' },
    embedding: { tone: 'amber', label: 'Indexing' },
    failed: { tone: 'coral', label: 'Failed' },
  };

  const { tone, label } = config[status] ?? { tone: 'steel' as const, label: status };
  return <Badge tone={tone}>{label}</Badge>;
}

function formatSource(source: string): string {
  const labels: Record<string, string> = {
    upload: 'Uploaded',
    website_crawl: 'Website',
    product: 'Product',
    manual_faq: 'FAQ',
    youtube: 'Video',
  };
  return labels[source] ?? source;
}
