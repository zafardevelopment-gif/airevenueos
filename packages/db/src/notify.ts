import { serviceClient } from './internal/service-client';

/**
 * In-app notification creation.
 *
 * Writes go through the service role because a notification is often created
 * FOR a different user than the one whose action triggered it — an
 * escalation notifies the human agent, not the customer or the system that
 * detected the escalation — which `TenantScopedClient` cannot express (it
 * scopes by tenant, not by "on behalf of a specific other user"). There is no
 * client-facing insert policy on `notifications` for the same reason
 * `audit_logs` has none: a user should not be able to fabricate a
 * notification appearing to come from the system.
 */

export type NotificationKind =
  | 'escalation'
  | 'campaign_completed'
  | 'template_rejected'
  | 'channel_rejected'
  | 'dlt_rejected'
  | 'data_request_completed'
  /*
   * A meeting an AI employee booked, and a calendar sync that failed. Both are
   * time-critical in a way most notifications are not: nobody watches the
   * meetings list continuously, and a demo that never reached anyone's calendar
   * is a demo that gets missed.
   */
  | 'meeting_booked'
  | 'calendar_sync_failed';

export interface NotifyInput {
  tenantId: string;
  /** Omit to notify every user in the tenant (rare — most notifications are per-user). */
  userId?: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  link?: string;
  severity?: 'info' | 'warning' | 'critical';
}

export async function notify(input: NotifyInput): Promise<void> {
  try {
    const { error } = await serviceClient().from('notifications').insert({
      tenant_id: input.tenantId,
      user_id: input.userId ?? null,
      kind: input.kind,
      title: input.title,
      body: input.body ?? null,
      link: input.link ?? null,
      severity: input.severity ?? 'info',
    });

    if (error) {
      console.error('[notify] write failed', { kind: input.kind, error: error.message });
    }
  } catch (cause) {
    // A notification failing to send must never take down the action that
    // triggered it — same principle as the audit logger.
    console.error('[notify] write threw', { kind: input.kind, cause });
  }
}
