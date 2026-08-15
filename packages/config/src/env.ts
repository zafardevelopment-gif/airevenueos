import { z } from 'zod';

/**
 * Environment configuration, validated once at module load.
 *
 * Why this exists rather than reading `process.env` inline: an undefined env
 * var read inline fails at the moment of use, which in a server component
 * means a runtime 500 in production on a code path nobody exercised in dev.
 * Validating here fails at boot instead, with a message naming the variable.
 *
 * Client/server split matters: only NEXT_PUBLIC_* values may be read in code
 * that ships to the browser. `serverEnv` throws if touched client-side, which
 * turns "we leaked the service role key into a bundle" from a security
 * incident into a build error.
 */

const clientSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
});

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  /** Platform-wide default provider keys. Tenant overrides live in `provider_configs`. */
  OPENAI_API_KEY: z.string().optional(),
  /** Routes LLM calls through OpenRouter's gateway instead of OpenAI directly. */
  OPENROUTER_API_KEY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),

  /**
   * Razorpay — live subscription billing.
   *
   * All three are optional so that development, tests and CI run without a
   * payment account. The billing server actions check for them explicitly and
   * return a clear "checkout is not configured" error rather than throwing at
   * boot, because a missing payment key should degrade one screen, not prevent
   * the application from starting.
   *
   * RAZORPAY_WEBHOOK_SECRET is configured separately from the API key in the
   * Razorpay dashboard and is NOT interchangeable with RAZORPAY_KEY_SECRET —
   * signature verification uses the former, API calls the latter.
   */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  /**
   * Google Calendar OAuth (gap B1).
   *
   * Optional for the same reason as the Razorpay keys: a deployment without a
   * Google Cloud project should lose calendar sync, not fail to boot. The
   * redirect URI registered in Google Cloud must be exactly
   * `<NEXT_PUBLIC_APP_URL>/api/integrations/google-calendar/callback` — Google
   * compares it as an exact string, including scheme, port and trailing path.
   */
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),

  /** Comma-separated emails granted `is_platform_admin` on first signup. */
  PLATFORM_ADMIN_EMAILS: z
    .string()
    .default('')
    .transform((s) =>
      s
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
});

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
}

function parseClientEnv(): z.infer<typeof clientSchema> {
  const parsed = clientSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });

  if (!parsed.success) {
    throw new Error(
      `Invalid client environment configuration:\n${formatIssues(parsed.error)}\n\n` +
        `Copy .env.example to .env.local and fill in the values.`,
    );
  }
  return parsed.data;
}

function parseServerEnv(): z.infer<typeof serverSchema> {
  if (typeof window !== 'undefined') {
    throw new Error(
      'serverEnv was read in browser code. This would leak server secrets into ' +
        'the client bundle. Move this code to a server component, server action, ' +
        'or route handler.',
    );
  }

  const parsed = serverSchema.safeParse(process.env);

  if (!parsed.success) {
    throw new Error(
      `Invalid server environment configuration:\n${formatIssues(parsed.error)}`,
    );
  }
  return parsed.data;
}

/**
 * Both accessors are lazy.
 *
 * Parsing at module load would mean that importing *any* constant from
 * `@arvo/config` — a design token, an industry list — triggers full env
 * validation. That breaks unit tests, build-time static analysis, and anything
 * else that legitimately has no Supabase credentials. Validation should happen
 * when configuration is actually used, not when a module is loaded.
 *
 * The Proxy preserves the `clientEnv.FOO` property syntax used throughout the
 * codebase while deferring the parse to first property access.
 */
let cachedClientEnv: z.infer<typeof clientSchema> | undefined;

export const clientEnv: z.infer<typeof clientSchema> = new Proxy(
  {} as z.infer<typeof clientSchema>,
  {
    get(_target, property: string) {
      cachedClientEnv ??= parseClientEnv();
      return cachedClientEnv[property as keyof typeof cachedClientEnv];
    },
  },
);

let cachedServerEnv: z.infer<typeof serverSchema> | undefined;
export function serverEnv(): z.infer<typeof serverSchema> {
  cachedServerEnv ??= parseServerEnv();
  return cachedServerEnv;
}

export const isProduction = (): boolean => serverEnv().NODE_ENV === 'production';
export const isTest = (): boolean => serverEnv().NODE_ENV === 'test';
