import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button, Card, Badge } from '@arvo/ui';
import { optionalSession } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'AI Revenue OS — AI sales employees for every business',
  description:
    'AI employees that call, message, and book meetings for you — grounded in your own products and pricing. Test everything in sandbox before anything goes live.',
};

/**
 * Marketing landing page (screen 1) — also the root route (`/`).
 *
 * A signed-in visitor is redirected straight to the app; a logged-out
 * visitor sees this instead of the old unconditional redirect-to-/login —
 * Phase 10 opens self-serve signup, so there needs to be somewhere for an
 * anonymous visitor to land and understand the product before creating an
 * account.
 */
export default async function LandingPage() {
  const session = await optionalSession();
  if (session) redirect('/dashboard');

  return <LandingPageContent />;
}

function LandingPageContent() {
  return (
    <div className="flex flex-col">
      <section className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-6 py-24 text-center">
        <Badge tone="amber">Now open to every industry</Badge>
        <h1 className="m-0 max-w-3xl font-[family-name:var(--font-space-grotesk)] text-[40px] font-semibold leading-[46px] text-[var(--text-primary)] sm:text-[52px] sm:leading-[58px]">
          Your sales team, working every hour you are not.
        </h1>
        <p className="m-0 max-w-2xl text-[17px] leading-[26px] text-[var(--text-secondary)]">
          AI employees that call, message, and book meetings — grounded in your own products and pricing, never
          improvising past what you've told them. Test everything in sandbox before anything real goes out.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/signup" className="no-underline">
            <Button variant="primary" size="lg">
              Start free trial
            </Button>
          </Link>
          <Link href="/pricing" className="no-underline">
            <Button variant="secondary" size="lg">
              See pricing
            </Button>
          </Link>
        </div>
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">No credit card required. Your first AI employee can be working in about 30 minutes.</p>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          <FeatureCard
            title="Calls, WhatsApp, and email — one AI employee"
            body="Every channel runs the same conversation engine, so what your AI knows and how it behaves never drifts between a call and a chat."
          />
          <FeatureCard
            title="Grounded in what you actually sell"
            body="Your products, pricing, and FAQs — the AI answers from what you've given it, and says so honestly when it doesn't know."
          />
          <FeatureCard
            title="Sandbox first, always"
            body="Every new employee, script, and channel starts in a safe testing mode. Nothing reaches a real customer until you say so."
          />
        </div>
      </section>

      <section className="border-t py-20" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-6 text-center">
          <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[28px] font-semibold text-[var(--text-primary)]">
            Built for real estate, education, and beyond
          </h2>
          <p className="m-0 text-[15px] leading-[23px] text-[var(--text-secondary)]">
            Started with real estate and coaching businesses — now open to any industry. Pick yours at signup and
            your AI employee's starting script reflects it from day one.
          </p>
          <Link href="/signup" className="no-underline">
            <Button variant="primary" size="lg">
              Create your workspace
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}

function FeatureCard({ title, body }: { title: string; body: string }) {
  return (
    <Card>
      <p className="m-0 font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
        {title}
      </p>
      <p className="m-0 mt-2 text-[14px] leading-[21px] text-[var(--text-secondary)]">{body}</p>
    </Card>
  );
}
