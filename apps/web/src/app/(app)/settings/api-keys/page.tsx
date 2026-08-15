import type { Metadata } from 'next';
import { Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { ApiKeysList } from './api-keys-list';
import { WebhookEndpointsList } from './webhook-endpoints-list';

export const metadata: Metadata = { title: 'API keys & webhooks' };

const WEBHOOK_EVENTS = ['lead.created', 'deal.won', 'deal.lost', 'meeting.booked'] as const;

/**
 * API keys & webhooks (screen 58).
 *
 * Outbound webhook DELIVERY (retrying a POST to the tenant's URL when an
 * event fires) is not built — this screen registers endpoints and shows
 * their health counters (`failure_count`, `last_success_at`), but nothing in
 * apps/worker sends to them yet. See docs/PHASE-9-SUMMARY.md.
 */
export default async function ApiKeysPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const [{ data: apiKeys }, { data: webhooks }] = await Promise.all([
    supabase
      .from('api_keys')
      .select('id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at')
      .eq('tenant_id', session.tenantId)
      .order('created_at', { ascending: false }),
    supabase
      .from('webhook_endpoints')
      .select('id, url, events, is_active, failure_count, last_success_at, last_failure_at')
      .eq('tenant_id', session.tenantId)
      .order('created_at', { ascending: false }),
  ]);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          API keys & webhooks
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Programmatic access to your account, and endpoints that receive your events.
        </p>
      </div>

      <Card>
        <CardHeader title="API keys" />
        <ApiKeysList keys={apiKeys ?? []} />
      </Card>

      <Card>
        <CardHeader title="Webhook endpoints" />
        <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
          Delivery is not live yet — endpoints register here, but events are not yet sent to them.
        </p>
        <WebhookEndpointsList endpoints={webhooks ?? []} availableEvents={[...WEBHOOK_EVENTS]} />
      </Card>
    </div>
  );
}
