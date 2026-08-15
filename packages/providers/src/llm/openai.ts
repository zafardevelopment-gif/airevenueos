import OpenAI from 'openai';
import type {
  LlmProvider,
  LlmRequest,
  LlmResponse,
  LlmChunk,
  LlmCapabilities,
  ToolCall,
  EmbeddingProvider,
  EmbeddingRequest,
  EmbeddingResponse,
} from './types';
import { ProviderError } from './types';

/**
 * OpenAI adapter.
 *
 * The only file in the codebase that imports the OpenAI SDK. Everything above
 * it speaks the `LlmProvider` interface, so swapping to Anthropic or a local
 * model means writing a sibling of this file and changing a config row.
 */

const CAPABILITIES: Record<string, LlmCapabilities> = {
  'gpt-4o-mini': {
    toolCalls: true,
    streaming: true,
    jsonMode: true,
    maxContextTokens: 128_000,
    costPer1MInput: 0.15,
    costPer1MOutput: 0.6,
  },
  'gpt-4o': {
    toolCalls: true,
    streaming: true,
    jsonMode: true,
    maxContextTokens: 128_000,
    costPer1MInput: 2.5,
    costPer1MOutput: 10,
  },
};

const DEFAULT_MODEL = 'gpt-4o-mini';

/**
 * Translates SDK errors into the normalized shape.
 *
 * `context_length` is separated from `invalid_request` because it is
 * actionable in a way the others are not: the retrieval layer can respond by
 * shrinking the context and retrying, which no other error kind allows.
 */
function normalizeError(error: unknown, provider: string): ProviderError {
  if (error instanceof OpenAI.APIError) {
    // `headers` is loosely typed in the SDK; narrow before reading.
    const headers: unknown = error.headers;
    const retryAfterHeader =
      headers instanceof Headers
        ? headers.get('retry-after')
        : typeof headers === 'object' && headers !== null
          ? (headers as Record<string, unknown>)['retry-after']
          : undefined;

    const retryAfter =
      typeof retryAfterHeader === 'string' ? Number(retryAfterHeader) : undefined;

    if (error.status === 429) {
      return new ProviderError(
        'Rate limited by the model provider.',
        'rate_limit',
        provider,
        true,
        Number.isFinite(retryAfter) ? retryAfter : undefined,
      );
    }
    if (error.status === 401 || error.status === 403) {
      return new ProviderError('Provider credentials rejected.', 'auth', provider, false);
    }
    if (error.code === 'context_length_exceeded') {
      return new ProviderError(
        'The request exceeded the model context window.',
        'context_length',
        provider,
        false,
      );
    }
    if (error.code === 'content_filter') {
      return new ProviderError(
        'The provider blocked this content.',
        'content_filter',
        provider,
        false,
      );
    }
    if (error.status !== undefined && error.status >= 500) {
      return new ProviderError('The model provider is unavailable.', 'server_error', provider, true);
    }
    return new ProviderError(error.message, 'invalid_request', provider, false);
  }

  if (error instanceof Error && error.name === 'AbortError') {
    return new ProviderError('Request cancelled.', 'timeout', provider, false);
  }

  return new ProviderError('Unexpected provider failure.', 'server_error', provider, true);
}

export interface OpenAiLlmOptions {
  /**
   * Overrides the API base URL. Set this to route through an OpenAI-compatible
   * gateway such as OpenRouter (`https://openrouter.ai/api/v1`) instead of
   * OpenAI directly — the request/response shape is unchanged, so no other
   * code in this adapter needs to know which one is in use. `model` becomes
   * the gateway's model id (e.g. `openai/gpt-4o-mini` on OpenRouter).
   */
  baseURL?: string;
}

export class OpenAiLlmProvider implements LlmProvider {
  readonly name: string;
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(apiKey: string, model: string = DEFAULT_MODEL, options: OpenAiLlmOptions = {}) {
    this.client = new OpenAI({
      apiKey,
      maxRetries: 2,
      timeout: 30_000,
      ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    });
    this.model = model;
    this.name = options.baseURL ? 'openrouter' : 'openai';
  }

