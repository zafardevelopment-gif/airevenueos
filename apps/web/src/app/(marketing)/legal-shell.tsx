import { LEGAL_ENTITY } from '@arvo/config';

/**
 * Shared chrome for the four legal documents (terms, privacy, refunds,
 * contact).
 *
 * These pages exist because three separate external approvals are blocked
 * without them — Razorpay merchant onboarding, Meta WhatsApp Business
 * verification, and app-store submission all require reachable, self-hosted
 * policy URLs. Razorpay specifically checks for Terms, Privacy, and a
 * Refund/Cancellation policy, plus a Contact page naming the entity.
 *
 * Deliberately server-rendered plain prose rather than MDX or a CMS: these
 * documents change a few times a year, are read by automated reviewers as
 * often as by humans, and must not depend on client JS to be visible.
 *
 * ⚠️ The prose in these pages is a good-faith operating draft written against
 * the product's actual behaviour — it is NOT legal advice and has not been
 * reviewed by a lawyer. Have counsel review before launch, and fill in every
 * placeholder in `LEGAL_ENTITY` (packages/config/src/constants.ts).
 */
export function LegalShell({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <article className="mx-auto max-w-3xl px-6 py-20">
      <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[36px] font-semibold leading-[42px] text-[var(--text-primary)]">
        {title}
      </h1>
      <p className="m-0 mt-3 text-[13px] text-[var(--text-tertiary)]">
        Last updated {new Date(LEGAL_ENTITY.legalLastUpdated).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}
        {' · '}
        {LEGAL_ENTITY.name}
      </p>
      {intro && (
        <p className="m-0 mt-6 text-[15px] leading-[24px] text-[var(--text-secondary)]">{intro}</p>
      )}
      <div className="mt-10 flex flex-col gap-8">{children}</div>
    </article>
  );
}

export function Section({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[20px] font-semibold leading-[26px] text-[var(--text-primary)]">
        {heading}
      </h2>
      <div className="mt-3 flex flex-col gap-3 text-[14px] leading-[23px] text-[var(--text-secondary)]">
        {children}
      </div>
    </section>
  );
}

export function List({ items }: { items: readonly React.ReactNode[] }) {
  return (
    <ul className="m-0 flex list-disc flex-col gap-2 pl-5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
