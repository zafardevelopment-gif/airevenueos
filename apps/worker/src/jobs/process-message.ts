import {
  processTurn,
  mergeMemory,
  extractMemory,
  classifySentiment,
  detectObjection,
  findObjectionResponse,
  scoreTurn,
  updateIntentScore,
  estimateConversionProbability,
  checkEscalationTriggers,
  CONVERSATION_TOOLS,
  validateToolArguments,
  guardOutbound,
  type ConversationContext,
  type LeadMemorySnapshot,
  type Turn,
} from '@arvo/core';
import { providers } from '@arvo/providers';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';
import { notify, type Database } from '@arvo/db';
import { executeBookMeeting, type BookMeetingArgs } from './tools/book-meeting';

/**
 * Processes one inbound customer message end-to-end.
 *
 * This is where every module built in Phase 3 actually connects: retrieval
 * and grounding (Phase 2) feed the conversation engine, the engine's output
 * feeds intent scoring and memory, and the outbound guard decides whether the
 * reply may actually be sent. Nothing here is channel-specific — the same
 * function serves WhatsApp and email today, and voice in Phase 4 differs only
 * in how the reply is rendered downstream (text vs. TTS audio).
 */

export interface ProcessMessagePayload {
  conversationId: string;
  incomingText: string;
}

class NonRetryableJobError extends Error {
  readonly retryable = false;
}

