import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * Daily analytics rollup.
 *
 * Aggregates the previous day's activity into `analytics_daily` — one row per
 * tenant per dimension (overall, per-employee, per-campaign, per-source) —
 * so every analytics screen reads a small pre-aggregated table instead of
 * scanning `conversations`/`messages`/`calls`/`deals` directly. Same
 * reasoning as `usage_daily` (migration 0011): a dashboard querying raw event
 * tables gets slower as a tenant's history grows; a dashboard reading a daily
 * rollup does not.
 *
 * Runs once per day (enqueued by a scheduler, mirroring
 * campaign-scheduler.ts) for the PREVIOUS day only — not incrementally
 * updating today's row, since today is still accumulating and a "live" rollup
 * would need to be recomputed on every read anyway, defeating the purpose of
 * pre-aggregation.
 */

export interface AnalyticsRollupPayload {
  day: string; // YYYY-MM-DD, the day being rolled up
}

export const analyticsRollup: JobHandler = async (job) => {
  const payload = job.payload as unknown as AnalyticsRollupPayload;
  const db = serviceClient();

  const dayStart = new Date(`${payload.day}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 3_600_000);

  const [conversations, calls, messages, deals, meetings] = await Promise.all([
    db
      .from('conversations')
      .select('id, employee_id, campaign_id, channel, status, lead_id')
      .eq('tenant_id', job.tenant_id)
      .gte('started_at', dayStart.toISOString())
      .lt('started_at', dayEnd.toISOString()),
    db
      .from('calls')
      .select('conversation_id, status, billable_secs')
      .eq('tenant_id', job.tenant_id)
      .gte('created_at', dayStart.toISOString())
      .lt('created_at', dayEnd.toISOString()),
    db
      .from('messages')
      .select('channel, direction, conversation_id')
      .eq('tenant_id', job.tenant_id)
      .eq('direction', 'outbound')
      .gte('created_at', dayStart.toISOString())
      .lt('created_at', dayEnd.toISOString()),
    db
      .from('deals')
      .select('stage, value, won_at, lost_at, product_id, lead_id')
      .eq('tenant_id', job.tenant_id)
      .or(
        `and(won_at.gte.${dayStart.toISOString()},won_at.lt.${dayEnd.toISOString()}),` +
          `and(lost_at.gte.${dayStart.toISOString()},lost_at.lt.${dayEnd.toISOString()})`,
      ),
    db
      .from('meetings')
      .select('id')
      .eq('tenant_id', job.tenant_id)
      .gte('created_at', dayStart.toISOString())
      .lt('created_at', dayEnd.toISOString()),
  ]);

  // Grounding needs turns, not conversations — fetched separately to avoid an
  // unbounded join across a day's worth of conversations.
  const conversationIds = (conversations.data ?? []).map((c) => c.id);
  const { data: turns } =
    conversationIds.length > 0
      ? await db
          .from('conversation_turns')
          .select('conversation_id, role, was_grounded')
          .in('conversation_id', conversationIds)
          .eq('role', 'ai')
      : { data: [] };

  // Lead source, for the per-source breakdown — looked up once for every
  // lead referenced by either a conversation or a deal touched today.
  const leadIds = [
    ...new Set([
      ...(conversations.data ?? []).map((c) => c.lead_id).filter((id): id is string => Boolean(id)),
      ...(deals.data ?? []).map((d) => d.lead_id).filter((id): id is string => Boolean(id)),
    ]),
  ];
  const { data: leadRows } =
    leadIds.length > 0
      ? await db.from('leads').select('id, source').in('id', leadIds)
      : { data: [] };
  const sourceByLead = new Map((leadRows ?? []).map((l) => [l.id, l.source ?? 'unknown']));

  const groundedByConversation = new Map<string, { total: number; grounded: number }>();
  for (const turn of turns ?? []) {
    const entry = groundedByConversation.get(turn.conversation_id) ?? { total: 0, grounded: 0 };
    entry.total += 1;
    if (turn.was_grounded) entry.grounded += 1;
    groundedByConversation.set(turn.conversation_id, entry);
  }

  const buckets = new Map<string, ReturnType<typeof emptyBucket>>();

  function bucketFor(dimension: string, dimensionId: string) {
    const key = `${dimension}:${dimensionId}`;
    if (!buckets.has(key)) buckets.set(key, emptyBucket());
    return buckets.get(key)!;
  }

  for (const conv of conversations.data ?? []) {
    const grounding = groundedByConversation.get(conv.id);

    for (const [dimension, dimensionId] of dimensionsFor(conv, sourceByLead)) {
      const bucket = bucketFor(dimension, dimensionId);
      bucket.conversationsTotal += 1;
      if (grounding && grounding.total > 0) {
        bucket.conversationsGroundedTotal += grounding.total;
        bucket.conversationsGroundedCount += grounding.grounded;
      }
    }
  }

  const conversationById = new Map((conversations.data ?? []).map((c) => [c.id, c]));

  for (const call of calls.data ?? []) {
    const conv = call.conversation_id ? conversationById.get(call.conversation_id) : undefined;
    const dims = conv ? dimensionsFor(conv, sourceByLead) : [['overall', 'all'] as const];
    for (const [dimension, dimensionId] of dims) {
      const bucket = bucketFor(dimension, dimensionId);
      bucket.calls += 1;
      if (call.status === 'completed') {
        bucket.callsConnected += 1;
        bucket.callDurationSecs += call.billable_secs ?? 0;
      }
    }
  }

  for (const message of messages.data ?? []) {
    const conv = message.conversation_id ? conversationById.get(message.conversation_id) : undefined;
    const dims = conv ? dimensionsFor(conv, sourceByLead) : [['overall', 'all'] as const];
    for (const [dimension, dimensionId] of dims) {
      const bucket = bucketFor(dimension, dimensionId);
      if (message.channel === 'whatsapp') bucket.whatsappSent += 1;
      if (message.channel === 'email') bucket.emailsSent += 1;
    }
  }

  const overall = bucketFor('overall', 'all');
  overall.meetingsBooked = (meetings.data ?? []).length;

  for (const deal of deals.data ?? []) {
    const wonToday = deal.won_at && new Date(deal.won_at) >= dayStart && new Date(deal.won_at) < dayEnd;
    const lostToday = deal.lost_at && new Date(deal.lost_at) >= dayStart && new Date(deal.lost_at) < dayEnd;
    if (!wonToday && !lostToday) continue;

    const dims: [string, string][] = [['overall', 'all']];
    if (deal.product_id) dims.push(['product', deal.product_id]);
    const source = deal.lead_id ? sourceByLead.get(deal.lead_id) : undefined;
    if (source) dims.push(['source', source]);

    for (const [dimension, dimensionId] of dims) {
      const bucket = bucketFor(dimension, dimensionId);
      if (wonToday) {
        bucket.dealsWon += 1;
        bucket.dealsWonValue += deal.value ?? 0;
      }
      if (lostToday) bucket.dealsLost += 1;
    }
  }

  const rows = [...buckets.entries()].map(([key, bucket]) => {
    const [dimension, dimensionId] = key.split(':') as [string, string];
    return {
      tenant_id: job.tenant_id,
      day: payload.day,
      dimension,
      dimension_id: dimensionId,
      calls: bucket.calls,
      calls_connected: bucket.callsConnected,
      call_duration_secs: bucket.callDurationSecs,
      whatsapp_sent: bucket.whatsappSent,
      emails_sent: bucket.emailsSent,
      meetings_booked: bucket.meetingsBooked,
      deals_won: bucket.dealsWon,
      deals_won_value: bucket.dealsWonValue,
      deals_lost: bucket.dealsLost,
      conversations_total: bucket.conversationsTotal,
      // Ratio of grounded AI turns stored as a count out of total for this
      // dimension, so the read side can compute a rate across any date range
      // by summing both columns rather than averaging pre-computed rates
      // (averaging rates across days with different volumes is a classic and
      // silent source of a misleading dashboard number).
      conversations_grounded: bucket.conversationsGroundedCount,
    };
  });

  if (rows.length === 0) return;

  await db.from('analytics_daily').upsert(rows as never, { onConflict: 'tenant_id,day,dimension,dimension_id' });
};

function emptyBucket() {
  return {
    calls: 0,
    callsConnected: 0,
    callDurationSecs: 0,
    whatsappSent: 0,
    emailsSent: 0,
    meetingsBooked: 0,
    dealsWon: 0,
    dealsWonValue: 0,
    dealsLost: 0,
    conversationsTotal: 0,
    conversationsGroundedTotal: 0,
    conversationsGroundedCount: 0,
  };
}

interface ConversationDims {
  employee_id: string | null;
  campaign_id: string | null;
  channel: string;
  lead_id: string | null;
}

/** Every dimension a conversation contributes to — always 'overall', plus employee/campaign/source if set. */
function dimensionsFor(
  conv: ConversationDims,
  sourceByLead: Map<string, string>,
): [string, string][] {
  const dims: [string, string][] = [['overall', 'all']];
  if (conv.employee_id) dims.push(['employee', conv.employee_id]);
  if (conv.campaign_id) dims.push(['campaign', conv.campaign_id]);
  const source = conv.lead_id ? sourceByLead.get(conv.lead_id) : undefined;
  if (source) dims.push(['source', source]);
  return dims;
}
