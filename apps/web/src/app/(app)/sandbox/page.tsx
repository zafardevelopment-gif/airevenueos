import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, Button, Alert } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { SandboxChat } from './sandbox-chat';

export const metadata: Metadata = { title: 'Test your AI' };

/**
 * Sandbox test (screen 14).
 *
 * A real conversation against the real knowledge base, reaching nobody. The
 * customer sees not just what their AI says but whether each answer was
 * actually grounded — which is the thing they cannot judge by reading the
 * reply alone.
 */
export default async function SandboxPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const [{ data: employees }, { count: docCount }] = await Promise.all([
    supabase
      .from('ai_employees')
      .select('id, name, languages, active_prompt_version_id, status')
      .eq('tenant_id', session.tenantId)
      .is('deleted_at', null)
      .order('created_at'),
    supabase
      .from('kb_documents')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', session.tenantId)
      .eq('status', 'indexed')
      .is('deleted_at', null),
  ]);

  const ready = (employees ?? []).filter((e) => e.active_prompt_version_id);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Test your AI
        </h1>
        <p className="m-0 mt-1 text-[15px] leading-[23px] text-[var(--text-secondary)]">
          A real conversation using your real knowledge. Nobody is contacted and
          nothing is charged.
        </p>
      </div>

      {(docCount ?? 0) === 0 && (
        <Alert tone="amber" title="No knowledge indexed yet">
          Your AI will say it needs to check almost everything until you add
          documents or crawl your website.{' '}
          <Link href="/knowledge" className="text-[var(--signal-amber)]">
            Add knowledge
          </Link>
        </Alert>
      )}

      {ready.length === 0 ? (
        <EmptyState
          title="No AI employee ready yet"
          description="Finish setup to create your first one, then come back and try it out."
          action={
            <Link href="/onboarding/6" className="no-underline">
              <Button variant="primary">Continue setup</Button>
            </Link>
          }
        />
      ) : (
        <SandboxChat
          employees={ready.map((e) => ({
            id: e.id,
            name: e.name,
            language: e.languages[0] ?? 'en',
          }))}
        />
      )}
    </div>
  );
}
