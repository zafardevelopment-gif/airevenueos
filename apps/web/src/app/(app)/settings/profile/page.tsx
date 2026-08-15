import type { Metadata } from 'next';
import { Card, CardHeader, Field, Button, Badge } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { updateOwnProfile } from '../actions';

export const metadata: Metadata = { title: 'Your profile' };

/**
 * Personal profile.
 *
 * Role is displayed but not editable here — RLS lets a user update their own
 * row, and the `protect_role_escalation` trigger is what stops that becoming
 * self-promotion to owner. Rendering it read-only just avoids offering an
 * action that would be rejected.
 */
export default async function ProfilePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('email, full_name, role')
    .eq('id', session.userId)
    .maybeSingle();

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Your profile
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          How you appear to the rest of your team.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Details"
          action={<Badge tone="steel">{profile?.role ?? session.role}</Badge>}
        />
        <form action={updateOwnProfile} className="flex flex-col gap-4">
          <Field
            label="Full name"
            name="fullName"
            defaultValue={profile?.full_name ?? ''}
            required
          />
          <Field
            label="Email"
            name="email"
            type="email"
            defaultValue={profile?.email ?? ''}
            disabled
            hint="Contact support to change your sign-in email."
          />
          <div>
            <Button type="submit" variant="primary">
              Save
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
