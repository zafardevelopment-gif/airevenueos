import Link from 'next/link';
import { requirePlatformAdmin } from '@/lib/auth';
import { AdminNav } from '@/components/admin-nav';

/**
 * Super Admin shell.
 *
 * Same design language as the tenant app with exactly one marker of context: a
 * 2px Circuit Teal line across the top of the viewport plus a PLATFORM label.
 * The brief is explicit that the admin portal must not be restyled from
 * scratch — an admin who has to re-learn the interface makes mistakes, and one
 * unmistakable signal beats a different-looking app.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();

  return (
    <div className="flex min-h-dvh flex-col">
      <div
        aria-hidden="true"
        className="h-0.5 w-full shrink-0"
        style={{ background: 'var(--circuit-teal)' }}
      />

      <div className="flex min-h-0 flex-1">
        <AdminNav />

        <div className="flex min-w-0 flex-1 flex-col">
          <header
            className="flex shrink-0 items-center gap-3 border-b px-4 md:px-6"
            style={{
              height: 'var(--header-height)',
              background: 'var(--surface-1)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <span
              className="rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{
                borderColor: 'var(--teal-tint-border)',
                background: 'var(--teal-tint)',
                color: 'var(--circuit-teal)',
              }}
            >
              Platform
            </span>
            <Link
              href="/dashboard"
              className="ml-auto text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
            >
              ← Back to my workspace
            </Link>
          </header>

          <main
            id="main-content"
            className="flex-1 px-4 py-6 md:px-6"
            style={{ maxWidth: 'var(--content-max-width)' }}
          >
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
