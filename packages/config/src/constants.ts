/** Domain constants shared across packages. */

export const USER_ROLES = ['owner', 'admin', 'manager', 'agent', 'viewer'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Role capability matrix.
 *
 * Read access is tenant-wide and enforced by RLS; this table governs *writes*
 * and is mirrored by the role checks in RLS write policies. Keeping it here
 * lets the UI disable an action with a reason rather than letting the user
 * click into a 403 — but the UI check is a courtesy, never the enforcement.
 */
export const ROLE_CAPABILITIES = {
  owner: ['*'],
  admin: [
    'tenant.update', 'team.manage', 'billing.manage', 'channels.manage',
    'employees.manage', 'knowledge.manage', 'products.manage',
    'campaigns.manage', 'leads.manage', 'apikeys.manage', 'compliance.manage',
    'insights.review', 'ab_tests.manage', 'calendar.manage',
  ],
  manager: [
    'employees.manage', 'knowledge.manage', 'products.manage',
    'campaigns.manage', 'leads.manage', 'insights.review', 'ab_tests.manage',
  ],
  agent: ['leads.manage', 'conversations.takeover'],
  viewer: [],
} as const satisfies Record<UserRole, readonly string[]>;

export function roleCan(role: UserRole, capability: string): boolean {
  const caps: readonly string[] = ROLE_CAPABILITIES[role];
  return caps.includes('*') || caps.includes(capability);
}

export const TENANT_STATUSES = ['trial', 'active', 'suspended', 'cancelled'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const CHANNEL_KINDS = ['voice', 'whatsapp', 'email', 'sms'] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/**
 * Channel lifecycle. Each channel advances independently — a tenant can be
 * live on email while WhatsApp waits on Meta approval. This is what makes the
 * "30-minute setup" claim honest despite 1–3 day external approvals.
 */
export const CHANNEL_STATES = [
  'sandbox', 'pending_approval', 'live', 'rejected', 'suspended',
] as const;
export type ChannelState = (typeof CHANNEL_STATES)[number];

export const CHANNEL_STATE_LABELS: Record<ChannelState, string> = {
  sandbox: 'Testing mode',
  pending_approval: 'Waiting for approval',
  live: 'Live',
  rejected: 'Needs attention',
  suspended: 'Suspended',
};

/** Impersonation sessions are deliberately short-lived. */
export const IMPERSONATION_TTL_MINUTES = 15;

/**
 * Legal entity and contact details used by the public legal pages.
 *
 * Centralised rather than inlined into each page because four separate
 * documents (terms, privacy, refunds, contact) must agree on the entity name,
 * address, grievance officer and jurisdiction — and because a mismatch between
 * them is exactly what a payment-gateway or app-store reviewer rejects.
 *
 * ⚠️ REPLACE THE PLACEHOLDERS BEFORE GOING LIVE. Razorpay merchant
 * onboarding, Meta WhatsApp Business verification and both app stores all
 * verify that the entity named here matches the registering entity. Values
 * marked TODO will fail that check.
 */
export const LEGAL_ENTITY = {
  /** Registered company name, exactly as on the certificate of incorporation. */
  name: 'TODO Pvt Ltd',
  /** Consumer-facing brand. */
  brand: 'AI Revenue OS',
  /** Full registered address, single line breaks preserved by the renderer. */
  address: ['TODO Address Line 1', 'TODO Address Line 2', 'TODO City, State — PIN', 'India'],
  supportEmail: 'TODO@example.com',
  /**
   * Required by DPDP Act 2023 s.13 and the IT Rules 2021 — a named person,
   * not a generic inbox, reachable for data-principal requests.
   */
  grievanceOfficer: { name: 'TODO Name', email: 'TODO@example.com', phone: '+91 TODO' },
  /** CIN / LLPIN, shown on the contact page. */
  cin: 'TODO',
  gstin: 'TODO',
  /** Courts of exclusive jurisdiction. */
  jurisdiction: 'TODO City, India',
  /** Date the current version of the legal documents took effect. */
  legalLastUpdated: '2026-08-04',
} as const;

/** Pilot industries for Phases 1–3 (brief §1 MVP guardrail). */
export const PILOT_INDUSTRIES = [
  { value: 'real_estate', label: 'Real Estate' },
  { value: 'education', label: 'Coaching & Education' },
] as const;

export const ALL_INDUSTRIES = [
  ...PILOT_INDUSTRIES,
  { value: 'saas', label: 'SaaS & Technology' },
  { value: 'healthcare', label: 'Healthcare' },
  { value: 'finance', label: 'Finance & Insurance' },
  { value: 'legal', label: 'Legal Services' },
  { value: 'hospitality', label: 'Hospitality' },
  { value: 'travel', label: 'Travel & Tourism' },
  { value: 'agency', label: 'Agency & Consulting' },
  { value: 'retail', label: 'Retail & E-commerce' },
  { value: 'manufacturing', label: 'Manufacturing' },
  { value: 'nonprofit', label: 'Non-profit' },
  { value: 'other', label: 'Other' },
] as const;

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'mr', label: 'Marathi' },
  { code: 'ta', label: 'Tamil' },
  { code: 'te', label: 'Telugu' },
  { code: 'kn', label: 'Kannada' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'bn', label: 'Bengali' },
] as const;

/** Voice pipeline latency budget in ms (architecture doc 01 §5). */
export const LATENCY_BUDGET_MS = {
  vadEndpointing: 250,
  sttFinalize: 100,
  retrieval: 120,
  llmFirstToken: 500,
  ttsFirstAudio: 200,
  networkJitter: 100,
  total: 1200,
} as const;

/** Below this retrieval similarity the AI must not assert an answer. */
export const GROUNDING_CONFIDENCE_THRESHOLD = 0.72;

/** Intent score at which a conversation is escalated to a human (brief §7.14). */
export const HUMAN_TAKEOVER_INTENT_THRESHOLD = 90;

export const DEFAULT_CALLING_HOURS = { start: '09:00', end: '19:00' } as const;

/** DND scrub results are cached this long before a re-check is required. */
export const DND_CACHE_TTL_HOURS = 24 * 7;

/** WhatsApp free-form reply window. Outside it, an approved template is required. */
export const WHATSAPP_SESSION_WINDOW_HOURS = 24;
