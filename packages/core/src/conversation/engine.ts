import type { LlmProvider, LlmMessage, ToolDefinition, ToolCall } from '@arvo/providers';
import {
  assessGrounding,
  buildGroundedPrompt,
  verifyClaims,
  fallbackResponse,
  type RetrievedChunk,
} from '../knowledge/retrieval';
import type { SentimentLabel } from '../intelligence/sentiment';
import { GROUNDING_CONFIDENCE_THRESHOLD } from '@arvo/config';

/**
 * The channel-agnostic conversation core.
 *
 * This is the single most consequential file in the codebase, per the
 * architecture doc: a `Turn` in, a `Reply` out, with no notion of voice,
 * WhatsApp, or email anywhere in this module. Channel adapters upstream
 * normalize inbound audio/text into a `Turn`; adapters downstream render a
 * `Reply` as speech, a WhatsApp message, or an email.
 *
 * Why this matters concretely: Phase 3 validates this exact engine over
 * WhatsApp, where a 3-second pause costs nothing, before Phase 4 wraps the
 * identical logic in a 1200ms voice latency budget. If channel concerns leaked
 * into this module, that sequencing would buy nothing — the risky code would
 * be reached for the first time under the tightest constraint instead of the
 * loosest one.
 */

export interface Turn {
  role: 'customer' | 'ai' | 'human_agent' | 'system';
  content: string;
}

export interface ConversationContext {
  tenantId: string;
  employeeId: string;
  leadId: string;
  channel: 'voice' | 'whatsapp' | 'email' | 'sms';
  systemPrompt: string;
  history: Turn[];
  /** The customer's message this turn is responding to. */
  incoming: string;
  memory: LeadMemorySnapshot;
  language: string;
}

export interface LeadMemorySnapshot {
  budget?: string;
  decisionMaker?: string;
  painPoints: string[];
  competitors: string[];
  timeline?: string;
  summary?: string;
  facts: { key: string; value: string; confidence: number }[];
}

export interface Reply {
  content: string;
  toolCalls: ToolCall[];
  grounded: boolean;
  groundingScore: number;
  unsupportedClaims: string[];
  retrievedChunkIds: string[];
  sentiment?: SentimentLabel;
  detectedObjection?: string;
  tokensIn: number;
  tokensOut: number;
}

/** Retrieval is injected — the engine does not know if it's pgvector or anything else. */
export type Retriever = (query: string, tenantId: string) => Promise<RetrievedChunk[]>;

export interface ProcessTurnOptions {
  llm: LlmProvider;
  retrieve: Retriever;
  tools?: ToolDefinition[];
  /** Runs after the LLM call so it can inspect the final reply text. */
  classifySentiment?: (text: string) => SentimentLabel | undefined;
  detectObjection?: (text: string) => string | undefined;
  groundingThreshold?: number;
}

/**
 * Processes one customer turn end-to-end: retrieve → assess grounding →
 * compose prompt → generate → verify claims → classify.
 *
 * Every step here has a corresponding guarantee documented in
 * `docs/architecture/01-system-architecture.md` §4.2: retrieval is tenant-
 * scoped by construction (the retriever closure captures `tenantId`),
 * grounding gates what the model may assert, and claim verification catches
 * the case where a "grounded" response still invents a specific figure.
 */
export async function processTurn(
  context: ConversationContext,
  options: ProcessTurnOptions,
): Promise<Reply> {
  const chunks = await options.retrieve(context.incoming, context.tenantId);
  const assessment = assessGrounding(chunks, options.groundingThreshold ?? GROUNDING_CONFIDENCE_THRESHOLD);

  const systemPrompt = composeSystemPrompt(context, assessment.grounded, assessment.chunks);

  const messages: LlmMessage[] = [
    { role: 'system', content: systemPrompt },
    ...context.history.map(toLlmMessage),
    { role: 'user', content: context.incoming },
  ];

  const response = await options.llm.complete({
    messages,
    ...(options.tools?.length ? { tools: options.tools } : {}),
    maxTokens: context.channel === 'voice' ? 250 : 500, // voice replies must stay short to fit the latency budget
    temperature: 0.6,
  });

  let content = response.content.trim();
  if (!content && response.toolCalls.length === 0) {
    content = fallbackResponse(context.language);
  }

  const claimCheck = verifyClaims(content, assessment.chunks);

  const sentiment = options.classifySentiment?.(context.incoming);
  const detectedObjection = options.detectObjection?.(context.incoming);

  return {
    content,
    toolCalls: response.toolCalls,
    grounded: assessment.grounded && claimCheck.passed,
    groundingScore: assessment.confidence,
    unsupportedClaims: claimCheck.unsupported,
    retrievedChunkIds: assessment.chunks.map((c) => c.chunkId),
    ...(sentiment !== undefined && { sentiment }),
    ...(detectedObjection !== undefined && { detectedObjection }),
    tokensIn: response.usage.promptTokens,
    tokensOut: response.usage.completionTokens,
  };
}

/**
 * Builds the system prompt for this turn: base instructions, grounding
 * constraint, and a memory recap.
 *
 * The memory recap is what makes "never re-ask a known answer" true in
 * practice — it is injected into every turn's prompt, not fetched
 * conditionally, so the model always has it available even for a question it
 * was not specifically asked to check memory for.
 */
function composeSystemPrompt(
  context: ConversationContext,
  grounded: boolean,
  chunks: RetrievedChunk[],
): string {
  const memoryBlock = formatMemory(context.memory);

  const base = memoryBlock
    ? `${context.systemPrompt}\n\n## What you already know about this person\n\nDo not ask again for anything listed here.\n\n${memoryBlock}`
    : context.systemPrompt;

  return buildGroundedPrompt({
    basePrompt: base,
    assessment: { grounded, confidence: 0, chunks, reason: grounded ? 'sufficient' : 'below_threshold' },
    language: context.language,
  });
}

function formatMemory(memory: LeadMemorySnapshot): string {
  const lines: string[] = [];

  if (memory.budget) lines.push(`- Budget: ${memory.budget}`);
  if (memory.decisionMaker) lines.push(`- Decision maker: ${memory.decisionMaker}`);
  if (memory.timeline) lines.push(`- Timeline: ${memory.timeline}`);
  if (memory.painPoints.length) lines.push(`- Pain points: ${memory.painPoints.join(', ')}`);
  if (memory.competitors.length) lines.push(`- Mentioned competitors: ${memory.competitors.join(', ')}`);
  if (memory.summary) lines.push(`- Summary of past conversations: ${memory.summary}`);

  for (const fact of memory.facts) {
    // Low-confidence facts are annotated rather than silently included — the
    // model should treat "the customer might be in Bangalore" differently
    // from a fact stated outright.
    lines.push(
      fact.confidence >= 0.8
        ? `- ${fact.key}: ${fact.value}`
        : `- ${fact.key} (uncertain): ${fact.value}`,
    );
  }

  return lines.join('\n');
}

function toLlmMessage(turn: Turn): LlmMessage {
  const role = turn.role === 'customer' ? 'user'
    : turn.role === 'ai' ? 'assistant'
    : turn.role === 'human_agent' ? 'assistant'
    : 'system';
  return { role, content: turn.content };
}
