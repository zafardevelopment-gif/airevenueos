import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardHeader, Badge, Field, Button, Alert } from '@arvo/ui';
import { roleCan } from '@arvo/config';
import { requireSession, supabaseServer } from '@/lib/auth';
import { updateCompanyProfile } from './actions';

export const metadata: Metadata = { title: 'Settings' };

/**
 * Company profile + team (screens 54–55).
 *
 * Channels settings (screen 56) needs the `channels` table, which arrives with
 * the Phase 2 compliance migration — the section below states that plainly
 * rather than showing a form that cannot save.
 */
export default async function SettingsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const [{ data: tenant }, { data: members }] = await Promise.all([
    supabase
      .from('tenants')
      .select('name, industry, country, currency, timezone, website_url')
      .eq('id', session.tenantId)
      .maybeSingle(),
    supabase
      .from('user_profiles')
      .select('id, email, full_name, role, last_seen_at')
      .eq('tenant_id', session.tenantId)
      .order('created_at'),
  ]);

  const canManageTenant = roleCan(session.role, 'tenant.update');
  const canManageTeam = roleCan(session.role, 'team.manage');

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Your company details, team, and channels.
        </p>
      </div>

      <Card>
        <CardHeader title="Company profile" />
        {!canManageTenant && (
          <div className="mb-4">
            <Alert tone="steel" title="View only">
              Ask an owner or admin on your team to change these.
            </Alert>
          </div>
        )}
        <form action={updateCompanyProfile} className="flex flex-col gap-4">
          <Field
            label="Company name"
            name="name"
            defaultValue={tenant?.name ?? ''}
            required
            disabled={!canManageTenant}
          />
          <Field
            label="Website"
            name="websiteUrl"
            type="url"
            defaultValue={tenant?.website_url ?? ''}
            placeholder="https://yourcompany.com"
            hint="We use this to learn about your products."
            disabled={!canManageTenant}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field
              label="Country"
              name="country"
              defaultValue={tenant?.country ?? 'IN'}
              maxLength={2}
              disabled={!canManageTenant}
            />
            <Field
              label="Currency"
              name="currency"
              defaultValue={tenant?.currency ?? 'INR'}
              maxLength={3}
              disabled={!canManageTenant}
            />
            <Field
              label="Timezone"
              name="timezone"
              defaultValue={tenant?.timezone ?? 'Asia/Kolkata'}
              disabled={!canManageTenant}
            />
          </div>
          {canManageTenant && (
            <div>
              <Button type="submit" variant="primary">
                Save changes
              </Button>
            </div>
          )}
        </form>
      </Card>

      <Card>
        <CardHeader
          title={`Team (${members?.length ?? 0})`}
          action={
            canManageTeam ? (
              <Button variant="secondary" size="sm" disabled>
                Invite — soon
              </Button>
            ) : undefined
          }
        />
        <ul className="m-0 list-none p-0">
          {(members ?? []).map((member) => (
            <li
              key={member.id}
              className="flex items-center justify-between gap-4 border-b py-3 last:border-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="min-w-0">
                <p className="m-0 truncate text-[14px] text-[var(--text-primary)]">
                  {member.full_name ?? member.email}
                  {member.id === session.userId && (
                    <span className="ml-2 text-[12px] text-[var(--text-tertiary)]">
                      you
                    </span>
                  )}
                </p>
                <p className="m-0 truncate font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                  {member.email}
                </p>
              </div>
              <Badge tone={member.role === 'owner' ? 'amber' : 'steel'}>
                {member.role}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title="Channels" />
        <Alert tone="steel" title="Set up in the next phase">
          WhatsApp, calling numbers and your email sending domain are configured
          during onboarding. Each one stays in testing mode until its compliance
          checklist is clear, so you can try everything before anything real goes
          out.
        </Alert>
      </Card>

      <Card>
        <CardHeader title="Calendar" />
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          Sync AI-booked meetings to Google or Outlook.{' '}
          <Link href="/settings/calendar" className="text-[var(--signal-amber)]">
            Manage calendar integration →
          </Link>
        </p>
      </Card>

      <Card>
        <CardHeader title="Billing" />
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          Plan, invoices, usage caps, and white-label branding.{' '}
          <Link href="/billing" className="text-[var(--signal-amber)]">
            Go to billing →
          </Link>
        </p>
      </Card>

      <Card>
        <CardHeader title="Notifications" />
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          Choose how you hear about escalations, campaigns, and usage alerts.{' '}
          <Link href="/settings/notifications" className="text-[var(--signal-amber)]">
            Manage preferences →
          </Link>
        </p>
      </Card>

      <Card>
        <CardHeader title="Developers" />
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          API keys and outbound webhook endpoints.{' '}
          <Link href="/settings/api-keys" className="text-[var(--signal-amber)]">
            Manage API keys & webhooks →
          </Link>
        </p>
      </Card>
    </div>
  );
}
