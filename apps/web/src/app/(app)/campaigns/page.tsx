import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState, Button } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Campaigns' };

/**
 * Campaign list (screen 30).
 */
export default async function CampaignsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: campaigns } = await supabase
    .from('campaigns')
    .select('id, name, channel, status, is_sandbox, created_at')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  const list = campaigns ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Campaigns
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            Automatic outreach, on a schedule you control.
          </p>
        </div>
        <Link href="/campaigns/new" className="no-underline">
          <Button variant="primary">New campaign</Button>
        </Link>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title="No campaigns yet"
          description="A campaign sends your AI employee to reach a group of leads automatically, on the schedule you set."
          action={
            <Link href="/campaigns/new" className="no-underline">
              <Button variant="primary">Create your first campaign</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {list.map((campaign) => (
            <Link key={campaign.id} href={`/campaigns/${campaign.id}`} className="no-underline">
              <Card>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 truncate font-[family-name:var(--font-space-grotesk)] text-[16px] font-semibold text-[var(--text-primary)]">
                    {campaign.name}
                  </h2>
                  <StatusBadge status={campaign.status} />
                </div>
                <p className="m-0 mt-2 text-[13px] capitalize text-[var(--text-secondary)]">
                  {campaign.channel}
                </p>
                {campaign.is_sandbox && (
                  <div className="mt-2">
                    <Badge tone="steel">Testing mode</Badge>
                  </div>
                )}
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === 'running' ? 'teal' : status === 'stopped' ? 'coral' : status === 'paused' ? 'amber' : 'steel';
  return <Badge tone={tone}>{status}</Badge>;
}
