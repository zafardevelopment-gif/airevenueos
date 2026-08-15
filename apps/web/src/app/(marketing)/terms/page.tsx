import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_ENTITY } from '@arvo/config';
import { LegalShell, Section, List } from '../legal-shell';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: `Terms governing use of ${LEGAL_ENTITY.brand}.`,
};

export default function TermsPage() {
  return (
    <LegalShell
      title="Terms of Service"
      intro={`These terms govern your use of ${LEGAL_ENTITY.brand}, operated by ${LEGAL_ENTITY.name}. By creating a workspace you agree to them. If you are agreeing on behalf of a company, you confirm you are authorised to bind it.`}
    >
      <Section heading="1. What the service does">
        <p className="m-0">
          {LEGAL_ENTITY.brand} lets you configure automated AI assistants that communicate with your
          leads and customers over voice, WhatsApp, email and SMS, and it stores the resulting
          conversations, contact records, campaigns and analytics in your workspace.
        </p>
        <p className="m-0">
          The service is a tool you direct. You decide who it contacts, what it says, and what
          claims it is permitted to make. We do not review your configuration or your messages
          before they are sent.
        </p>
      </Section>

      <Section heading="2. Your account">
        <List
          items={[
            'You must give accurate registration details and keep them current.',
            'You are responsible for everything done under your account, including by your team members and by AI assistants you configure.',
            'Keep your credentials confidential and tell us promptly if you believe they have been compromised.',
            'One workspace is one customer. Reselling access, or sharing it with a separate business, requires our written reseller agreement.',
          ]}
        />
      </Section>

      <Section heading="3. Acceptable use">
        <p className="m-0">You must not use the service to:</p>
        <List
          items={[
            'Send communications to people who have not consented, or who are registered on a Do Not Disturb / Do Not Call list, except where an applicable exemption genuinely applies to you.',
            'Impersonate a person or organisation, or conceal that a message came from you.',
            'Send unlawful, deceptive, harassing, defamatory or obscene content.',
            'Make regulated claims you are not licensed to make — including medical, legal, tax, investment or immigration advice.',
            'Upload content you do not have the rights to use, or personal data you have no lawful basis to process.',
            'Attempt to circumvent usage caps, rate limits, tenant isolation or billing.',
            'Reverse engineer the service, or use it to build a competing product.',
          ]}
        />
        <p className="m-0">
          We may suspend a workspace immediately, without notice, where continued operation would
          expose us or a third party to legal liability, carrier penalties, or a security risk.
        </p>
      </Section>

      <Section heading="4. Communications compliance is yours">
        <p className="m-0">
          This is the most important clause in this document, so it is stated plainly. Outbound
          telephony and messaging in India are regulated. Where the service sends communications on
          your behalf, <strong>you are the sender in law</strong>. You are responsible for:
        </p>
        <List
          items={[
            'Holding valid, demonstrable consent for every contact you upload or dial.',
            'Your own DLT registration, header and content-template approvals with your access provider under TRAI TCCCPR.',
            'The accuracy of any Do Not Disturb scrubbing exemption you claim.',
            'Disclosing, where required, that a call is handled by an automated assistant and that it may be recorded.',
          ]}
        />
        <p className="m-0">
          We provide tooling to help — consent capture, DND scrubbing, template lifecycle
          management, and an outbound guard that blocks sends failing those checks. Tooling is not a
          transfer of responsibility. Penalties, carrier fines or blacklisting arising from your
          campaigns are yours.
        </p>
      </Section>

      <Section heading="5. AI output — what we do and do not promise">
        <List
          items={[
            'AI-generated content is probabilistic. It can be wrong, incomplete, or phrased in a way you would not have chosen.',
            'We ground responses in the knowledge base you supply and apply confidence thresholds, but we do not warrant that output is accurate, and we do not warrant that it will never state something you did not authorise.',
            'You are responsible for reviewing your assistants’ scripts, testing in sandbox mode before going live, and monitoring live conversations.',
            'Do not use the service as the sole basis for a decision that materially affects a person’s health, safety, credit, employment or legal rights.',
          ]}
        />
      </Section>

      <Section heading="6. Your data and ours">
        <p className="m-0">
          You own the content you put into the service — your contacts, documents, recordings and
          conversation history. You grant us a limited licence to host, process and transmit it for
          the purpose of providing the service, and to use aggregated, de-identified statistics to
          operate and improve it.
        </p>
        <p className="m-0">
          We do not sell your data, and we do not use your customers&rsquo; personal data to train
          general-purpose models. How we handle personal data is set out in the{' '}
          <Link href="/privacy" className="text-[var(--signal-amber)]">
            Privacy Policy
          </Link>
          , which forms part of these terms.
        </p>
      </Section>

      <Section heading="7. Third-party providers">
        <p className="m-0">
          The service routes work through third parties — telephony carriers, speech and language
          model vendors, messaging platforms and payment gateways. Their availability, pricing and
          policies are outside our control. A change or outage at a provider may degrade or suspend
          a feature. Where a provider requires its own approval (for example a messaging platform
          approving your business), we cannot guarantee or accelerate the outcome.
        </p>
      </Section>

      <Section heading="8. Fees, usage and taxes">
        <p className="m-0">
          Plan fees, per-assistant fees and usage-based charges are shown on your plan and in your
          workspace before you incur them. Usage is metered; you can set caps. Charges are exclusive
          of GST and other applicable taxes, which are added at the prevailing rate.
        </p>
        <p className="m-0">
          Free trials are provided as-is and may be limited or withdrawn. Cancellation and refunds
          are governed by the{' '}
          <Link href="/refunds" className="text-[var(--signal-amber)]">
            Refund &amp; Cancellation Policy
          </Link>
          .
        </p>
      </Section>

      <Section heading="9. Suspension and termination">
        <List
          items={[
            'You may cancel at any time from your workspace billing settings; access continues to the end of the paid period unless you ask otherwise.',
            'We may suspend for non-payment after notice, or immediately for a breach of section 3 or 4.',
            'On termination we retain your data for 30 days so you can export it, then delete or irreversibly anonymise it, except where law requires longer retention.',
          ]}
        />
      </Section>

      <Section heading="10. Warranties and liability">
        <p className="m-0">
          The service is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. To
          the maximum extent permitted by law we disclaim implied warranties of merchantability,
          fitness for a particular purpose and non-infringement, and we do not warrant uninterrupted
          or error-free operation.
        </p>
        <p className="m-0">
          To the maximum extent permitted by law, neither party is liable for indirect, incidental,
          special or consequential loss, or for lost profits, revenue, goodwill or data. Our
          aggregate liability arising out of or relating to the service is limited to the fees you
          paid us in the twelve months before the event giving rise to the claim. Nothing here
          limits liability that cannot lawfully be limited, including for fraud or wilful
          misconduct.
        </p>
      </Section>

      <Section heading="11. Indemnity">
        <p className="m-0">
          You will indemnify us against third-party claims, regulatory penalties and carrier charges
          arising from your content, your campaigns, your consent practices, or your breach of
          sections 3 or 4.
        </p>
      </Section>

      <Section heading="12. Changes to these terms">
        <p className="m-0">
          We may update these terms. For material changes we will give at least 14 days&rsquo;
          notice by email or in-app before they take effect. Continuing to use the service after
          that date constitutes acceptance. If you do not accept a change, you may cancel and
          receive a pro-rata refund of any prepaid, unused period.
        </p>
      </Section>

      <Section heading="13. Governing law">
        <p className="m-0">
          These terms are governed by the laws of India. The courts at {LEGAL_ENTITY.jurisdiction}{' '}
          have exclusive jurisdiction, save that either party may seek urgent injunctive relief in
          any competent court.
        </p>
      </Section>

      <Section heading="14. Contact">
        <p className="m-0">
          Questions about these terms:{' '}
          <a href={`mailto:${LEGAL_ENTITY.supportEmail}`} className="text-[var(--signal-amber)]">
            {LEGAL_ENTITY.supportEmail}
          </a>
          . Full entity and grievance-officer details are on the{' '}
          <Link href="/contact" className="text-[var(--signal-amber)]">
            Contact
          </Link>{' '}
          page.
        </p>
      </Section>
    </LegalShell>
  );
}
