// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Architecture-enforcing lint rules.
 *
 * Two rules here are load-bearing, not stylistic:
 *
 *  1. `packages/core` may not import framework or vendor SDKs. This is what
 *     keeps domain logic testable without network access and providers
 *     swappable without rewrites (architecture doc 04 §2).
 *
 *  2. Raw service-role Supabase clients are banned outside packages/db/internal.
 *     Service role bypasses RLS, so an unscoped client is the single most
 *     dangerous object in this codebase (risk R2). All backend data access
 *     must go through TenantScopedClient.
 */
export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },

  // Rule 1: core stays pure.
  {
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'next', 'next/*', 'react', 'react-dom',
                '@supabase/*',
                'openai', '@anthropic-ai/*', '@deepgram/*',
                'twilio', 'razorpay', 'stripe',
              ],
              message:
                'packages/core must stay framework- and vendor-free. Depend on an interface from @arvo/providers or a repository interface declared in core instead.',
            },
          ],
        },
      ],
    },
  },

  // Rule 2: no unscoped service-role clients, no raw process.env.
  //
  // packages/config/src/env.ts is exempt: it is the module that *does* the
  // reading and validating, so banning process.env there would be circular.
  {
    files: ['packages/**/*.ts', 'apps/**/*.ts', 'apps/**/*.tsx'],
    ignores: [
      'packages/db/src/internal/**',
      // The one other sanctioned service-role surface: inbound webhook
      // handlers, which have no tenant JWT to construct a TenantScopedClient
      // from. See the file header for why this is safe.
      'packages/db/src/webhook-client.ts',
      // Notifications are frequently created on behalf of a DIFFERENT user
      // than the one whose action triggered them (an escalation notifies the
      // agent, not the customer) — TenantScopedClient scopes by tenant, not
      // by "on behalf of another user", so this is the third and last
      // sanctioned service-role surface alongside internal/ and webhook-client.
      'packages/db/src/notify.ts',
      // Fourth sanctioned surface: admin-driven tenant provisioning (screen
      // 62) needs the Auth Admin API to invite a user who doesn't exist yet
      // — there is no session/JWT to scope a TenantScopedClient by, the same
      // reason webhook-client.ts is exempt.
      'packages/db/src/admin-provisioning-client.ts',
      'packages/config/src/env.ts',
      'packages/testing/**',
      // The worker is a plain Node process, not Next.js — @arvo/config's env
      // module targets the client/server split Next.js has and does not
      // apply here. Its own service-client + entrypoint read process.env
      // directly, same exemption granted to packages/db/src/internal.
      'apps/worker/src/internal/**',
      'apps/worker/src/index.ts',
      // Same reasoning as the worker exemption above: the media plane is a
      // plain long-running Node process, not Next.js.
      'apps/media/src/internal/**',
      'apps/media/src/index.ts',
      // Webhook route handlers legitimately need WHATSAPP_VERIFY_TOKEN /
      // WHATSAPP_ACCESS_TOKEN / RESEND_WEBHOOK_SECRET, none of which are
      // client-facing config @arvo/config's schema covers — these are
      // provider-side secrets read at the point they're used.
      'apps/web/src/app/api/webhooks/**',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message:
            'Read configuration from @arvo/config (Zod-validated) rather than process.env directly.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name='createClient'] > :matches(Identifier[name=/SERVICE_ROLE/i], MemberExpression[property.name=/SERVICE_ROLE/i])",
          message:
            'Do not construct a service-role client here. Service role bypasses RLS — use TenantScopedClient.for(tenantId) from @arvo/db.',
        },
      ],
    },
  },

  /*
   * Test files relax the type-safety rules.
   *
   * The isolation suite deliberately pokes at the database with loosely-typed
   * clients — that is the point, since it must be able to attempt the invalid
   * operations it asserts are rejected. Enforcing strict typing there would
   * mean the tests could only try things the type system already permits.
   */
  {
    files: ['**/*.test.ts', '**/*.spec.ts', 'packages/testing/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
    },
  },

  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/node_modules/**',
      '**/generated/**',
      // Build tooling configs live outside the TS project graph.
      '**/*.config.mjs',
      '**/*.config.ts',
      '**/*.config.js',
      // Generated by Next on every build.
      '**/next-env.d.ts',
    ],
  },
);
