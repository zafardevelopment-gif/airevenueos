/**
 * DND (Do Not Disturb) registry provider interface.
 *
 * India's National Customer Preference Register (NCPR/DND) has no public,
 * documented REST API — carriers and licensed telemarketers query it through
 * TRAI-approved intermediary services (the same vendors that handle DLT
 * registration), each with its own proprietary integration. This interface
 * exists so that whichever intermediary a tenant's telecom operator requires
 * is a swappable adapter, per the same rule as every other provider category:
 * business logic asks "is this number DND-listed," never which vendor
 * answered.
 *
 * No adapter ships in this phase — see the honest gap noted in
 * docs/PHASE-5-SUMMARY.md. The interface and the worker job that calls it are
 * both complete; only the real registry integration is outstanding, because
 * it requires a commercial relationship with a TRAI-registered intermediary
 * that cannot be established from inside a codebase.
 */

export interface DndCheckResult {
  phoneE164: string;
  isDnd: boolean;
  /** Opaque reference to the underlying registry query, for audit purposes. */
  providerRef?: string;
}

export interface DndProvider {
  readonly name: string;
  /** Batched — registry intermediaries bill and rate-limit per batch, not per number. */
  checkBatch(phoneNumbers: string[]): Promise<DndCheckResult[]>;
}

export class DndProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'rate_limit' | 'server_error',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'DndProviderError';
  }
}
