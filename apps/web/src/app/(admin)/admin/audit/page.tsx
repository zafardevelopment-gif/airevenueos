import type { Metadata } from 'next';
import { EmptyState, Badge } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Audit log' };

/**
 * Platform-wide audit log.
 *
 * Rendered in mono throughout — this is a system record, not prose, and the
 * design system reserves IBM Plex Mono for the machine's voice.
 *
 * Impersonation and suspension rows are tinted because those are the entries
 * anyone auditing this system will look for first.
 */
export default async function AuditPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: entries } = await supabase
    .from('audit_logs')
    .select('id, tenant_id, action, resource_type, reason, created_at, actor_user_id')
    .order('created_at', { ascending: false })
    .limit(200);

  const rows = entries ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Audit log
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Every impersonation, suspension and data export across the platform.
          These records cannot be edited or deleted.
        </p>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No recorded actions yet"
          description="Administrative actions appear here as they happen."
        />
      ) : (
        <div
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <table className="w-full border-collapse font-[family-name:var(--font-plex-mono)] text-[12px]">
            <caption className="sr-only">Platform audit log, newest first</caption>
            <thead>
              <tr style={{ background: 'var(--surface-2)' }}>
                <Th>When</Th>
                <Th>Action</Th>
                <Th>Resource</Th>
                <Th>Reason</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => {
                const sensitive =
                  entry.action.startsWith('impersonation') ||
                  entry.action.includes('suspend') ||
                  entry.action.startsWith('data.');

                return (
                  <tr
                    key={entry.id}
                    className="border-t"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      background: sensitive ? 'var(--coral-tint)' : undefined,
                    }}
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 text-[var(--text-tertiary)]">
                      {new Date(entry.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={sensitive ? 'coral' : 'steel'}>{entry.action}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                      {entry.resource_type ?? '—'}
                    </td>
                    <td className="max-w-md px-4 py-2.5 text-[var(--text-secondary)]">
                      {entry.reason ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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
