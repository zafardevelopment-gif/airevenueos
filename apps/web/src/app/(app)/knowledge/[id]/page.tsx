import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, CardHeader, Badge, Alert } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { DocumentActions } from './document-actions';

export const metadata: Metadata = { title: 'Document' };

/**
 * Document detail (screen 25).
 *
 * Shows the extracted chunks, because "what does my AI actually know from this
 * file" is otherwise unanswerable. When an AI gives a wrong answer, this page
 * is where you find out the PDF extracted as three lines of garbage.
 */
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: document } = await supabase
    .from('kb_documents')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!document) notFound();

  const { data: chunks } = await supabase
    .from('kb_chunks')
    .select('id, chunk_index, content, token_count, metadata')
    .eq('document_id', id)
    .order('chunk_index')
    .limit(50);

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

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[26px] font-semibold leading-[32px] text-[var(--text-primary)]">
            {document.title}
          </h1>
          <StatusBadge status={document.status} />
          {document.version > 1 && <Badge tone="steel">v{document.version}</Badge>}
        </div>

        {document.source_url && (
          <p className="m-0 mt-1 truncate font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
            {document.source_url}
          </p>
        )}
      </div>

      {document.status === 'failed' && (
        <Alert tone="coral" title="We could not read this">
          {document.error_message ??
            'The file could not be read. If it is a scanned PDF, upload a text-based version instead.'}
        </Alert>
      )}

      {document.status !== 'indexed' && document.status !== 'failed' && (
        <Alert tone="amber" title="Still processing">
          Your AI cannot use this yet. It usually takes a minute or two.
        </Alert>
      )}

      <Card>
        <CardHeader title="Details" />
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[13px]">
          <Detail label="Source" value={formatSource(document.source)} />
          <Detail label="Type" value={document.mime_type ?? '—'} />
          <Detail label="Size" value={formatBytes(document.byte_size)} />
          <Detail label="Pieces" value={String(document.chunk_count)} />
          <Detail
            label="Added"
            value={new Date(document.created_at).toLocaleString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          />
          {document.indexed_at && (
            <Detail
              label="Ready since"
              value={new Date(document.indexed_at).toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
            />
          )}
        </dl>

        {canEdit && (
          <div className="mt-5">
            <DocumentActions documentId={document.id} title={document.title} />
          </div>
        )}
      </Card>

      {chunks && chunks.length > 0 && (
        <Card padded={false}>
          <div
            className="border-b px-5 py-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
              What your AI reads
            </h2>
            <p className="m-0 mt-1 text-[13px] text-[var(--text-secondary)]">
              We split documents into pieces so the AI can find the right part.
              {document.chunk_count > chunks.length &&
                ` Showing the first ${chunks.length} of ${document.chunk_count}.`}
            </p>
          </div>

          <ul className="m-0 list-none p-0">
            {chunks.map((chunk) => (
              <li
                key={chunk.id}
                className="border-b px-5 py-4 last:border-0"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="mb-2 flex items-center gap-3">
                  <span className="tabular font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
                    #{chunk.chunk_index + 1}
                  </span>
                  {chunkHeading(chunk.metadata) && (
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--signal-amber)]">
                      {chunkHeading(chunk.metadata)}
                    </span>
                  )}
                  <span className="tabular ml-auto font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
                    {chunk.token_count ?? '—'} tokens
                  </span>
                </div>
                <p className="m-0 whitespace-pre-wrap font-[family-name:var(--font-plex-mono)] text-[12px] leading-[19px] text-[var(--text-secondary)]">
                  {chunk.content}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-[var(--text-tertiary)]">{label}</dt>
      <dd className="m-0 text-[var(--text-primary)]">{value}</dd>
    </>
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

function chunkHeading(metadata: unknown): string | null {
  if (typeof metadata !== 'object' || metadata === null) return null;
  const heading = (metadata as Record<string, unknown>).heading;
  return typeof heading === 'string' ? heading : null;
}

function formatSource(source: string): string {
  const labels: Record<string, string> = {
    upload: 'Uploaded file',
    website_crawl: 'Website',
    product: 'Product details',
    manual_faq: 'FAQ',
    youtube: 'Video',
  };
  return labels[source] ?? source;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
