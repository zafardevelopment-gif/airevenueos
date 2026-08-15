import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_ENTITY } from '@arvo/config';
import { LegalShell, Section, List } from '../legal-shell';

export const metadata: Metadata = {
  title: 'Refund & Cancellation Policy',
  description: `Cancellation, refund and billing dispute policy for ${LEGAL_ENTITY.brand}.`,
};

/**
 * Razorpay merchant onboarding specifically requires a reachable
 * refund/cancellation policy URL alongside terms and privacy. Without this
 * page the merchant application is rejected at review, which is why it exists
 * as its own document rather than a clause inside the terms.
 */
export default function RefundsPage() {
  return (
    <LegalShell
      title="Refund & Cancellation Policy"
      intro={`How cancellation, refunds and billing disputes work for ${LEGAL_ENTITY.brand}. This policy forms part of the Terms of Service.`}
    >
      <Section heading="1. Free trial">
        <p className="m-0">
          Every plan begins with a free trial. No payment method is required to start it, and no
          charge is raised during it. If you do not subscribe by the end of the trial, the workspace
          simply stops sending and receiving on your behalf — you are not billed, and nothing is
          collected.
        </p>
      </Section>

      <Section heading="2. Cancelling a subscription">
        <List
          items={[
            'You can cancel at any time from Billing in your workspace. No phone call or email is required.',
            'Cancellation takes effect at the end of the period you have already paid for. You keep full access until then.',
            'On the cancellation date the workspace becomes read-only: you can export your data, but assistants stop sending.',
            'Your data is retained for 30 days after cancellation so you can export it, then deleted.',
          ]}
        />
      </Section>

      <Section heading="3. Refunds on subscription fees">
        <p className="m-0">
          Subscription fees are billed in advance for the period. Our position on refunds:
        </p>
        <List
          items={[
            <>
              <strong>Within 7 days of a first paid charge</strong> — full refund on request, no
              reason needed, provided usage in that period was nominal (under 10% of the
              plan&rsquo;s included allowance). This is a genuine trial-extension safeguard, not a
              recurring entitlement.
            </>,
            <>
              <strong>Monthly plans after 7 days</strong> — not refunded for the current month.
              Cancel to prevent the next charge.
            </>,
            <>
              <strong>Annual plans after 7 days</strong> — pro-rata refund of complete unused
              months, less any discount you received for committing annually.
            </>,
            <>
              <strong>Material change we make</strong> — if we make a material adverse change to the
              terms or remove a feature you rely on, you may cancel and receive a pro-rata refund of
              the prepaid, unused period.
            </>,
            <>
              <strong>Sustained outage attributable to us</strong> — a service credit
              proportionate to the affected period, applied to your next invoice.
            </>,
          ]}
        />
      </Section>

      <Section heading="4. Usage-based charges are not refundable">
        <p className="m-0">
          Charges for consumption — call minutes, messages sent, speech processing and language-model
          tokens — reflect costs we have already paid to carriers and vendors on your behalf. Once
          consumed, they cannot be refunded, including where an AI assistant produced output you were
          unhappy with.
        </p>
        <p className="m-0">
          Set usage caps in{' '}
          <span className="text-[var(--text-primary)]">Settings &rarr; Usage</span> to bound this
          before it happens. Caps are enforced before spend, not after. We will refund usage charges
          only where they resulted from a metering error on our side, or from unauthorised access to
          your workspace that was not caused by your own credential handling.
        </p>
      </Section>

      <Section heading="5. What is never refundable">
        <List
          items={[
            'Charges incurred while your account was in breach of the acceptable-use or communications-compliance sections of the Terms.',
            'Third-party pass-through costs already paid to a carrier, messaging platform or model vendor.',
            'Fees for a period during which the service was available and used normally, where the request is simply a change of mind after the 7-day window.',
            'Penalties, fines or carrier charges you incurred through your own campaigns.',
          ]}
        />
      </Section>

      <Section heading="6. How to request a refund">
        <p className="m-0">
          Email{' '}
          <a href={`mailto:${LEGAL_ENTITY.supportEmail}`} className="text-[var(--signal-amber)]">
            {LEGAL_ENTITY.supportEmail}
          </a>{' '}
          from the address on the account, with the invoice number and a one-line reason. We
          acknowledge within 2 business days and decide within 7 business days.
        </p>
        <p className="m-0">
          Approved refunds are returned to the original payment method through our payment gateway.
          Bank settlement typically takes 5&ndash;7 business days for cards and UPI, and up to 10 for
          net banking — that leg is outside our control.
        </p>
      </Section>

      <Section heading="7. Failed payments and dunning">
        <List
          items={[
            'If a scheduled charge fails, we retry and notify you by email.',
            'The workspace stays fully active for a 7-day grace period.',
            'After the grace period, sending is paused but data and access remain. Nothing is deleted for non-payment within 60 days.',
            'Paying the outstanding invoice restores service immediately.',
          ]}
        />
      </Section>

      <Section heading="8. Chargebacks">
        <p className="m-0">
          Please contact us before raising a chargeback — most disputes are a billing question we can
          resolve in a day. A chargeback raised without contacting us first may result in immediate
          suspension while the bank investigates, since we are required to freeze the disputed
          service.
        </p>
      </Section>

      <Section heading="9. Related documents">
        <p className="m-0">
          <Link href="/terms" className="text-[var(--signal-amber)]">
            Terms of Service
          </Link>{' '}
          &middot;{' '}
          <Link href="/privacy" className="text-[var(--signal-amber)]">
            Privacy Policy
          </Link>{' '}
          &middot;{' '}
          <Link href="/contact" className="text-[var(--signal-amber)]">
            Contact
          </Link>
        </p>
      </Section>
    </LegalShell>
  );
}
