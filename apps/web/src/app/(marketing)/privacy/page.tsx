import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_ENTITY } from '@arvo/config';
import { LegalShell, Section, List } from '../legal-shell';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: `How ${LEGAL_ENTITY.brand} collects, uses and protects personal data.`,
};

export default function PrivacyPage() {
  return (
    <LegalShell
      title="Privacy Policy"
      intro={`This policy explains how ${LEGAL_ENTITY.name} handles personal data in ${LEGAL_ENTITY.brand}. It is written to meet the Digital Personal Data Protection Act, 2023 (India) and, where our customers operate in the EU/UK, the GDPR.`}
    >
      <Section heading="1. Two very different roles">
        <p className="m-0">
          Read this section first, because everything else depends on it. We handle two kinds of
          personal data, and our obligations differ for each.
        </p>
        <List
          items={[
            <>
              <strong>Account data</strong> — the names, emails, phone numbers, company details and
              billing information of the people who sign up and use the dashboard. Here we are the{' '}
              <strong>data fiduciary / controller</strong>. This policy governs it directly.
            </>,
            <>
              <strong>Customer data</strong> — the contacts, leads, conversation transcripts, call
              recordings and documents our customers upload or generate while using the service.
              Here we are a <strong>data processor</strong> acting on our customer&rsquo;s
              instructions. The customer decides why that data is collected and how long it is kept.
              If you are a consumer whose data sits in a customer&rsquo;s workspace, contact that
              business first; we will assist them in responding to you.
            </>,
          ]}
        />
      </Section>

      <Section heading="2. What we collect">
        <List
          items={[
            'Account and identity: name, work email, phone, company name, industry, role.',
            'Authentication: password hashes (we never store plaintext passwords), session tokens, IP address and user agent at sign-in.',
            'Billing: plan, invoices, GSTIN, and payment-gateway references. Card and UPI credentials are handled by our payment gateway and never reach our servers.',
            'Usage and telemetry: pages visited, features used, API calls, metered consumption (tokens, call seconds, messages), and error diagnostics.',
            'Support correspondence you send us.',
            'Customer data you choose to upload or generate: contact records, uploaded documents, message and call transcripts, call recordings, and AI-generated content.',
          ]}
        />
        <p className="m-0">
          We do not intentionally collect special-category or sensitive personal data for our own
          purposes. If you upload it as customer data, you are responsible for having a lawful basis
          to do so.
        </p>
      </Section>

      <Section heading="3. Why we process it">
        <List
          items={[
            'To provide the service and the features you switch on — the primary purpose you consented to at signup.',
            'To authenticate you and keep accounts secure, including fraud and abuse detection.',
            'To meter usage, bill you accurately, and enforce the caps you set.',
            'To provide support you request.',
            'To improve reliability and quality using aggregated, de-identified statistics.',
            'To meet legal, tax and regulatory obligations.',
          ]}
        />
        <p className="m-0">
          We do not sell personal data. We do not use our customers&rsquo; customer data to train
          general-purpose AI models, and we do not share it with model vendors for training —
          inference-time processing only, as described in section 5.
        </p>
      </Section>

      <Section heading="4. Call recordings and conversation transcripts">
        <p className="m-0">
          Where a workspace has recording enabled, calls handled by an AI assistant are recorded and
          transcribed so the customer can review, audit and improve them. Under the DPDP Act,
          disclosure must happen before recording begins — the service therefore supports an
          automated disclosure in the call greeting, and it is the workspace owner&rsquo;s
          responsibility to keep it enabled and accurate.
        </p>
        <p className="m-0">
          Recordings and transcripts are retained for the period the customer configures, and are
          deleted when the customer deletes them or when their workspace is terminated.
        </p>
      </Section>

      <Section heading="5. Who we share it with">
        <p className="m-0">
          We use sub-processors to deliver the service. Each receives only what its function
          requires, under contract, and none is permitted to use the data for its own purposes:
        </p>
        <List
          items={[
            'Cloud hosting and database (application data, at rest and in transit).',
            'Telephony carrier (phone numbers, call audio) — for calls you place or receive.',
            'Speech-to-text and text-to-speech vendors (call audio and transcripts) — inference only.',
            'Large-language-model vendors (conversation context, knowledge-base excerpts) — inference only, no training.',
            'Messaging platforms (recipient number, message content) — for WhatsApp and SMS you send.',
            'Email delivery provider (recipient address, message content).',
            'Payment gateway (billing contact, amount) — card and UPI data goes to them directly, not to us.',
            'Error monitoring and analytics (technical diagnostics, pseudonymised where feasible).',
          ]}
        />
        <p className="m-0">
          We also disclose data where legally compelled, to enforce our terms, or to protect the
          rights and safety of users and the public. A current sub-processor list is available on
          request from{' '}
          <a href={`mailto:${LEGAL_ENTITY.supportEmail}`} className="text-[var(--signal-amber)]">
            {LEGAL_ENTITY.supportEmail}
          </a>
          .
        </p>
      </Section>

      <Section heading="6. Cross-border transfers">
        <p className="m-0">
          Primary storage and processing is in India. Some sub-processors — particularly language
          and speech model vendors — process data outside India. Where that happens we rely on
          contractual safeguards, and for EU/UK data on Standard Contractual Clauses. Customers with
          strict residency requirements can restrict which providers their workspace uses.
        </p>
      </Section>

      <Section heading="7. Retention">
        <List
          items={[
            'Account data: for as long as your workspace is active, then 30 days after termination to allow export, then deleted or irreversibly anonymised.',
            'Customer data: for the period the customer configures; deleted on their instruction or 30 days after workspace termination.',
            'Billing and tax records: retained for eight years, as Indian tax law requires, regardless of account closure.',
            'Security and audit logs: 12 months.',
          ]}
        />
      </Section>

      <Section heading="8. Security">
        <List
          items={[
            'Encryption in transit (TLS) and at rest.',
            'Database-level tenant isolation enforced by row-level security, tested automatically on every change — so a bug in application code cannot expose another workspace’s data.',
            'Secrets held in a managed vault, not in application configuration.',
            'Role-based access control, least-privilege internal access, and audited administrative impersonation with a recorded reason.',
            'Password hashing, session expiry and rate limiting on authentication.',
          ]}
        />
        <p className="m-0">
          No system is perfectly secure. In the event of a personal-data breach we will notify the
          Data Protection Board of India and affected users as the DPDP Act requires, and supervisory
          authorities within 72 hours where GDPR applies.
        </p>
      </Section>

      <Section heading="9. Your rights">
        <p className="m-0">As a data principal / data subject you may:</p>
        <List
          items={[
            'Access a copy of the personal data we hold about you.',
            'Correct data that is inaccurate or incomplete.',
            'Request erasure, subject to legal retention we cannot waive.',
            'Withdraw consent, which stops future processing that relies on it.',
            'Nominate another person to exercise your rights in the event of death or incapacity (DPDP Act s.14).',
            'Complain to us, and then to the Data Protection Board of India, or your supervisory authority under GDPR.',
          ]}
        />
        <p className="m-0">
          Workspace owners can raise access and erasure requests directly from the compliance
          section of the dashboard, which produces a machine-readable export. Otherwise write to the
          grievance officer below. We respond within 30 days.
        </p>
      </Section>

      <Section heading="10. Children">
        <p className="m-0">
          The service is for business use and is not directed at children. We do not knowingly
          collect personal data of anyone under 18 as account data. Under the DPDP Act, processing a
          child&rsquo;s data requires verifiable parental consent — if you upload such data as
          customer data, obtaining that consent is your responsibility.
        </p>
      </Section>

      <Section heading="11. Cookies">
        <p className="m-0">
          We use strictly necessary cookies for authentication and session management, and
          preference cookies to remember your settings. We do not use advertising cookies or
          third-party tracking pixels in the application.
        </p>
      </Section>

      <Section heading="12. Grievance officer">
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
      </Section>

      <Section heading="13. Changes">
        <p className="m-0">
          We will post material changes here and give at least 14 days&rsquo; notice by email or
          in-app before they take effect. See also the{' '}
          <Link href="/terms" className="text-[var(--signal-amber)]">
            Terms of Service
          </Link>
          .
        </p>
      </Section>
    </LegalShell>
  );
}
