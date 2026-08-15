/**
 * LLM provider interface.
 *
 * Two rules make this abstraction real rather than decorative:
 *
 *  1. No provider SDK type crosses this boundary. Business logic never sees an
 *     OpenAI or Anthropic type, so swapping providers touches one adapter file
 *     rather than every call site.
 *
 *  2. The interface is the INTERSECTION of provider capabilities, not the
 *     union. Provider-specific features are surfaced through `capabilities`,
 *     which callers must check — otherwise the abstraction silently breaks the
 *     first time someone swaps a provider that lacks a feature the code
 *     assumed was universal.
 */

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface LlmMessage {
  role: MessageRole;
  content: string;
  /** Set on `tool` messages to correlate with the call that requested them. */
  toolCallId?: string;
  name?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the tool's parameters. */
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmRequest {
  messages: LlmMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  /** Ask for a JSON object. Providers that cannot enforce it must still try. */
  jsonMode?: boolean;
  /** Aborts an in-flight request — essential for voice barge-in in Phase 4. */
  signal?: AbortSignal;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  /** Prompt-cache hits, where the provider reports them. Affects billing. */
  cachedTokens?: number;
}

export interface LlmResponse {
  content: string;
  toolCalls: ToolCall[];
  usage: LlmUsage;
  model: string;
  /** Why generation stopped. `length` means the answer was cut off. */
  finishReason: 'stop' | 'length' | 'tool_calls' | 'content_filter';
}

export type LlmChunk =
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'done'; usage: LlmUsage; finishReason: LlmResponse['finishReason'] };

export interface LlmCapabilities {
  toolCalls: boolean;
  streaming: boolean;
  jsonMode: boolean;
  maxContextTokens: number;
  /** Per million tokens, in USD. Drives the usage-metering pipeline. */
  costPer1MInput: number;
  costPer1MOutput: number;
}

export interface LlmProvider {
  readonly name: string;
  readonly capabilities: LlmCapabilities;

  complete(request: LlmRequest): Promise<LlmResponse>;

  /**
   * Streams a completion.
   *
   * Required for voice: the pipeline sends the first complete sentence to TTS
   * rather than waiting for the whole response, which is most of how the
   * 1200ms latency budget is met.
   */
  stream(request: LlmRequest): AsyncIterable<LlmChunk>;
}

// ---------------------------------------------------------------------------
// Embeddings
// ---------------------------------------------------------------------------

export interface EmbeddingRequest {
  input: string[];
  model?: string;
}

export interface EmbeddingResponse {
  /** Same order as the input array. */
  embeddings: number[][];
  usage: { promptTokens: number };
  model: string;
}

export interface EmbeddingProvider {
  readonly name: string;
  /** Must match the `vector(n)` column width in kb_chunks. */
  readonly dimensions: number;
  readonly maxBatchSize: number;
  readonly costPer1MTokens: number;

  embed(request: EmbeddingRequest): Promise<EmbeddingResponse>;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Normalized provider failure.
 *
 * Adapters translate vendor errors into these so business logic can decide
 * whether to retry, fail over, or surface a message — without knowing which
 * provider it was talking to. Raw vendor error text is never shown to a user:
 * it leaks internals and is written for developers, not customers.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly kind:
      | 'rate_limit'
      | 'auth'
      | 'invalid_request'
      | 'context_length'
      | 'content_filter'
      | 'timeout'
      | 'server_error',
    readonly provider: string,
    readonly retryable: boolean,
    /** Seconds to wait, when the provider tells us. */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
