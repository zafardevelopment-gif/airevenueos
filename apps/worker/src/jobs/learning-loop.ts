import {
  analyzeObjectionTrends,
  analyzeBestCallTimes,
  calculateGroundingRates,
  analyzeLostReasons,
  type ConversationOutcomeRecord,
  type CallOutcomeRecord,
  type TurnRecord,
} from '@arvo/core';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * Learning loop (brief §7.15).
 *
 * Runs the insights engine (packages/core/src/intelligence/insights.ts) over
 * a tenant's last 30 days of conversation data and writes the results as
 * `ai_insights` rows with `status = 'new'`. This job NEVER touches
 * `active_prompt_version_id` and never inserts an approved prompt_versions
 * row — every insight sits in the review queue (screen 47) until a human
 * accepts or dismisses it, per the human-approval gate already enforced by
 * `app.publish_prompt_version` (migration 0009).
 *
 * Enqueued periodically per tenant, same shape as the analytics rollup
 * scheduler — see analytics-scheduler.ts. Re-running this simply produces a
 * fresh batch of 'new' insights; it does not deduplicate against past runs,
 * since a human dismissing an insight once should not suppress the same
 * pattern from resurfacing if it is still happening weeks later.
 */

const LOOKBACK_DAYS = 30;
const MIN_CONVERSATIONS_TO_RUN = 20;

export const learningLoop: JobHandler = async (job) => {
  const db = serviceClient();

  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3_600_000).toISOString();

  const { data: conversations } = await db
    .from('conversations')
    .select('id, employee_id, outcome, started_at')
    .eq('tenant_id', job.tenant_id)
    .gte('started_at', since);

  if (!conversations || conversations.length < MIN_CONVERSATIONS_TO_RUN) {
    return; // Not enough signal yet — avoid insights built on a handful of conversations.
  }

  const conversationIds = conversations.map((c) => c.id);

  const { data: turns } = await db
    .from('conversation_turns')
    .select('conversation_id, role, sentiment, detected_objection, was_grounded')
    .in('conversation_id', conversationIds);

  const turnsByConversation = new Map<string, TurnRecord[]>();
  const turnsByEmployee = new Map<string, TurnRecord[]>();
  const employeeByConversation = new Map(
    conversations.map((c) => [c.id, c.employee_id] as const),
  );

  for (const turn of turns ?? []) {
    const record: TurnRecord = {
      role: turn.role,
      detectedObjection: turn.detected_objection,
      sentiment: turn.sentiment,
      wasGrounded: turn.was_grounded,
    };

    const list = turnsByConversation.get(turn.conversation_id) ?? [];
    list.push(record);
    turnsByConversation.set(turn.conversation_id, list);

    const employeeId = employeeByConversation.get(turn.conversation_id);
    if (employeeId) {
      const employeeList = turnsByEmployee.get(employeeId) ?? [];
      employeeList.push(record);
      turnsByEmployee.set(employeeId, employeeList);
    }
  }

  const conversationRecords: ConversationOutcomeRecord[] = conversations.map((c) => ({
    outcome: c.outcome,
    startedAt: new Date(c.started_at),
    turns: turnsByConversation.get(c.id) ?? [],
  }));

  const { data: calls } = await db
    .from('calls')
    .select('conversation_id, status, answered_at')
    .in('conversation_id', conversationIds);

  const callRecords: CallOutcomeRecord[] = (calls ?? [])
    .filter((c): c is typeof c & { answered_at: string } => Boolean(c.answered_at))
    .map((c) => ({
      startedAt: new Date(c.answered_at),
      connected: c.status === 'completed',
    }));

  const { data: lostDeals } = await db
    .from('deals')
    .select('lost_reason')
    .eq('tenant_id', job.tenant_id)
    .not('lost_at', 'is', null)
    .gte('lost_at', since);

  const insights: {
    kind: string;
    title: string;
    body: string;
    evidence: Record<string, unknown>;
    confidence: number;
  }[] = [];

  const objectionTrends = analyzeObjectionTrends(conversationRecords);
  for (const trend of objectionTrends.slice(0, 5)) {
    insights.push({
      kind: 'objection_trend',
      title: `"${trend.objection}" raised in ${trend.count} conversations`,
      body: `Conversations raising this objection ended without a win ${Math.round(trend.associatedLossRate * 100)}% of the time.`,
      evidence: { objection: trend.objection, count: trend.count, associatedLossRate: trend.associatedLossRate },
      confidence: Math.min(0.9, trend.count / 50),
    });
  }

  const bestCallTimes = analyzeBestCallTimes(callRecords);
  if (bestCallTimes.length > 0) {
    const best = bestCallTimes[0]!;
    insights.push({
      kind: 'best_call_time',
      title: `Best connect rate: ${DAY_NAMES[best.dayOfWeek]} at ${best.hourOfDay}:00`,
      body: `${Math.round(best.connectRate * 100)}% connect rate across ${best.attempts} attempts in this slot.`,
      evidence: { dayOfWeek: best.dayOfWeek, hourOfDay: best.hourOfDay, connectRate: best.connectRate, attempts: best.attempts },
      confidence: Math.min(0.9, best.attempts / 100),
    });
  }

  const groundingRates = calculateGroundingRates(turnsByEmployee);
  for (const rate of groundingRates.filter((r) => r.rate < 0.8)) {
    insights.push({
      kind: 'top_performing_response',
      title: `Grounding rate for employee below target`,
      body: `${Math.round(rate.rate * 100)}% of AI turns were grounded in verified knowledge (${rate.groundedTurns}/${rate.totalTurns}) — review this employee's knowledge base coverage.`,
      evidence: { employeeId: rate.employeeId, rate: rate.rate, totalTurns: rate.totalTurns },
      confidence: Math.min(0.9, rate.totalTurns / 50),
    });
  }

  const lostReasons = analyzeLostReasons((lostDeals ?? []).map((d) => ({ lostReason: d.lost_reason })));
  for (const reason of lostReasons.slice(0, 3)) {
    insights.push({
      kind: 'lost_reason',
      title: `"${reason.reason}" is a recurring lost-deal reason`,
      body: `${reason.count} lost deals (${Math.round(reason.share * 100)}% of deals with a recorded reason) cited this reason.`,
      evidence: { reason: reason.reason, count: reason.count, share: reason.share },
      confidence: Math.min(0.9, reason.count / 20),
    });
  }

  if (insights.length === 0) return;

  await db.from('ai_insights').insert(
    insights.map((insight) => ({
      tenant_id: job.tenant_id,
      kind: insight.kind as never,
      title: insight.title,
      body: insight.body,
      evidence: insight.evidence,
      confidence: insight.confidence,
    })) as never,
  );
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
