import type { ToolDefinition } from '@arvo/providers';
import { HUMAN_TAKEOVER_INTENT_THRESHOLD } from '@arvo/config';

/**
 * Tools available to the AI employee.
 *
 * Every tool is compliance-gated at EXECUTION time by whatever calls the
 * executor, never at the point the model decides to invoke it — the model may
 * decide to send a WhatsApp message, and the outbound guard is what actually
 * refuses if, say, the 24-hour session window has closed. This module only
 * defines what the model may propose and validates its arguments; it never
 * sends anything itself.
 */

export const CONVERSATION_TOOLS: ToolDefinition[] = [
  {
    name: 'book_meeting',
    description:
      'Schedule a demo or call. Use only after the customer has agreed to a specific time, or agreed to be offered times.',
    parameters: {
      type: 'object',
      properties: {
        proposedTimes: {
          type: 'array',
          items: { type: 'string' },
          description: 'ISO 8601 datetimes, in the customer\'s stated timezone if known.',
        },
        durationMinutes: { type: 'number', default: 30 },
        notes: { type: 'string', description: 'What to cover — for the human who takes the meeting.' },
      },
      required: ['proposedTimes'],
    },
  },
  {
    name: 'send_whatsapp_template',
    description:
      'Send a WhatsApp message using an approved template. Use when the free-form reply window has closed, or to send something needing formal approval (a payment link, a brochure).',
    parameters: {
      type: 'object',
      properties: {
        templateName: { type: 'string' },
        variables: { type: 'array', items: { type: 'string' } },
      },
      required: ['templateName'],
    },
  },
  {
    name: 'send_email',
    description: 'Send a follow-up email — a brochure, pricing sheet, or meeting summary.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['subject', 'body'],
    },
  },
  {
    name: 'generate_payment_link',
    description: 'Create a payment link for a specific product and plan the customer agreed to buy.',
    parameters: {
      type: 'object',
      properties: {
        productId: { type: 'string' },
        planName: { type: 'string' },
      },
      required: ['productId', 'planName'],
    },
  },
  {
    name: 'escalate_to_human',
    description:
      'Hand off to a human colleague. Use when the customer explicitly asks for a person, when you cannot answer something important, when the customer sounds frustrated, or for an enterprise-scale enquiry.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'One sentence — why a human is needed now.' },
        summary: {
          type: 'string',
          description: 'A short handoff summary of the conversation so far, for the human taking over.',
        },
        urgent: { type: 'boolean', default: false },
      },
      required: ['reason', 'summary'],
    },
  },
  {
    name: 'schedule_followup',
    description: 'Set a reminder to follow up with this lead at a later time.',
    parameters: {
      type: 'object',
      properties: {
        followUpAt: { type: 'string', description: 'ISO 8601 datetime.' },
        reason: { type: 'string' },
      },
      required: ['followUpAt', 'reason'],
    },
  },
  {
    name: 'update_lead_field',
    description: 'Record a fact learned about the lead — budget, timeline, decision maker, or a custom field.',
    parameters: {
      type: 'object',
      properties: {
        field: { type: 'string' },
        value: { type: 'string' },
      },
      required: ['field', 'value'],
    },
  },
];

// ---------------------------------------------------------------------------
// Escalation trigger
// ---------------------------------------------------------------------------

export interface EscalationCheck {
  shouldEscalate: boolean;
  reason?: 'intent_threshold' | 'explicit_request' | 'frustration' | 'model_requested';
}

/**
 * Mechanical escalation triggers (brief §7.14), independent of whether the
 * model itself decided to call `escalate_to_human`.
 *
 * These exist as a backstop: a model that is having a good conversation has no
 * particular incentive to hand off a hot lead, but an intent score above the
 * threshold or an explicit "let me talk to a person" must escalate regardless
 * of what the model chooses to do with the tool.
 */
export function checkEscalationTriggers(input: {
  intentScore: number;
  customerMessage: string;
  sentiment?: string;
}): EscalationCheck {
  if (input.intentScore >= HUMAN_TAKEOVER_INTENT_THRESHOLD) {
    return { shouldEscalate: true, reason: 'intent_threshold' };
  }

  if (REQUEST_HUMAN_PATTERN.test(input.customerMessage)) {
    return { shouldEscalate: true, reason: 'explicit_request' };
  }

  if (input.sentiment === 'angry') {
    return { shouldEscalate: true, reason: 'frustration' };
  }

  return { shouldEscalate: false };
}

/**
 * "connect me with an agent" has a subject ("me") between the verb and
 * "with", unlike "speak to a person" — the optional `(\S+\s+)?` absorbs that
 * without matching across a whole sentence, since it is bounded to one word.
 */
const REQUEST_HUMAN_PATTERN =
  /\b(speak|talk|connect)\s+(\S+\s+)?(to|with)\s+(a\s+|an\s+)?(human|person|real\s+person|someone|agent|manager|representative)\b/i;

// ---------------------------------------------------------------------------
// Argument validation
// ---------------------------------------------------------------------------

export interface ToolValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates tool call arguments before execution.
 *
 * The model occasionally proposes a meeting with no time, or a payment link
 * with no product — this catches that before it reaches whatever executes the
 * tool (calendar API, payment provider), where a malformed call would either
 * throw an unhandled error mid-conversation or silently create bad data.
 */
export function validateToolArguments(
  toolName: string,
  args: Record<string, unknown>,
): ToolValidationResult {
  switch (toolName) {
    case 'book_meeting': {
      const times = args.proposedTimes;
      if (!Array.isArray(times) || times.length === 0) {
        return { valid: false, error: 'No meeting time was proposed.' };
      }
      if (!times.every((t) => typeof t === 'string' && !Number.isNaN(Date.parse(t)))) {
        return { valid: false, error: 'One or more proposed times are not valid dates.' };
      }
      return { valid: true };
    }

    case 'send_whatsapp_template':
      return typeof args.templateName === 'string' && args.templateName.trim()
        ? { valid: true }
        : { valid: false, error: 'No template name given.' };

    case 'send_email':
      return typeof args.subject === 'string' &&
        args.subject.trim() &&
        typeof args.body === 'string' &&
        args.body.trim()
        ? { valid: true }
        : { valid: false, error: 'Email is missing a subject or body.' };

    case 'generate_payment_link':
      return typeof args.productId === 'string' && args.productId.trim()
        ? { valid: true }
        : { valid: false, error: 'No product specified for the payment link.' };

    case 'escalate_to_human':
      return typeof args.reason === 'string' && args.reason.trim()
        ? { valid: true }
        : { valid: false, error: 'No escalation reason given.' };

    case 'schedule_followup': {
      const at = args.followUpAt;
      return typeof at === 'string' && !Number.isNaN(Date.parse(at))
        ? { valid: true }
        : { valid: false, error: 'No valid follow-up time given.' };
    }

    case 'update_lead_field':
      return typeof args.field === 'string' && args.field.trim()
        ? { valid: true }
        : { valid: false, error: 'No field name given.' };

    default:
      return { valid: false, error: `Unknown tool "${toolName}".` };
  }
}
