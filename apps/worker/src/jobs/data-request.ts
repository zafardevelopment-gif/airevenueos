import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * DPDP Act 2023 / GDPR data subject requests: export and erasure.
 *
 * Unlike DND scrubbing, this needs no external provider — it is entirely our
 * own data, so both export and erasure are fully implementable now, and
 * exercised by real tests rather than deferred as an integration gap.
 *
 * Export produces a JSON document rather than emailing it directly: the
 * artifact is uploaded to Storage and the tenant/subject retrieves it through
 * an authenticated, audited link, which keeps a permanent record of what was
 * actually exported and when — an emailed attachment leaves no such trail.
 */

export interface DataRequestPayload {
  requestId: string;
}

class NonRetryableJobError extends Error {
  readonly retryable = false;
}

export const processDataRequest: JobHandler = async (job) => {
  const payload = job.payload as unknown as DataRequestPayload;
  const db = serviceClient();

  const { data: request } = await db
    .from('data_requests')
    .select('*')
    .eq('id', payload.requestId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (!request) {
    throw new NonRetryableJobError(`Data request ${payload.requestId} not found`);
  }

  await db.from('data_requests').update({ status: 'processing' } as never).eq('id', request.id);

  try {
    if (request.kind === 'export') {
      await handleExport(job.tenant_id, request);
    } else if (request.kind === 'delete') {
      await handleErasure(job.tenant_id, request);
    } else {
      throw new NonRetryableJobError(`Unknown request kind "${request.kind}"`);
    }

    await db
      .from('data_requests')
      .update({ status: 'completed', completed_at: new Date().toISOString() } as never)
      .eq('id', request.id);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    await db
      .from('data_requests')
      .update({ status: 'failed', error_message: message.slice(0, 2000) } as never)
      .eq('id', request.id);
    throw cause;
  }
};

interface DataRequestRow {
  id: string;
  subject_type: string;
  subject_id: string | null;
}

/**
 * Gathers every record referencing this subject and writes one JSON document
 * to Storage. Scoped strictly by tenant_id and subject_id at every query —
 * an export job runs with service-role privileges, so it must apply the same
 * discipline TenantScopedClient would have enforced automatically.
 */
async function handleExport(tenantId: string, request: DataRequestRow): Promise<void> {
  if (!request.subject_id) {
    throw new NonRetryableJobError('Export request has no subject_id.');
  }

  const db = serviceClient();
  const bundle: Record<string, unknown> = {
    requestId: request.id,
    subjectType: request.subject_type,
    subjectId: request.subject_id,
    generatedAt: new Date().toISOString(),
  };

  if (request.subject_type === 'lead') {
    const [lead, memory, conversations, messages, calls, consent] = await Promise.all([
      db.from('leads').select('*').eq('tenant_id', tenantId).eq('id', request.subject_id).maybeSingle(),
      db.from('lead_memory').select('*').eq('tenant_id', tenantId).eq('lead_id', request.subject_id).maybeSingle(),
      db.from('conversations').select('*').eq('tenant_id', tenantId).eq('lead_id', request.subject_id),
      db.from('messages').select('*').eq('tenant_id', tenantId).eq('lead_id', request.subject_id),
      db.from('calls').select('*').eq('tenant_id', tenantId),
      db.from('consent_records').select('*').eq('tenant_id', tenantId).eq('lead_id', request.subject_id),
    ]);

    bundle.lead = lead.data;
    bundle.memory = memory.data;
    bundle.conversations = conversations.data;
    bundle.messages = messages.data;
    bundle.consentHistory = consent.data;
    // Calls are joined through conversations rather than a direct lead_id —
    // filter client-side to the conversations that belong to this lead.
    const conversationIds = new Set((conversations.data ?? []).map((c) => c.id));
    bundle.calls = (calls.data ?? []).filter((c) => c.conversation_id && conversationIds.has(c.conversation_id));
  } else {
    const { data: profile } = await db
      .from('user_profiles')
      .select('id, tenant_id, email, full_name, role, created_at, last_seen_at')
      .eq('tenant_id', tenantId)
      .eq('id', request.subject_id)
      .maybeSingle();
    bundle.profile = profile;
  }

  const storagePath = `${tenantId}/data-requests/${request.id}.json`;
  const { error: uploadError } = await db.storage
    .from('knowledge') // reuses the existing private bucket rather than provisioning a new one for a low-volume, per-tenant artifact
    .upload(storagePath, JSON.stringify(bundle, null, 2), {
      contentType: 'application/json',
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Failed to store export artifact: ${uploadError.message}`);
  }

  await db
    .from('data_requests')
    .update({ artifact_url: storagePath } as never)
    .eq('id', request.id);
}

/**
 * Erasure: hard-deletes personal data, but preserves the audit and billing
 * trail with the personal fields nulled rather than deleting whole rows.
 *
 * A conversation record has commercial and compliance value independent of
 * whose lead it was (it is evidence of what the AI said, for the trust
 * metrics and any future dispute) — erasure removes what identifies the
 * person, not the record that the interaction happened at all. This mirrors
 * how most DPDP/GDPR erasure implementations work in practice: "forget me,"
 * not "pretend this never happened."
 */
async function handleErasure(tenantId: string, request: DataRequestRow): Promise<void> {
  if (!request.subject_id) {
    throw new NonRetryableJobError('Erasure request has no subject_id.');
  }

  const db = serviceClient();

  if (request.subject_type === 'lead') {
    await db
      .from('leads')
      .update({
        full_name: null,
        phone_e164: null,
        email: null,
        company: null,
        location: null,
        notes: null,
        custom_fields: {},
        deleted_at: new Date().toISOString(),
      } as never)
      .eq('tenant_id', tenantId)
      .eq('id', request.subject_id);

    await db
      .from('lead_memory')
      .update({
        budget: null,
        decision_maker: null,
        pain_points: [],
        competitors: [],
        timeline: null,
        summary: null,
        facts: [],
      } as never)
      .eq('tenant_id', tenantId)
      .eq('lead_id', request.subject_id);

    // Conversation transcripts may contain the lead's own words (their name,
    // details they shared) — content is nulled while the row, timing and
    // outcome metadata (which the business needs for its own records) survive.
    const { data: conversations } = await db
      .from('conversations')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('lead_id', request.subject_id);

    for (const conv of conversations ?? []) {
      await db
        .from('conversation_turns')
        .update({ content: '[redacted]', audio_url: null } as never)
        .eq('tenant_id', tenantId)
        .eq('conversation_id', conv.id);
    }

    await db
      .from('messages')
      .update({ body: '[redacted]' } as never)
      .eq('tenant_id', tenantId)
      .eq('lead_id', request.subject_id);
  } else {
    // User erasure is a rarer, higher-stakes path (it may be the account
    // requesting its own deletion) — out of scope for the worker job until a
    // dedicated account-closure flow exists to handle ownership transfer and
    // billing implications first.
    throw new NonRetryableJobError(
      'User erasure requires the account-closure flow, not implemented yet.',
    );
  }
}
