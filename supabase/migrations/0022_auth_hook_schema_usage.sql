-- app.custom_access_token_hook (0005_auth_hooks_rpc.sql) grants EXECUTE on
-- the function to supabase_auth_admin, but never USAGE on the `app` schema
-- itself — without it, GoTrue cannot reach the function at all and every
-- sign-in fails with "Error running hook URI: ...custom_access_token_hook"
-- (HTTP 500), surfaced to users as the generic "email and password do not
-- match" message.

grant usage on schema app to supabase_auth_admin;
