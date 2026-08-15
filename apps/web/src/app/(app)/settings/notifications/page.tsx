import type { Metadata } from 'next';
import { Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { PreferenceRow } from './preference-row';

export const metadata: Metadata = { title: 'Notification preferences' };

const KIND_LABELS: Record<string, string> = {
  escalation: 'A conversation needs a human',
  campaign_completed: 'A campaign finishes running',
  template_rejected: 'A WhatsApp template is rejected',
  usage_cap_alert: 'You are close to a usage cap',
};

/**
 * Notification preferences (screen 57).
 *
 * Absence of a `notification_preferences` row means the default (in-app on,
 * email off) — see migration 0018 — so this page shows every known kind with
 * its saved preference or the default, rather than only showing kinds a user
 * has already touched.
 */
export default async function NotificationPreferencesPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: preferences } = await supabase
    .from('notification_preferences')
    .select('kind, in_app, email')
    .eq('user_id', session.userId);

  const prefByKind = new Map((preferences ?? []).map((p) => [p.kind, p]));

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Notification preferences
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Choose how you want to hear about each kind of event.</p>
      </div>

      <Card>
        <CardHeader title="Notifications" />
        <div className="flex flex-col gap-1">
          {Object.entries(KIND_LABELS).map(([kind, label]) => {
            const pref = prefByKind.get(kind);
            return (
              <PreferenceRow
                key={kind}
                kind={kind}
                label={label}
                inApp={pref?.in_app ?? true}
                email={pref?.email ?? false}
              />
            );
          })}
        </div>
      </Card>
    </div>
  );
}
