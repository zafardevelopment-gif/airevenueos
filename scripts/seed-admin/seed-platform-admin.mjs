// Bootstraps the first platform-admin user against a Supabase project.
//
// provision_tenant (supabase/migrations/0005_auth_hooks_rpc.sql) checks
// app.platform_admin_emails for the signing-up user's email and sets
// is_platform_admin accordingly — but nothing populates that table, so
// today there is no way to create the first super-admin. This script:
//   1. Inserts the email into app.platform_admin_emails via service role.
//   2. Creates (or reuses) the auth user via the Admin API.
// The user's own signup completes tenant/profile creation as normal; the
// RPC will find their email already listed and mark them a platform admin.
//
// Usage:
//   SUPABASE_URL=https://xxxx.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... \
//   ADMIN_EMAIL=you@company.com \
//   ADMIN_PASSWORD='at least 10 characters' \
//   node scripts/seed-admin/seed-platform-admin.mjs

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

for (const [name, value] of Object.entries({
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
})) {
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
}

if (ADMIN_PASSWORD.length < 10) {
  console.error('ADMIN_PASSWORD must be at least 10 characters (matches app password policy).');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  const { error: allowlistError } = await supabase.rpc('seed_platform_admin_email', {
    p_email: ADMIN_EMAIL,
  });

  if (allowlistError) {
    console.error('Failed to add email to app.platform_admin_emails:', allowlistError.message);
    process.exit(1);
  }
  console.log(`Added ${ADMIN_EMAIL} to app.platform_admin_emails.`);

  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    email_confirm: true,
  });

  if (createError) {
    if (createError.message.toLowerCase().includes('already')) {
      console.log(`Auth user for ${ADMIN_EMAIL} already exists — skipping creation.`);
      console.log(
        'If they have no tenant yet, sign in and complete the workspace form at /signup/workspace; ' +
          'provision_tenant will now mark them as platform admin.',
      );
      return;
    }
    console.error('Failed to create auth user:', createError.message);
    process.exit(1);
  }

  console.log(`Created auth user ${created.user.id} for ${ADMIN_EMAIL}.`);
  console.log(
    'Next: sign in with this email/password and complete the workspace form ' +
      '(name, company, industry) at /signup/workspace — provision_tenant will ' +
      'create their tenant and mark them as platform admin.',
  );
}

main();
