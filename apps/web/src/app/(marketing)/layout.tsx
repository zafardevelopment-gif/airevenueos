import Link from 'next/link';
import { LEGAL_ENTITY } from '@arvo/config';

/**
 * Public marketing shell (screens 1-2) — logged-out visitors only.
 *
 * Deliberately does not reuse the authenticated app's NavRail/AdminNav —
 * those assume a signed-in session (tenant name, role-based items). A
 * simple header + footer is the entire chrome a marketing page needs.
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header
        className="sticky top-0 z-10 border-b backdrop-blur"
        style={{ borderColor: 'var(--border-hairline)', background: 'color-mix(in srgb, var(--deep-slate) 85%, transparent)' }}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5 no-underline">
            <div
              className="grid h-8 w-8 place-items-center rounded-md font-[family-name:var(--font-space-grotesk)] text-[15px] font-bold"
              style={{ background: 'var(--signal-amber)', color: 'var(--deep-slate)' }}
            >
              A
            </div>
            <span className="font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
              AI Revenue OS
            </span>
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-6 sm:flex">
            <Link href="/pricing" className="text-[14px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]">
              Pricing
            </Link>
            <Link href="/login" className="text-[14px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]">
              Sign in
            </Link>
            <Link
              href="/signup"
              className="rounded-md px-4 py-2 text-[14px] font-medium no-underline"
              style={{ background: 'var(--signal-amber)', color: 'var(--deep-slate)' }}
            >
              Start free trial
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        {children}
      </main>

      {/*
        The legal links here are not decoration. Razorpay merchant onboarding,
        Meta WhatsApp Business verification and both app stores all check for
        reachable terms, privacy, refund and contact URLs — and reviewers look
        for them in the footer. Do not remove them.
      */}
      <footer className="border-t py-8" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-6 text-[13px] text-[var(--text-tertiary)] sm:flex-row sm:justify-between">
          <p className="m-0">© {new Date().getFullYear()} {LEGAL_ENTITY.name}.</p>
          <nav aria-label="Footer" className="flex flex-wrap justify-center gap-4">
            <Link href="/pricing" className="text-[var(--text-tertiary)] no-underline hover:text-[var(--text-secondary)]">
              Pricing
            </Link>
            <Link href="/terms" className="text-[var(--text-tertiary)] no-underline hover:text-[var(--text-secondary)]">
              Terms
            </Link>
            <Link href="/privacy" className="text-[var(--text-tertiary)] no-underline hover:text-[var(--text-secondary)]">
              Privacy
            </Link>
            <Link href="/refunds" className="text-[var(--text-tertiary)] no-underline hover:text-[var(--text-secondary)]">
              Refunds
            </Link>
            <Link href="/contact" className="text-[var(--text-tertiary)] no-underline hover:text-[var(--text-secondary)]">
              Contact
            </Link>
            <Link href="/login" className="text-[var(--text-tertiary)] no-underline hover:text-[var(--text-secondary)]">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
