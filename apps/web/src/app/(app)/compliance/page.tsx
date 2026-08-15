import type { Metadata } from 'next';
import { Card, CardHeader, Badge, Alert, EmptyState } from '@arvo/ui';
import { CHANNEL_STATE_LABELS, type ChannelKind } from '@arvo/config';
import { requireSession, supabaseServer } from '@/lib/auth';
import { ChannelGoLive } from './channel-go-live';
import { DltForm } from './dlt-form';
import { TemplateForm } from './template-form';
import { DataRequestsPanel } from './data-requests-panel';

export const metadata: Metadata = { title: 'Compliance' };

/**
 * Compliance centre (screen 53).
 *
 * The screen customers are most anxious on, so its job is to reduce anxiety
 * rather than create it: pending states say how long they take, rejections
 * show the real reason and a fix, and every section makes clear that testing
 * continues meanwhile.
 *
 * Readiness comes from `app.channel_readiness` — the same function the
 * `set_channel_state` gate calls. The screen can therefore never show green
 * while the transition would refuse, which is the failure that would destroy
 * trust in exactly this page.
 */

const CHANNEL_LABELS: Record<ChannelKind, string> = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  voice: 'Voice calls',
  sms: 'SMS',
};

const APPROVAL_TIMES: Partial<Record<ChannelKind, string>> = {
  whatsapp: 'Meta usually replies within 1–3 business days.',
  voice: 'DLT registration usually completes within 1–2 business days.',
  email: 'DNS changes can take up to 24 hours to propagate.',
};

