/**
 * Branded identifier types.
 *
 * In a multi-tenant system a mixed-up id is not a bug, it is a data leak.
 * Branding makes `getLead(tenantId)` a compile error instead of a query that
 * silently returns nothing — or worse, something.
 *
 * The brand exists only in the type system; at runtime these are plain
 * strings with no wrapper cost.
 */

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type TenantId = Brand<string, 'TenantId'>;
export type UserId = Brand<string, 'UserId'>;
export type LeadId = Brand<string, 'LeadId'>;
export type EmployeeId = Brand<string, 'EmployeeId'>;
export type ConversationId = Brand<string, 'ConversationId'>;
export type CampaignId = Brand<string, 'CampaignId'>;
export type ProductId = Brand<string, 'ProductId'>;
export type DocumentId = Brand<string, 'DocumentId'>;
export type ChannelId = Brand<string, 'ChannelId'>;
export type InvitationId = Brand<string, 'InvitationId'>;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value: string): boolean => UUID_RE.test(value);

/**
 * Asserts a string is a UUID and brands it.
 *
 * Use at trust boundaries — route params, request bodies, CSV rows. Inside the
 * domain, ids arrive already branded and need no re-validation.
 */
function brandId<T extends string>(label: string) {
  return (value: string): T => {
    if (!UUID_RE.test(value)) {
      throw new TypeError(`Invalid ${label}: expected a UUID, got "${value}"`);
    }
    return value as T;
  };
}

export const tenantId = brandId<TenantId>('TenantId');
export const userId = brandId<UserId>('UserId');
export const leadId = brandId<LeadId>('LeadId');
export const employeeId = brandId<EmployeeId>('EmployeeId');
export const conversationId = brandId<ConversationId>('ConversationId');
export const campaignId = brandId<CampaignId>('CampaignId');
export const productId = brandId<ProductId>('ProductId');
export const documentId = brandId<DocumentId>('DocumentId');
export const channelId = brandId<ChannelId>('ChannelId');
export const invitationId = brandId<InvitationId>('InvitationId');

/** Non-throwing variant for parsing untrusted input. */
export function parseId<T extends string>(
  value: unknown,
): { ok: true; id: T } | { ok: false } {
  return typeof value === 'string' && UUID_RE.test(value)
    ? { ok: true, id: value as T }
    : { ok: false };
}
