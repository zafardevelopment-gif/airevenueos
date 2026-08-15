import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="text-center">
        <p className="m-0 font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--signal-amber)]">
          404
        </p>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold text-[var(--text-primary)]">
          We can&apos;t find that page
        </h1>
        <p className="mt-2 text-[15px] text-[var(--text-secondary)]">
          The link may be out of date, or the page may have moved.
        </p>
        <Link
          href="/dashboard"
          className="mt-6 inline-block rounded-md px-4 py-2 text-[14px] font-medium no-underline"
          style={{ background: 'var(--signal-amber)', color: 'var(--deep-slate)' }}
        >
          Back to overview
        </Link>
      </div>
    </main>
  );
}
