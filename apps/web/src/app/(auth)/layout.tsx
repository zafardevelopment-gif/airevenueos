/**
 * Auth shell.
 *
 * Two panels on desktop: the form, and a quiet framing of what the product is.
 * The right panel deliberately shows a static Shift Board fragment — the first
 * thing a new user sees should be the motif the whole product is built on, not
 * generic marketing gradient.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      <main
        id="main-content"
        className="flex w-full flex-col justify-center px-6 py-12 lg:w-[52%] lg:px-16"
      >
        <div className="mx-auto w-full max-w-[400px]">
          <div className="mb-10 flex items-center gap-2.5">
            <div
              className="grid h-8 w-8 place-items-center rounded-md font-[family-name:var(--font-space-grotesk)] text-[15px] font-bold"
              style={{ background: 'var(--signal-amber)', color: 'var(--deep-slate)' }}
            >
              A
            </div>
            <span className="font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
              AI Revenue OS
            </span>
          </div>
          {children}
        </div>
      </main>

      <aside
        className="relative hidden lg:flex lg:w-[48%] lg:flex-col lg:justify-center lg:px-16"
        style={{ background: 'var(--surface-1)' }}
        aria-hidden="true"
      >
        <div
          className="absolute inset-y-0 left-0 w-px"
          style={{ background: 'var(--border-hairline)' }}
        />

        <p className="max-w-[420px] font-[family-name:var(--font-space-grotesk)] text-[26px] font-semibold leading-[34px] text-[var(--text-primary)]">
          Your sales team, working every hour you are not.
        </p>
        <p className="mt-3 max-w-[380px] text-[15px] leading-[23px] text-[var(--text-secondary)]">
          AI employees that call, message, and book meetings — grounded in your own
          products and pricing.
        </p>

        <div className="mt-10 flex flex-col gap-3">
          <PreviewCard name="Emma" status="ON CALL" detail="Rohan Sharma · 02:47" tone="teal" />
          <PreviewCard name="Sara" status="MESSAGING" detail="3 WhatsApp follow-ups" tone="amber" />
          <PreviewCard name="Vikram" status="IDLE" detail="Next shift 15:00" tone="steel" />
        </div>
      </aside>
    </div>
  );
}

function PreviewCard({
  name,
  status,
  detail,
  tone,
}: {
  name: string;
  status: string;
  detail: string;
  tone: 'teal' | 'amber' | 'steel';
}) {
  const color =
    tone === 'teal'
      ? 'var(--circuit-teal)'
      : tone === 'amber'
        ? 'var(--signal-amber)'
        : 'var(--steel)';

  return (
    <div
      className="flex max-w-[380px] items-center justify-between rounded-lg border px-4 py-3"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
    >
      <div>
        <p className="m-0 font-[family-name:var(--font-space-grotesk)] text-[15px] font-semibold text-[var(--text-primary)]">
          {name}
        </p>
        <p className="m-0 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
          {detail}
        </p>
      </div>
      <span className="flex items-center gap-2">
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: color }}
        />
        <span
          className="text-[11px] font-semibold uppercase tracking-[0.06em]"
          style={{ color }}
        >
          {status}
        </span>
      </span>
    </div>
  );
}
