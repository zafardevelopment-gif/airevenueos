import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, Button, Badge } from '@arvo/ui';
import { requireSession } from '@/lib/auth';

export const metadata: Metadata = { title: 'Setup' };

/**
 * Onboarding wizard shell.
 *
 * The nine steps are built in Phase 2, but the route and its progress model
 * exist now so the dashboard can link here and `tenants.onboarding_step` has
 * somewhere to point. Showing the real roadmap beats a 404 or a fake form.
 *
 * Step 4 (email domain) comes from the setup guide rather than the original
 * brief — it is the only channel that can go live the same day, so it belongs
 * in onboarding rather than settings.
 */
const STEPS = [
  { n: 1, title: 'Company basics', detail: 'Name, industry, country, currency' },
  { n: 2, title: 'Languages & hours', detail: 'When and how your AI works' },
  { n: 3, title: 'Products & knowledge', detail: 'Crawl your site or upload files' },
  { n: 4, title: 'Email sending domain', detail: 'SPF, DKIM and DMARC records' },
  { n: 5, title: 'WhatsApp & calling numbers', detail: 'Connect your channels' },
  { n: 6, title: 'Your first AI employee', detail: 'Name, voice and personality' },
  { n: 7, title: 'Review what we wrote', detail: 'Edit scripts and FAQs before approving' },
  { n: 8, title: 'Test in sandbox', detail: 'A simulated call and chat — no real cost' },
  { n: 9, title: 'Compliance checklist', detail: 'Clear each channel to go live' },
] as const;

export default async function OnboardingPage({
  params,
}: {
  params: Promise<{ step: string }>;
}) {
  await requireSession();
  const { step } = await params;

  const current = Number(step);
  if (!Number.isInteger(current) || current < 1 || current > STEPS.length) {
    notFound();
  }

  const active = STEPS[current - 1]!;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <p className="m-0 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--signal-amber)]">
          Step {current} of {STEPS.length}
        </p>
        <h1 className="m-0 mt-1 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          {active.title}
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          {active.detail}
        </p>
      </div>

      {/* Progress — bar plus text, since a bar alone is not accessible */}
      <div
        role="progressbar"
        aria-valuenow={current}
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-label={`Setup progress: step ${current} of ${STEPS.length}`}
        className="flex gap-1"
      >
        {STEPS.map((s) => (
          <span
            key={s.n}
            className="h-1 flex-1 rounded-full"
            style={{
              background:
                s.n <= current ? 'var(--signal-amber)' : 'var(--steel-tint-border)',
            }}
          />
        ))}
      </div>

      <Card>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
              Coming in the next phase
            </h2>
            <p className="m-0 mt-2 max-w-prose text-[14px] leading-[21px] text-[var(--text-secondary)]">
              This step is being built. Nothing you do here can send a real
              message or place a real call — every channel starts in testing
              mode and stays there until you clear its compliance checklist.
            </p>
          </div>
          <Badge tone="amber">Phase 2</Badge>
        </div>
      </Card>

      <Card>
        <h2 className="m-0 mb-4 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
          What setup covers
        </h2>
        <ol className="m-0 list-none p-0">
          {STEPS.map((s) => (
            <li
              key={s.n}
              className="flex items-start gap-3 border-b py-2.5 last:border-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <span
                aria-hidden="true"
                className="mt-0.5 font-[family-name:var(--font-plex-mono)] text-[12px]"
                style={{
                  color:
                    s.n === current ? 'var(--signal-amber)' : 'var(--text-tertiary)',
                }}
              >
                {String(s.n).padStart(2, '0')}
              </span>
              <div>
                <p
                  className="m-0 text-[14px]"
                  style={{
                    color:
                      s.n === current
                        ? 'var(--text-primary)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {s.title}
                </p>
                <p className="m-0 text-[12px] text-[var(--text-tertiary)]">
                  {s.detail}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="flex gap-3">
        {current > 1 && (
          <Link href={`/onboarding/${current - 1}`} className="no-underline">
            <Button variant="secondary">Back</Button>
          </Link>
        )}
        {current < STEPS.length && (
          <Link href={`/onboarding/${current + 1}`} className="no-underline">
            <Button variant="primary">Next step</Button>
          </Link>
        )}
        <Link href="/dashboard" className="ml-auto no-underline">
          <Button variant="ghost">Back to overview</Button>
        </Link>
      </div>
    </div>
  );
}
