import type { DndProvider } from '@arvo/providers';
import { DND_CACHE_TTL_HOURS } from '@arvo/config';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * DND registry scrubbing.
 *
 * Checks a batch of leads' phone numbers against the DND registry and caches
 * the result with a TTL — the outbound guard (`packages/core/src/compliance/
 * outbound-guard.ts`) refuses to call a number whose scrub result has expired,
 * because a number can join the registry at any time and a stale "clean"
 * result is not evidence of anything.
 *
 * No real DND provider is wired yet (see docs/PHASE-5-SUMMARY.md) — this job
 * is structurally complete and will work the moment a `DndProvider` adapter
 * for a TRAI-approved intermediary is supplied. Until then it is registered
 * but has no real effect other than exercising the plumbing in a test.
 */

export interface DndScrubPayload {
  leadIds: string[];
}

export function createDndScrubHandler(provider: DndProvider | null): JobHandler {
  return async (job) => {
    const payload = job.payload as unknown as DndScrubPayload;
    if (!payload.leadIds?.length) return;

    if (!provider) {
      console.warn('[dnd-scrub] no DND provider configured — skipping', {
        tenantId: job.tenant_id,
        leadCount: payload.leadIds.length,
      });
      return;
    }

    const db = serviceClient();

    const { data: leads } = await db
      .from('leads')
      .select('id, phone_e164')
      .eq('tenant_id', job.tenant_id)
      .in('id', payload.leadIds)
      .not('phone_e164', 'is', null);

    const numbers = (leads ?? [])
      .map((l) => l.phone_e164)
      .filter((n): n is string => Boolean(n));

    if (numbers.length === 0) return;

    const results = await provider.checkBatch(numbers);
    const resultByNumber = new Map(results.map((r) => [r.phoneE164, r]));

    const ttlExpiresAt = new Date(Date.now() + DND_CACHE_TTL_HOURS * 3_600_000).toISOString();

    for (const lead of leads ?? []) {
      if (!lead.phone_e164) continue;
      const result = resultByNumber.get(lead.phone_e164);
      if (!result) continue;

      await db.from('dnd_scrub_log').insert({
        tenant_id: job.tenant_id,
        phone_e164: lead.phone_e164,
        is_dnd: result.isDnd,
        ttl_expires_at: ttlExpiresAt,
        ...(result.providerRef && { provider_ref: result.providerRef }),
      } as never);

      await db
        .from('leads')
        .update({
          is_dnd: result.isDnd,
          dnd_checked_at: new Date().toISOString(),
        } as never)
        .eq('id', lead.id);
    }
  };
}
