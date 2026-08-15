import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_ENTITY } from '@arvo/config';
import { LegalShell, Section } from '../legal-shell';

export const metadata: Metadata = {
  title: 'Contact',
  description: `Entity, address and grievance contact details for ${LEGAL_ENTITY.name}.`,
};

/**
 * Payment gateways and app stores both require a public page naming the legal
 * entity, its registered address and a working contact route — a support email
 * in a footer is not sufficient for their review. Kept deliberately factual;
 * this is a verification artefact, not a marketing page.
 */
export default function ContactPage() {
  return (
    <LegalShell
      title="Contact"
      intro={`${LEGAL_ENTITY.brand} is operated by ${LEGAL_ENTITY.name}. Verified entity and contact details are below.`}
    >
      <Section heading="Support">
        <p className="m-0">
          <a href={`mailto:${LEGAL_ENTITY.supportEmail}`} className="text-[var(--signal-amber)]">
            {LEGAL_ENTITY.supportEmail}
          </a>
        </p>
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
          Monday to Friday, 10:00&ndash;19:00 IST. We reply to support email within 1 business day.
        </p>
      </Section>

      <Section heading="Registered entity">
        <p className="m-0">
          {LEGAL_ENTITY.name}
          <br />
          {LEGAL_ENTITY.address.map((line) => (
            <span key={line}>
              {line}
              <br />
            </span>
          ))}
        </p>
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
          CIN {LEGAL_ENTITY.cin} &middot; GSTIN {LEGAL_ENTITY.gstin}
        </p>
      </Section>

      <Section heading="Grievance officer">
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
          For data-protection requests and complaints, as required by the Digital Personal Data
          Protection Act, 2023 and the Information Technology (Intermediary Guidelines) Rules, 2021.
        </p>
        <p className="m-0">
          {LEGAL_ENTITY.grievanceOfficer.name}
          <br />
          <a
            href={`mailto:${LEGAL_ENTITY.grievanceOfficer.email}`}
            className="text-[var(--signal-amber)]"
          >
            {LEGAL_ENTITY.grievanceOfficer.email}
          </a>
          <br />
          {LEGAL_ENTITY.grievanceOfficer.phone}
        </p>
      </Section>

      <Section heading="Legal documents">
        <p className="m-0">
          <Link href="/terms" className="text-[var(--signal-amber)]">
            Terms of Service
          </Link>{' '}
          &middot;{' '}
          <Link href="/privacy" className="text-[var(--signal-amber)]">
            Privacy Policy
          </Link>{' '}
          &middot;{' '}
          <Link href="/refunds" className="text-[var(--signal-amber)]">
            Refund &amp; Cancellation Policy
          </Link>
        </p>
      </Section>
    </LegalShell>
  );
}