export default async function CompliancePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const [{ data: channels }, { data: templates }, { data: dlt }] = await Promise.all([
    supabase
      .from('channels')
      .select('*')
      .eq('tenant_id', session.tenantId)
      .order('kind'),
    supabase
      .from('message_templates')
      .select('id, name, status, reject_reason, category')
      .eq('tenant_id', session.tenantId),
    supabase
      .from('dlt_registrations')
      .select('status, reject_reason, submitted_at')
      .eq('tenant_id', session.tenantId)
      .maybeSingle(),
  ]);

  const channelList = channels ?? [];

  // Readiness is computed per channel by the database, not re-derived here —
  // two implementations of the same rule inevitably diverge.
  const readiness = await Promise.all(
    channelList.map(async (channel) => {
      const { data } = await supabase.rpc('channel_readiness', {
        p_channel_id: channel.id,
      });
      const row = Array.isArray(data) ? data[0] : null;
      return {
        channelId: channel.id,
        ready: row?.ready ?? false,
        detail: row?.detail ?? 'Checking…',
      };
    }),
  );

  const readinessById = new Map(readiness.map((r) => [r.channelId, r]));
  const liveCount = channelList.filter((c) => c.state === 'live').length;

  const hasVoiceOrSms = channelList.some((c) => c.kind === 'voice' || c.kind === 'sms');
  const hasWhatsApp = channelList.some((c) => c.kind === 'whatsapp');
  const canManage = session.role === 'owner' || session.role === 'admin';

  const { data: dataRequests } = await supabase
    .from('data_requests')
    .select('id, subject_type, kind, status, created_at, completed_at')
    .eq('tenant_id', session.tenantId)
    .order('created_at', { ascending: false })
    .limit(20);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Compliance
        </h1>
        <p className="m-0 mt-1 text-[15px] leading-[23px] text-[var(--text-secondary)]">
          Clear a channel&apos;s checklist to switch it from testing to live. You can keep
          testing everything meanwhile — nothing is blocked.
        </p>
      </div>

      {channelList.length === 0 ? (
        <EmptyState
          title="No channels set up yet"
          description="Add your email domain, WhatsApp number or calling number during setup."
        />
      ) : (
        <>
          {liveCount === 0 && (
            <Alert tone="amber" title="Everything is in testing mode">
              Your AI employees work normally, but nothing reaches real customers yet.
              That is deliberate — it lets you try the whole product while approvals
              come through.
            </Alert>
          )}

          {channelList.map((channel) => {
            const status = readinessById.get(channel.id);
            const channelTemplates =
              channel.kind === 'whatsapp' ? (templates ?? []) : [];

            return (
              <Card key={channel.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
                      {CHANNEL_LABELS[channel.kind]}
                    </h2>
                    {channel.identifier && (
                      <p className="m-0 mt-0.5 font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-tertiary)]">
                        {channel.identifier}
                      </p>
                    )}
                  </div>
                  <StateBadge state={channel.state} />
                </div>

                {channel.state === 'rejected' && channel.state_reason && (
                  <div className="mt-4">
                    <Alert tone="coral" title="Needs attention">
                      {channel.state_reason}
                    </Alert>
                  </div>
                )}

                {channel.state === 'pending_approval' && (
                  <p className="m-0 mt-3 text-[13px] text-[var(--text-secondary)]">
                    {APPROVAL_TIMES[channel.kind] ?? 'Waiting for approval.'}
                  </p>
                )}

                {/* Checklist */}
                <ul className="m-0 mt-4 list-none p-0">
                  <ChecklistRow
                    done={Boolean(channel.identifier)}
                    label={
                      channel.kind === 'email'
                        ? 'Sending domain added'
                        : 'Number connected'
                    }
                  />

                  {channel.kind === 'email' && (
                    <>
                      <ChecklistRow done={configFlag(channel.config, 'spf_verified')} label="SPF record" />
                      <ChecklistRow done={configFlag(channel.config, 'dkim_verified')} label="DKIM record" />
                      <ChecklistRow done={configFlag(channel.config, 'dmarc_verified')} label="DMARC record" />
                    </>
                  )}

                  {channel.kind === 'whatsapp' && (
                    <>
                      <ChecklistRow
                        done={configFlag(channel.config, 'business_verified')}
                        label="Meta business verification"
                      />
                      <ChecklistRow
                        done={channelTemplates.some((t) => t.status === 'approved')}
                        label="At least one approved template"
                      />
                    </>
                  )}

                  {(channel.kind === 'voice' || channel.kind === 'sms') && (
                    <>
                      <ChecklistRow
                        done={dlt?.status === 'approved'}
                        label="DLT registration"
                      />
                      {channel.kind === 'voice' && (
                        <ChecklistRow
                          done={Boolean(configValue(channel.config, 'calling_hours'))}
                          label="Calling hours set"
                        />
                      )}
                    </>
                  )}
                </ul>

                {/* Template detail — the most common rejection point */}
                {channel.kind === 'whatsapp' && channelTemplates.length > 0 && (
                  <div className="mt-4">
                    <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                      Templates
                    </p>
                    <ul className="m-0 list-none p-0">
                      {channelTemplates.map((template) => (
                        <li
                          key={template.id}
                          className="flex flex-wrap items-center gap-2 border-b py-2 last:border-0"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          <span className="font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-primary)]">
                            {template.name}
                          </span>
                          <Badge
                            tone={
                              template.status === 'approved'
                                ? 'teal'
                                : template.status === 'rejected'
                                  ? 'coral'
                                  : 'amber'
                            }
                          >
                            {template.status}
                          </Badge>
                          {template.reject_reason && (
                            <span className="w-full text-[12px] text-[var(--ember-coral)]">
                              {template.reject_reason}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <ChannelGoLive
                  channelId={channel.id}
                  channelLabel={CHANNEL_LABELS[channel.kind]}
                  state={channel.state}
                  ready={status?.ready ?? false}
                  detail={status?.detail ?? ''}
                  canManage={session.role === 'owner' || session.role === 'admin'}
                />
              </Card>
            );
          })}
        </>
      )}

      {hasVoiceOrSms && (
        <Card>
          <CardHeader title="DLT registration" />
          {dlt ? (
            <div className="mb-4 flex items-center gap-2">
              <Badge tone={dlt.status === 'approved' ? 'teal' : dlt.status === 'rejected' ? 'coral' : 'amber'}>
                {dlt.status}
              </Badge>
              {dlt.submitted_at && (
                <span className="text-[12px] text-[var(--text-tertiary)]">
                  Submitted{' '}
                  {new Date(dlt.submitted_at).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                  })}
                </span>
              )}
            </div>
          ) : (
            <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
              Register your Entity ID with your telecom operator before calling or
              texting real customers.
            </p>
          )}
          {dlt?.reject_reason && (
            <div className="mb-4">
              <Alert tone="coral" title="Rejected">
                {dlt.reject_reason}
              </Alert>
            </div>
          )}
          {canManage && dlt?.status !== 'approved' && <DltForm />}
        </Card>
      )}

      {hasWhatsApp && (
        <Card>
          <CardHeader title="Submit a WhatsApp template" />
          <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
            Meta rejects templates that are only a link or a phone number with no
            context — we check for the most common issues before you submit.
          </p>
          {canManage ? (
            <TemplateForm />
          ) : (
            <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
              An owner or admin on your team can submit templates.
            </p>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="Data requests" />
        <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
          Export or delete a lead&apos;s personal data on request, per DPDP/GDPR.
        </p>
        <DataRequestsPanel requests={dataRequests ?? []} canManage={canManage} />
      </Card>
    </div>
  );
}

function StateBadge({ state }: { state: string }) {
  const tone =
    state === 'live'
      ? 'teal'
      : state === 'rejected' || state === 'suspended'
        ? 'coral'
        : state === 'pending_approval'
          ? 'amber'
          : 'steel';

  return (
    <Badge tone={tone}>
      {CHANNEL_STATE_LABELS[state as keyof typeof CHANNEL_STATE_LABELS] ?? state}
    </Badge>
  );
}

/** Checkmark plus text — status is never conveyed by colour alone. */
function ChecklistRow({ done, label }: { done: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2.5 py-1.5 text-[14px]">
      <span
        aria-hidden="true"
        className="w-4 text-center"
        style={{ color: done ? 'var(--circuit-teal)' : 'var(--text-tertiary)' }}
      >
        {done ? '✓' : '○'}
      </span>
      <span style={{ color: done ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
        {label}
      </span>
      <span className="sr-only">{done ? '(done)' : '(not done)'}</span>
    </li>
  );
}

function configFlag(config: unknown, key: string): boolean {
  return configValue(config, key) === true;
}

function configValue(config: unknown, key: string): unknown {
  if (typeof config !== 'object' || config === null) return undefined;
  return (config as Record<string, unknown>)[key];
}