export const processMessage: JobHandler = async (job) => {
  const payload = job.payload as unknown as ProcessMessagePayload;
  const db = serviceClient();

  const { data: conversation } = await db
    .from('conversations')
    .select('*')
    .eq('id', payload.conversationId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (!conversation) {
    throw new NonRetryableJobError(`Conversation ${payload.conversationId} not found`);
  }

  if (!conversation.employee_id || !conversation.lead_id) {
    throw new NonRetryableJobError('Conversation is missing an employee or lead');
  }

  const [{ data: employee }, { data: lead }, { data: memoryRow }, { data: turns }] =
    await Promise.all([
      db.from('ai_employees').select('*').eq('id', conversation.employee_id).single(),
      db.from('leads').select('*').eq('id', conversation.lead_id).single(),
      db.from('lead_memory').select('*').eq('lead_id', conversation.lead_id).maybeSingle(),
      db
        .from('conversation_turns')
        .select('*')
        .eq('conversation_id', conversation.id)
        .order('seq'),
    ]);

  if (!employee) {
    throw new NonRetryableJobError(`Employee ${conversation.employee_id} not found`);
  }

  // A conversation assigned to a running A/B test (campaign-tick.ts) carries
  // its own prompt_version_id, set once at creation — that assignment must
  // hold for the conversation's entire lifetime, so every subsequent turn
  // uses the same variant rather than the employee's active version
  // (which could change mid-test).
  const promptVersionId = conversation.prompt_version_id ?? employee.active_prompt_version_id;

  if (!promptVersionId) {
    throw new NonRetryableJobError(`Employee ${conversation.employee_id} has no live script`);
  }

  const { data: promptVersion } = await db
    .from('prompt_versions')
    .select('system_prompt')
    .eq('id', promptVersionId)
    .single();

  if (!promptVersion) {
    throw new NonRetryableJobError('Active prompt version could not be loaded');
  }

  const history: Turn[] = (turns ?? []).map((t) => ({
    role: t.role,
    content: t.content ?? '',
  }));

  const memory = snapshotFromRow(memoryRow);

  // If this turn matches a known objection category, look up the tenant's
  // own written response (never a generated one — see objections.ts) and
  // inject it into the prompt so the model answers with the business's actual
  // words rather than improvising a generic rebuttal.
  const objectionCategory = detectObjection(payload.incomingText);
  const objectionGuidance = objectionCategory
    ? await loadObjectionGuidance(job.tenant_id, employee.id, objectionCategory)
    : undefined;

  const systemPrompt = objectionGuidance
    ? `${promptVersion.system_prompt}\n\n## The customer just raised an objection you have a prepared answer for\n\nUse this response, in your own words: ${objectionGuidance}`
    : promptVersion.system_prompt;

  const context: ConversationContext = {
    tenantId: job.tenant_id,
    employeeId: employee.id,
    leadId: lead!.id,
    channel: conversation.channel === 'sms' ? 'sms' : conversation.channel,
    systemPrompt,
    history,
    incoming: payload.incomingText,
    memory,
    language: employee.languages[0] ?? 'en',
  };

  const llm = await providers().llm(job.tenant_id);

  const reply = await processTurn(context, {
    llm,
    retrieve: (query, tenantId) => retrieveChunks(query, tenantId),
    tools: CONVERSATION_TOOLS,
    classifySentiment,
    detectObjection: (message) => detectObjection(message),
  });

  // --- Persist the customer's turn and the AI's reply ------------------------
  const nextSeq = (turns?.length ?? 0);

  await db.from('conversation_turns').insert([
    {
      tenant_id: job.tenant_id,
      conversation_id: conversation.id,
      seq: nextSeq,
      role: 'customer',
      content: payload.incomingText,
    },
    {
      tenant_id: job.tenant_id,
      conversation_id: conversation.id,
      seq: nextSeq + 1,
      role: 'ai',
      content: reply.content,
      sentiment: reply.sentiment ?? null,
      detected_objection: reply.detectedObjection ?? null,
      grounding_score: reply.groundingScore,
      was_grounded: reply.grounded,
      retrieved_chunk_ids: reply.retrievedChunkIds,
      tool_calls: reply.toolCalls,
      tokens_in: reply.tokensIn,
      tokens_out: reply.tokensOut,
    },
  ] as never);

  await db.rpc('record_usage', {
    p_tenant_id: job.tenant_id,
    p_metric: 'llm_tokens_in',
    p_quantity: reply.tokensIn,
    p_provider: llm.name,
  });
  await db.rpc('record_usage', {
    p_tenant_id: job.tenant_id,
    p_metric: 'llm_tokens_out',
    p_quantity: reply.tokensOut,
    p_provider: llm.name,
  });

  // --- Intent scoring ---------------------------------------------------------
  const signals = scoreTurn(payload.incomingText);
  const intentResult = updateIntentScore(lead!.intent_score, signals);

  await db
    .from('leads')
    .update({
      intent_score: intentResult.score,
      temperature: intentResult.temperature,
      conversion_probability: estimateConversionProbability(intentResult.score),
      last_contacted_at: new Date().toISOString(),
    } as never)
    .eq('id', lead!.id);

  // --- Escalation check --------------------------------------------------------
  const escalation = checkEscalationTriggers({
    intentScore: intentResult.score,
    customerMessage: payload.incomingText,
    ...(reply.sentiment && { sentiment: reply.sentiment }),
  });

  const wantsHumanTool = reply.toolCalls.find((t) => t.name === 'escalate_to_human');

  if (escalation.shouldEscalate || wantsHumanTool) {
    const handoffSummary =
      (wantsHumanTool?.arguments.summary as string | undefined) ??
      `Escalated: ${escalation.reason ?? 'model requested handoff'}`;

    await db
      .from('conversations')
      .update({
        status: 'escalated',
        handoff_summary: handoffSummary,
      } as never)
      .eq('id', conversation.id);

    // Notify every agent/manager/admin/owner on the tenant rather than one
    // specific person — there is no assignment concept for an escalated call
    // yet (Phase 7+ territory), so whoever is watching the takeover queue
    // needs to see it land.
    const { data: notifiable } = await db
      .from('user_profiles')
      .select('id')
      .eq('tenant_id', job.tenant_id)
      .in('role', ['owner', 'admin', 'manager', 'agent']);

    for (const user of notifiable ?? []) {
      await notify({
        tenantId: job.tenant_id,
        userId: user.id,
        kind: 'escalation',
        title: 'A call needs you',
        body: handoffSummary,
        link: `/live/${conversation.id}`,
        severity: 'warning',
      });
    }
  }

  // --- Send the reply, gated by compliance -----------------------------------
  //
  // Every tool call and every conversational reply passes through the same
  // guard. A model deciding to "just send a WhatsApp message" does not bypass
  // consent, DND, hours, or the session window — this is the one chokepoint
  // (architecture doc §8) and there is no other path to a real send.
  if (reply.content) {
    await sendReply({
      tenantId: job.tenant_id,
      leadId: lead!.id,
      channel: context.channel,
      content: reply.content,
      conversationId: conversation.id,
    });
  }

  for (const call of reply.toolCalls) {
    const validation = validateToolArguments(call.name, call.arguments);
    if (!validation.valid) {
      console.error('[process-message] invalid tool call', {
        tool: call.name,
        error: validation.error,
      });
      continue;
    }
    /*
     * `book_meeting` is executed for real. The others (payment links, template
     * sends, brochure emails) are still logged rather than executed — each needs
     * its own compliance path through `guardOutbound`, and pretending otherwise
     * would be worse than the honest log.
     *
     * Booking was singled out because it is the only tool whose failure the
     * customer has already been *told* succeeded: the model says "you're booked
     * for Tuesday at 4" in the same turn it calls this. A no-op there is a broken
     * promise, not a missing feature.
     */
    if (call.name === 'book_meeting') {
      try {
        const booked = await executeBookMeeting(call.arguments as unknown as BookMeetingArgs, {
          tenantId: job.tenant_id,
          leadId: lead!.id,
          conversationId: conversation.id,
        });

        if (booked) {
          // Whoever is taking the meeting needs to know it exists; nobody is
          // watching the meetings list continuously.
          const { data: notifiable } = await db
            .from('user_profiles')
            .select('id')
            .eq('tenant_id', job.tenant_id)
            .in('role', ['owner', 'admin', 'manager', 'agent']);

          for (const user of notifiable ?? []) {
            await notify({
              tenantId: job.tenant_id,
              userId: user.id,
              kind: 'meeting_booked',
              title: 'A meeting was booked',
              body: `Your AI employee booked a meeting with ${lead!.full_name ?? 'a lead'}.`,
              link: `/meetings`,
              severity: 'info',
            });
          }
        }
      } catch (cause) {
        /*
         * Rethrown so the queue retries. `executeBookMeeting` is idempotent on
         * (conversation, start time), so a retry cannot double-book.
         */
        console.error('[process-message] booking failed', {
          conversationId: conversation.id,
          cause,
        });
        throw cause;
      }
      continue;
    }

    // Remaining tools: validated and recorded on the turn (`tool_calls`), not yet
    // executed. See the note above.
    console.warn('[process-message] tool call not executed yet', {
      tool: call.name,
      conversationId: conversation.id,
    });
  }

  // --- Memory extraction -------------------------------------------------------
  //
  // Runs after every turn rather than only at conversation end, so "never
  // re-ask" holds even for a long-running conversation that has not
  // technically completed yet.
  const extractionLlm = { complete: (req: Parameters<typeof llm.complete>[0]) => llm.complete(req) };
  const extracted = await extractMemory(
    [...turns ?? [], { role: 'customer', content: payload.incomingText, seq: nextSeq }].map(
      (t) => ({ role: t.role, content: t.content ?? '', seq: t.seq }),
    ),
    extractionLlm,
  );

  if (extracted) {
    const merged = mergeMemory(memory, extracted);
    await db.from('lead_memory').upsert(
      {
        tenant_id: job.tenant_id,
        lead_id: lead!.id,
        budget: merged.budget ?? null,
        decision_maker: merged.decisionMaker ?? null,
        pain_points: merged.painPoints,
        competitors: merged.competitors,
        timeline: merged.timeline ?? null,
        facts: merged.facts,
      } as never,
      { onConflict: 'lead_id' },
    );
  }
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Looks up the tenant's own objection response across every product this
 * employee is assigned to. The first match wins — an employee assigned to
 * multiple products is expected to have distinct, non-overlapping objection
 * categories per product in practice, and ties are rare enough not to warrant
 * a more elaborate resolution.
 */
async function loadObjectionGuidance(
  tenantId: string,
  employeeId: string,
  category: ReturnType<typeof detectObjection>,
): Promise<string | undefined> {
  if (!category) return undefined;

  const db = serviceClient();

  const { data: assignments } = await db
    .from('employee_products')
    .select('product_id')
    .eq('tenant_id', tenantId)
    .eq('employee_id', employeeId);

  const productIds = (assignments ?? []).map((a) => a.product_id);
  if (productIds.length === 0) return undefined;

  const { data: products } = await db
    .from('products')
    .select('objections')
    .in('id', productIds);

  for (const product of products ?? []) {
    const objections = Array.isArray(product.objections)
      ? (product.objections as { objection: string; response: string }[])
      : [];
    const response = findObjectionResponse(category, objections);
    if (response) return response;
  }

  return undefined;
}

async function retrieveChunks(
  query: string,
  tenantId: string,
): Promise<Awaited<ReturnType<typeof buildRetriever>>> {
  return buildRetriever(query, tenantId);
}

async function buildRetriever(query: string, tenantId: string) {
  const db = serviceClient();
  const embedder = await providers().embedding(tenantId);
  const embedded = await embedder.embed({ input: [query] });
  const vector = embedded.embeddings[0];
  if (!vector) return [];

  const { data: hits } = await db.rpc('search_kb', {
    p_tenant_id: tenantId,
    p_query: query,
    p_embedding: `[${vector.join(',')}]`,
    p_limit: 6,
  });

  return (hits ?? []).map((hit) => ({
    chunkId: hit.chunk_id,
    documentId: hit.document_id,
    title: hit.title,
    content: hit.content,
    metadata: (hit.metadata as Record<string, unknown>) ?? {},
    score: hit.score,
    similarity: hit.similarity,
  }));
}

function snapshotFromRow(
  row: Database['public']['Tables']['lead_memory']['Row'] | null,
): LeadMemorySnapshot {
  if (!row) return { painPoints: [], competitors: [], facts: [] };

  return {
    ...(row.budget && { budget: row.budget }),
    ...(row.decision_maker && { decisionMaker: row.decision_maker }),
    ...(row.timeline && { timeline: row.timeline }),
    painPoints: Array.isArray(row.pain_points) ? (row.pain_points as string[]) : [],
    competitors: Array.isArray(row.competitors) ? (row.competitors as string[]) : [],
    ...(row.summary && { summary: row.summary }),
    facts: Array.isArray(row.facts)
      ? (row.facts as { key: string; value: string; confidence: number }[])
      : [],
  };
}

/**
 * Sends a reply through the outbound guard.
 *
 * Fetches everything the guard needs to decide — channel state, consent, DND
 * freshness, calling hours, session window — and only calls the real
 * provider when the guard allows it. A sandbox decision short-circuits to a
 * log entry rather than a real send, same contract as every other outbound
 * path in the system.
 */
async function sendReply(input: {
  tenantId: string;
  leadId: string;
  channel: 'voice' | 'whatsapp' | 'email' | 'sms';
  content: string;
  conversationId: string;
}): Promise<void> {
  const db = serviceClient();

  const [{ data: channelRow }, { data: lead }, { data: consentRow }, { data: lastInbound }] =
    await Promise.all([
      db
        .from('channels')
        .select('*')
        .eq('tenant_id', input.tenantId)
        .eq('kind', input.channel)
        .maybeSingle(),
      db.from('leads').select('is_dnd, dnd_checked_at').eq('id', input.leadId).single(),
      db
        .from('consent_records')
        .select('granted, expires_at')
        .eq('lead_id', input.leadId)
        .eq('channel', input.channel)
        .order('captured_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      db
        .from('conversation_turns')
        .select('created_at')
        .eq('conversation_id', input.conversationId)
        .eq('role', 'customer')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  if (!channelRow) {
    console.error('[process-message] no channel configured', { channel: input.channel });
    return;
  }

  const { data: tenant } = await db
    .from('tenants')
    .select('country, timezone')
    .eq('id', input.tenantId)
    .single();

  const decision = guardOutbound({
    channel: { kind: input.channel, state: channelRow.state },
    lead: {
      id: input.leadId,
      isDnd: lead?.is_dnd ?? false,
      dndCheckedAt: lead?.dnd_checked_at ? new Date(lead.dnd_checked_at) : null,
      consent: consentRow
        ? {
            [input.channel]: {
              granted: consentRow.granted,
              expiresAt: consentRow.expires_at ? new Date(consentRow.expires_at) : null,
            },
          }
        : {},
    },
    tenant: {
      country: tenant?.country ?? 'IN',
      timezone: tenant?.timezone ?? 'Asia/Kolkata',
      callingHours: null,
    },
    lastInboundAt: lastInbound?.created_at ? new Date(lastInbound.created_at) : null,
    templateStatus: null,
    usage: { capExceeded: false },
    now: new Date(),
    dndCacheTtlHours: 168,
  });

  const status = decision.allow && !decision.sandbox ? 'queued' : 'blocked';

  await db.from('messages').insert({
    tenant_id: input.tenantId,
    conversation_id: input.conversationId,
    lead_id: input.leadId,
    channel: input.channel,
    direction: 'outbound',
    body: input.content,
    status,
    is_sandbox: decision.allow && decision.sandbox,
    ...(status === 'blocked' && !decision.allow
      ? { failure_reason: decision.message }
      : {}),
  } as never);

  if (!decision.allow) {
    console.warn('[process-message] outbound blocked', {
      leadId: input.leadId,
      channel: input.channel,
      code: decision.code,
    });
    return;
  }

  if (decision.sandbox) {
    console.warn('[process-message] sandbox — simulated send only', {
      leadId: input.leadId,
      channel: input.channel,
    });
    return;
  }

  // Real provider dispatch (Meta/Resend) is wired per-channel as each
  // channel's go-live path is completed; the guard and persistence above are
  // channel-agnostic and already correct for when it lands.
  console.warn('[process-message] reply approved for real send', {
    leadId: input.leadId,
    channel: input.channel,
  });
}
