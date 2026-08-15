import { serviceClient } from '../../internal/service-client';

/**
 * Executes the `book_meeting` tool.
 *
 * Until now this tool was declared in `CONVERSATION_TOOLS` and validated in
 * `validateToolArguments`, but nothing ever executed it — `process-message`
 * logged "tool call ready for execution" and moved on. The practical effect was
 * that an AI employee could tell a customer "you're booked for Tuesday at 4" and
 * no meeting existed anywhere. That is worse than not offering to book at all,
 * because the customer believes they have a commitment.
 *
 * Writing the row is the whole job here. Getting it onto an external calendar is
 * a separate concern, handled by the `sync_calendar_event` job — the meeting is
 * real and visible in the app whether or not a calendar is connected, and a
 * Google outage must never lose a booking.
 */

export interface BookMeetingArgs {
  proposedTimes: string[];
  durationMinutes?: number;
  notes?: string;
}

export interface BookMeetingContext {
  tenantId: string;
  leadId: string;
  conversationId: string;
}

const DEFAULT_DURATION_MINUTES = 30;
const MAX_DURATION_MINUTES = 480;

export async function executeBookMeeting(
  args: BookMeetingArgs,
  context: BookMeetingContext,
): Promise<{ meetingId: string } | null> {
  const db = serviceClient();

  /*
   * The model may propose several times. It is instructed to call this tool only
   * once the customer has agreed to a specific time, so the first entry is the
   * agreed one — but times are sorted defensively, because a model that lists
   * options in conversational order ("Tuesday, or Wednesday if that's easier")
   * should not book Wednesday.
   */
  const times = args.proposedTimes
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  const startsAt = times[0];
  if (!startsAt) {
    console.error('[book-meeting] no valid time in proposedTimes', {
      conversationId: context.conversationId,
    });
    return null;
  }

  /*
   * Refuse a time in the past. A model working from a stale "today" — or a
   * customer saying "yesterday at 4" — otherwise produces a meeting nobody can
   * attend, and worse, one that Google will happily accept and immediately treat
   * as past.
   */
  if (startsAt.getTime() < Date.now() - 60_000) {
    console.error('[book-meeting] refusing to book a meeting in the past', {
      conversationId: context.conversationId,
      startsAt: startsAt.toISOString(),
    });
    return null;
  }

  const durationMinutes = clampDuration(args.durationMinutes);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

  const { data: lead } = await db
    .from('leads')
    .select('full_name, email, company')
    .eq('id', context.leadId)
    .eq('tenant_id', context.tenantId)
    .maybeSingle();

  const who = lead?.full_name ?? lead?.company ?? 'a new lead';

  /*
   * Idempotency. A job retried after a partial failure must not create a second
   * meeting for the same conversation and time. There is no natural unique
   * constraint to lean on (a lead legitimately books twice at different times),
   * so this checks for an existing row at the same instant on the same
   * conversation.
   */
  const { data: duplicate } = await db
    .from('meetings')
    .select('id')
    .eq('tenant_id', context.tenantId)
    .eq('conversation_id', context.conversationId)
    .eq('starts_at', startsAt.toISOString())
    .not('status', 'eq', 'cancelled')
    .maybeSingle();

  if (duplicate) {
    console.warn('[book-meeting] meeting already exists for this time, skipping', {
      meetingId: duplicate.id,
    });
    return { meetingId: duplicate.id };
  }

  const { data: meeting, error } = await db
    .from('meetings')
    .insert({
      tenant_id: context.tenantId,
      lead_id: context.leadId,
      conversation_id: context.conversationId,
      title: `Demo — ${who}`,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      attendees: lead?.email ? [{ email: lead.email, name: lead.full_name ?? null }] : [],
      status: 'scheduled',
      // What to cover, for whoever takes the meeting. Surfaced as the calendar
      // event description, which is the only place the human will actually look.
      notes: args.notes ?? null,
      // The sync job decides between 'synced' and 'skipped' depending on whether
      // a calendar is connected. Starting at 'pending' means an unconnected
      // tenant's meetings are picked up automatically the moment they connect.
      sync_status: 'pending',
    } as never)
    .select('id')
    .single();

  if (error || !meeting) {
    // Retryable: the conversation already told the customer they are booked, so
    // losing the row silently is the worst outcome. Let the queue retry.
    throw new Error(`Could not record the booked meeting: ${error?.message ?? 'no row returned'}`);
  }

  const { error: enqueueError } = await db.from('jobs').insert({
    tenant_id: context.tenantId,
    kind: 'sync_calendar_event',
    payload: { meetingId: meeting.id, action: 'create' },
  } as never);

  if (enqueueError) {
    /*
     * Not fatal. The meeting exists and is visible in the app; only the calendar
     * push is missing, and `sync_status` stays 'pending' so a sweep can pick it
     * up. Failing the whole job here would risk a duplicate meeting on retry.
     */
    console.error('[book-meeting] meeting saved but calendar sync could not be queued', {
      meetingId: meeting.id,
      error: enqueueError.message,
    });
  }

  return { meetingId: meeting.id };
}

/**
 * Bounds the duration the model asked for.
 *
 * A model that emits `durationMinutes: 0` or `1440` should not produce a
 * zero-length event or block out someone's entire day.
 */
function clampDuration(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_DURATION_MINUTES;
  }
  return Math.min(Math.round(value), MAX_DURATION_MINUTES);
}
