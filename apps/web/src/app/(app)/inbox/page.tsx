import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Inbox' };

/**
 * Unified inbox (screen 41).
 *
 * One thread per lead, regardless of which channel their most recent message
 * came through — the brief's cross-channel promise means an agent should
 * never need to check three separate systems to find a conversation. Each row
 * shows the latest message across all channels for that lead, so the busiest
 * conversations surface first without the agent picking a channel tab first.
 */
export default async function InboxPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: recentMessages } = await supabase
    .from('messages')
    .select('id, lead_id, channel, direction, body, status, created_at')
    .eq('tenant_id', session.tenantId)
    .order('created_at', { ascending: false })
    .limit(300);

  // Reduce to one row per lead: the most recent message, regardless of channel.
  const threadsByLead = new Map<
    string,
    { leadId: string; channel: string; body: string | null; direction: string; createdAt: string; unread: boolean }
  >();

  for (const message of recentMessages ?? []) {
    if (!message.lead_id) continue;
    if (!threadsByLead.has(message.lead_id)) {
      threadsByLead.set(message.lead_id, {
        leadId: message.lead_id,
        channel: message.channel,
        body: message.body,
        direction: message.direction,
        createdAt: message.created_at,
        unread: message.direction === 'inbound' && message.status !== 'read',
      });
    }
  }

  const threads = [...threadsByLead.values()];

  const leadIds = threads.map((t) => t.leadId);
  const { data: leads } =
    leadIds.length > 0
      ? await supabase
          .from('leads')
          .select('id, full_name, phone_e164, email')
          .in('id', leadIds)
      : { data: [] };

  const leadsById = new Map((leads ?? []).map((l) => [l.id, l]));

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Inbox
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Every conversation, across every channel, in one place.
        </p>
      </div>

      {threads.length === 0 ? (
        <EmptyState
          title="No conversations yet"
          description="Once your AI employees start talking with leads, every thread shows up here."
        />
      ) : (
        <Card padded={false}>
          <ul className="m-0 list-none p-0">
            {threads.map((thread) => {
              const lead = leadsById.get(thread.leadId);
              return (
                <li
                  key={thread.leadId}
                  className="border-b last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <Link
                    href={`/leads/${thread.leadId}`}
                    className="flex items-start gap-3 p-4 no-underline hover:bg-[var(--surface-2)]"
                  >
                    <span aria-hidden="true" className="mt-0.5 text-[16px]">
                      {channelIcon(thread.channel)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="m-0 truncate text-[14px] font-medium text-[var(--text-primary)]">
                          {lead?.full_name ?? lead?.phone_e164 ?? lead?.email ?? 'Unknown lead'}
                        </p>
                        {thread.unread && <Badge tone="amber">New</Badge>}
                      </div>
                      <p className="m-0 mt-0.5 truncate text-[13px] text-[var(--text-secondary)]">
                        {thread.direction === 'outbound' ? 'You: ' : ''}
                        {thread.body ?? '(no content)'}
                      </p>
                    </div>
                    <span className="shrink-0 font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
                      {new Date(thread.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function channelIcon(channel: string): string {
  const icons: Record<string, string> = { voice: '📞', whatsapp: '💬', email: '✉', sms: '💬' };
  return icons[channel] ?? '•';
}
