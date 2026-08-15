import { serviceClient } from './internal/service-client';
import type { Database } from './generated/database.types';

/**
 * The one sanctioned cross-tenant surface for inbound webhook handlers.
 *
 * `TenantScopedClient` cannot be used here because a webhook payload arrives
 * with no tenant context — Meta's or Resend's event carries a phone number id
 * or a message id, and the tenant is only known *after* looking up which
 * channel/message owns it. Every method here therefore takes an explicit
 * `tenant_id` (or scopes by a globally-unique provider reference) so a caller
 * cannot accidentally reach across tenants once the lookup succeeds.
 *
 * This is intentionally the ONLY other place a service-role client is
 * constructed, alongside `packages/db/src/internal/`. Do not add a second
 * ad-hoc client anywhere else — extend this file instead, so cross-tenant
 * access stays in one auditable surface.
 */
export const WebhookClient = {
  /** Resolves a WhatsApp channel by the phone_number_id Meta's payload carries. */
  async findWhatsAppChannel(phoneNumberId: string) {
    return serviceClient()
      .from('channels')
      .select('id, tenant_id, secret_ref, config')
      .eq('kind', 'whatsapp')
      .eq('provider', 'meta_cloud')
      .eq('provider_ref', phoneNumberId)
      .maybeSingle();
  },

  async findLeadByPhone(tenantId: string, phoneE164: string) {
    return serviceClient()
      .from('leads')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('phone_e164', phoneE164)
      .is('deleted_at', null)
      .maybeSingle();
  },

  async findActiveEmployeeForChannel(tenantId: string, channel: Database['public']['Enums']['channel_kind']) {
    return serviceClient()
      .from('ai_employees')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .contains('channels', [channel])
      .limit(1)
      .maybeSingle();
  },

  async findActiveConversation(tenantId: string, leadId: string, channel: Database['public']['Enums']['channel_kind']) {
    return serviceClient()
      .from('conversations')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('lead_id', leadId)
      .eq('channel', channel)
      .eq('status', 'active')
      .maybeSingle();
  },

  async createConversation(row: Database['public']['Tables']['conversations']['Insert']) {
    return serviceClient().from('conversations').insert(row).select('id').single();
  },

  /**
   * Enqueues a job directly against the `jobs` table.
   *
   * Bypasses `app.enqueue_job` (the RPC authenticated users call) because that
   * RPC derives its tenant from `app.current_tenant_id()` — a JWT claim a
   * webhook request does not carry. This inserts with an explicit tenant id
   * instead, which is safe here because the id was already resolved from a
   * verified webhook payload, not user input.
   */
  async enqueueJob(tenantId: string, kind: string, payload: Record<string, unknown>) {
    return serviceClient()
      .from('jobs')
      .insert({ tenant_id: tenantId, kind, payload } as never);
  },

  async insertMessage(row: Database['public']['Tables']['messages']['Insert']) {
    return serviceClient().from('messages').insert(row as never);
  },

  /**
   * Updates a message by its globally-unique provider reference.
   *
   * Not scoped by `tenant_id` because the caller (an email delivery webhook)
   * has no tenant context to scope by — `provider_ref` is assigned by the
   * provider and is unique across the whole platform, which is what makes
   * this safe rather than a cross-tenant hole.
   */
  async updateMessageByProviderRef(
    providerRef: string,
    patch: Database['public']['Tables']['messages']['Update'],
  ) {
    return serviceClient().from('messages').update(patch).eq('provider_ref', providerRef);
  },

  async updateMessageStatus(
    tenantId: string,
    providerRef: string,
    patch: Database['public']['Tables']['messages']['Update'],
  ) {
    return serviceClient()
      .from('messages')
      .update(patch)
      .eq('tenant_id', tenantId)
      .eq('provider_ref', providerRef);
  },

  /**
   * Resolves a subscription by the payment provider's own subscription id —
   * a payment webhook carries only that id, never our internal `tenant_id`.
   */
  async findSubscriptionByProviderRef(providerSubscriptionId: string) {
    return serviceClient()
      .from('subscriptions')
      .select(
        'id, tenant_id, status, plan_id, pending_plan_id, pending_plan_effective_at, current_period_end',
      )
      .eq('provider_subscription_id', providerSubscriptionId)
      .maybeSingle();
  },

  /**
   * Resolves our plan uuid from a provider's own plan identifier.
   *
   * Needed when the provider reports which plan a subscription is on after a
   * change — the webhook carries `plan_xxx`, never our uuid. Containment rather
   * than equality because `provider_plan_ids` is a map keyed by provider name
   * (migration 0023).
   */
  async findPlanByProviderRef(provider: 'razorpay' | 'stripe', providerPlanId: string) {
    return serviceClient()
      .from('plans')
      .select('id, name')
      .contains('provider_plan_ids', { [provider]: providerPlanId })
      .maybeSingle();
  },

  async updateSubscriptionStatus(
    subscriptionId: string,
    patch: Database['public']['Tables']['subscriptions']['Update'],
  ) {
    return serviceClient().from('subscriptions').update(patch).eq('id', subscriptionId);
  },

  async findInvoiceByProviderRef(providerInvoiceId: string) {
    return serviceClient()
      .from('invoices')
      .select('id, tenant_id, status')
      .eq('provider_invoice_id', providerInvoiceId)
      .maybeSingle();
  },

  async updateInvoiceStatus(
    invoiceId: string,
    patch: Database['public']['Tables']['invoices']['Update'],
  ) {
    return serviceClient().from('invoices').update(patch).eq('id', invoiceId);
  },
};