  get capabilities(): LlmCapabilities {
    // OpenRouter model ids are prefixed ("openai/gpt-4o-mini"); strip a known
    // vendor prefix before the lookup so routed and direct calls share the
    // same capability/cost table rather than always falling back to defaults.
    const bareModel = this.model.includes('/') ? this.model.split('/').pop()! : this.model;
    return CAPABILITIES[bareModel] ?? CAPABILITIES[DEFAULT_MODEL]!;
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    try {
      const response = await this.client.chat.completions.create(
        {
          model: request.model ?? this.model,
          messages: this.toSdkMessages(request),
          temperature: request.temperature ?? 0.7,
          max_tokens: request.maxTokens ?? 1024,
          ...(request.tools?.length
            ? {
                tools: request.tools.map((t) => ({
                  type: 'function' as const,
                  function: {
                    name: t.name,
                    description: t.description,
                    parameters: t.parameters,
                  },
                })),
              }
            : {}),
          ...(request.jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
        },
        request.signal ? { signal: request.signal } : {},
      );

      const choice = response.choices[0];
      if (!choice) {
        throw new ProviderError('Provider returned no choices.', 'server_error', this.name, true);
      }

      return {
        content: choice.message.content ?? '',
        toolCalls: this.parseToolCalls(choice.message.tool_calls),
        usage: {
          promptTokens: response.usage?.prompt_tokens ?? 0,
          completionTokens: response.usage?.completion_tokens ?? 0,
          ...(response.usage?.prompt_tokens_details?.cached_tokens !== undefined && {
            cachedTokens: response.usage.prompt_tokens_details.cached_tokens,
          }),
        },
        model: response.model,
        finishReason: this.mapFinishReason(choice.finish_reason),
      };
    } catch (error) {
      throw normalizeError(error, this.name);
    }
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmChunk> {
    try {
      const stream = await this.client.chat.completions.create(
        {
          model: request.model ?? this.model,
          messages: this.toSdkMessages(request),
          temperature: request.temperature ?? 0.7,
          max_tokens: request.maxTokens ?? 1024,
          stream: true,
          stream_options: { include_usage: true },
          ...(request.tools?.length
            ? {
                tools: request.tools.map((t) => ({
                  type: 'function' as const,
                  function: {
                    name: t.name,
                    description: t.description,
                    parameters: t.parameters,
                  },
                })),
              }
            : {}),
        },
        request.signal ? { signal: request.signal } : {},
      );

      // Tool calls stream in fragments — name in one chunk, arguments split
      // across several — so they are accumulated by index and emitted once
      // complete. Emitting partial JSON would be unparseable.
      const pending = new Map<number, { id: string; name: string; args: string }>();
      let usage = { promptTokens: 0, completionTokens: 0 };
      let finishReason: LlmResponse['finishReason'] = 'stop';

      for await (const chunk of stream) {
        if (chunk.usage) {
          usage = {
            promptTokens: chunk.usage.prompt_tokens,
            completionTokens: chunk.usage.completion_tokens,
          };
        }

        const choice = chunk.choices[0];
        if (!choice) continue;

        if (choice.delta.content) {
          yield { type: 'text', delta: choice.delta.content };
        }

        for (const call of choice.delta.tool_calls ?? []) {
          const entry = pending.get(call.index) ?? { id: '', name: '', args: '' };
          if (call.id) entry.id = call.id;
          if (call.function?.name) entry.name = call.function.name;
          if (call.function?.arguments) entry.args += call.function.arguments;
          pending.set(call.index, entry);
        }

        if (choice.finish_reason) {
          finishReason = this.mapFinishReason(choice.finish_reason);
        }
      }

      for (const entry of pending.values()) {
        if (!entry.name) continue;
        yield {
          type: 'tool_call',
          call: {
            id: entry.id,
            name: entry.name,
            arguments: this.safeParseArgs(entry.args),
          },
        };
      }

      yield { type: 'done', usage, finishReason };
    } catch (error) {
      throw normalizeError(error, this.name);
    }
  }

  private toSdkMessages(request: LlmRequest) {
    return request.messages.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool' as const,
          content: m.content,
          tool_call_id: m.toolCallId ?? '',
        };
      }
      return { role: m.role, content: m.content };
    });
  }

  private parseToolCalls(
    calls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[] | undefined,
  ): ToolCall[] {
    if (!calls) return [];
    return calls.flatMap((call) =>
      call.type === 'function'
        ? [
            {
              id: call.id,
              name: call.function.name,
              arguments: this.safeParseArgs(call.function.arguments),
            },
          ]
        : [],
    );
  }

  /**
   * Models occasionally emit malformed JSON in tool arguments. Returning an
   * empty object lets the tool executor reject it with a clear validation
   * error, which is far better than an unhandled parse throw mid-conversation.
   */
  private safeParseArgs(raw: string): Record<string, unknown> {
    if (!raw.trim()) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private mapFinishReason(reason: string | null): LlmResponse['finishReason'] {
    switch (reason) {
      case 'length':
        return 'length';
      case 'tool_calls':
      case 'function_call':
        return 'tool_calls';
      case 'content_filter':
        return 'content_filter';
      default:
        return 'stop';
    }
  }
}

/**
 * Embeddings adapter.
 *
 * `dimensions` must match the `vector(1536)` column in kb_chunks. A mismatch
 * fails at insert time with an opaque pgvector error, so it is asserted here.
 */
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'openai';
  readonly dimensions = 1536;
  readonly maxBatchSize = 100;
  readonly costPer1MTokens = 0.02;

  private readonly client: OpenAI;
  private readonly model = 'text-embedding-3-small';

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey, maxRetries: 3, timeout: 60_000 });
  }

  async embed(request: EmbeddingRequest): Promise<EmbeddingResponse> {
    if (request.input.length === 0) {
      return { embeddings: [], usage: { promptTokens: 0 }, model: this.model };
    }
    if (request.input.length > this.maxBatchSize) {
      throw new ProviderError(
        `Batch of ${request.input.length} exceeds the ${this.maxBatchSize} limit. Chunk the input first.`,
        'invalid_request',
        this.name,
        false,
      );
    }

    try {
      const response = await this.client.embeddings.create({
        model: request.model ?? this.model,
        input: request.input,
        dimensions: this.dimensions,
      });

      // The API documents order preservation, but a silent mismatch here would
      // attach every chunk's embedding to the wrong text — a corruption that
      // shows up much later as inexplicably poor retrieval.
      const sorted = [...response.data].sort((a, b) => a.index - b.index);

      return {
        embeddings: sorted.map((d) => d.embedding),
        usage: { promptTokens: response.usage.prompt_tokens },
        model: response.model,
      };
    } catch (error) {
      throw normalizeError(error, this.name);
    }
  }
}
