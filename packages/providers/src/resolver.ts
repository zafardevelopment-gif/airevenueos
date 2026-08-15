import type { LlmProvider, EmbeddingProvider } from './llm/types';
import { OpenAiLlmProvider, OpenAiEmbeddingProvider } from './llm/openai';
import type { WhatsAppProvider } from './whatsapp/types';
import { MetaWhatsAppProvider } from './whatsapp/meta-cloud';
import type { EmailProvider } from './email/types';
import { ResendEmailProvider } from './email/resend';
import type { TelephonyProvider } from './telephony/types';
import { ExotelTelephonyProvider } from './telephony/exotel';
import type { SttProvider } from './stt/types';
import { DeepgramSttProvider } from './stt/deepgram';
import type { TtsProvider } from './tts/types';
import { SarvamTtsProvider } from './tts/sarvam';
import type { PaymentsProvider } from './payments/types';
import { RazorpayPaymentsProvider } from './payments/razorpay';
import { StripePaymentsProvider } from './payments/stripe';

/**
 * Provider resolution.
 *
 * Order: tenant override → plan default → platform default.
 *
 * A tenant may need a specific model for data-residency or compliance reasons,
 * or a plan may include a more capable one. Resolving that here — rather than
 * at each call site — means business logic asks for "the LLM for this tenant"
 * and never knows which vendor answered.
 *
 * Instances are cached per resolution key because constructing an SDK client
 * per request leaks sockets under load.
 */

export type ProviderCategory =
  | 'llm'
  | 'embedding'
  | 'stt'
  | 'tts'
  | 'telephony'
  | 'whatsapp'
  | 'email'
  | 'payments';

export interface ProviderConfig {
  category: ProviderCategory;
  provider: string;
  model?: string;
  config?: Record<string, unknown>;
  /** Resolved secret, already fetched from the vault by the caller. */
  apiKey?: string;
}

/**
 * Looks up a tenant's configured provider.
 *
 * Injected rather than imported so `packages/providers` stays free of a
 * database dependency — the same reason `packages/core` stays framework-free.
 */
export type ProviderConfigLoader = (
  tenantId: string,
  category: ProviderCategory,
) => Promise<ProviderConfig | null>;

interface ResolverOptions {
  loadConfig?: ProviderConfigLoader;
  platformDefaults: {
    /**
     * Explicitly `| undefined` rather than optional: callers pass the value
     * straight from env, where "not configured" is a legitimate state that
     * `buildLlm` handles with a clear error. Under `exactOptionalPropertyTypes`
     * an optional key would reject that.
     */
    openaiApiKey: string | undefined;
    /** Platform-wide fallback when a tenant has not configured its own key. */
    openrouterApiKey: string | undefined;
  };
}

/**
 * Per-tenant channel credentials, resolved by the caller from the vault
 * (`channels.secret_ref`) — the resolver never reads secrets itself, since
 * doing so would mean this package needs vault access alongside every other
 * concern it already has.
 */
export interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
}

export interface EmailCredentials {
  apiKey: string;
  webhookSecret: string;
}

export interface TelephonyCredentials {
  accountSid: string;
  apiKey: string;
  apiToken: string;
}

/** Deepgram and Sarvam are platform-wide accounts, not per-tenant. */
export interface VoicePipelineCredentials {
  deepgramApiKey: string;
  sarvamApiKey: string;
}

/** Razorpay/Stripe are platform-wide merchant accounts, not per-tenant. */
export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
}

export interface StripeCredentials {
  secretKey: string;
  webhookSigningSecret: string;
}

export class ProviderResolver {
  private readonly llmCache = new Map<string, LlmProvider>();
  private readonly embeddingCache = new Map<string, EmbeddingProvider>();

  constructor(private readonly options: ResolverOptions) {}

  async llm(tenantId?: string): Promise<LlmProvider> {
    const config = tenantId ? await this.load(tenantId, 'llm') : null;
    const provider = config?.provider ?? 'openai';
    const model = config?.model ?? 'gpt-4o-mini';
    const key = `${provider}:${model}`;

    const cached = this.llmCache.get(key);
    if (cached) return cached;

    const instance = this.buildLlm(provider, model, config?.apiKey);
    this.llmCache.set(key, instance);
    return instance;
  }

  async embedding(tenantId?: string): Promise<EmbeddingProvider> {
    const config = tenantId ? await this.load(tenantId, 'embedding') : null;
    const provider = config?.provider ?? 'openai';

    const cached = this.embeddingCache.get(provider);
    if (cached) return cached;

    const instance = this.buildEmbedding(provider, config?.apiKey);
    this.embeddingCache.set(provider, instance);
    return instance;
  }

  /**
   * WhatsApp and email are per-tenant credentials by nature — every tenant has
   * their own phone number and sending domain — so unlike LLM/embedding these
   * are never cached across tenants and always require explicit credentials
   * rather than falling back to a platform default.
   */
  whatsapp(credentials: WhatsAppCredentials): WhatsAppProvider {
    return new MetaWhatsAppProvider(
      credentials.phoneNumberId,
      credentials.accessToken,
      credentials.appSecret,
    );
  }

  email(credentials: EmailCredentials): EmailProvider {
    return new ResendEmailProvider(credentials.apiKey, credentials.webhookSecret);
  }

  /**
   * Voice pipeline providers.
   *
   * Constructed fresh per call rather than cached — each is bound to
   * per-tenant credentials (telephony) or holds no meaningful shared state
   * worth caching (STT/TTS sessions are per-call already), and caching an SDK
   * client keyed only by provider name here would silently mix tenants'
   * telephony credentials the way the LLM/embedding cache is explicitly
   * allowed to for shared platform accounts.
   */
  telephony(credentials: TelephonyCredentials): TelephonyProvider {
    return new ExotelTelephonyProvider(
      credentials.accountSid,
      credentials.apiKey,
      credentials.apiToken,
    );
  }

  stt(credentials: VoicePipelineCredentials): SttProvider {
    return new DeepgramSttProvider(credentials.deepgramApiKey);
  }

  tts(credentials: VoicePipelineCredentials): TtsProvider {
    return new SarvamTtsProvider(credentials.sarvamApiKey);
  }

  razorpay(credentials: RazorpayCredentials): PaymentsProvider {
    return new RazorpayPaymentsProvider(credentials.keyId, credentials.keySecret);
  }

  stripe(credentials: StripeCredentials): PaymentsProvider {
    return new StripePaymentsProvider(credentials.secretKey, credentials.webhookSigningSecret);
  }

  private async load(
    tenantId: string,
    category: ProviderCategory,
  ): Promise<ProviderConfig | null> {
    if (!this.options.loadConfig) return null;
    try {
      return await this.options.loadConfig(tenantId, category);
    } catch {
      // A config lookup failure must not take down the request — falling back
      // to the platform default keeps the AI answering, which is almost always
      // better than an error page.
      return null;
    }
  }

  private buildLlm(provider: string, model: string, apiKey?: string): LlmProvider {
    switch (provider) {
      case 'openai': {
        const key = apiKey ?? this.options.platformDefaults.openaiApiKey;
        if (!key) {
          throw new Error(
            'No OpenAI API key configured. Set OPENAI_API_KEY or add a tenant provider config.',
          );
        }
        return new OpenAiLlmProvider(key, model);
      }
      case 'openrouter': {
        // Same OpenAI-compatible request/response shape, routed through
        // OpenRouter's gateway instead of hitting OpenAI directly — this is
        // the same adapter class with a different base URL, not a new
        // provider implementation, since OpenRouter's API is OpenAI-compatible.
        const key = apiKey ?? this.options.platformDefaults.openrouterApiKey;
        if (!key) {
          throw new Error(
            'No OpenRouter API key configured. Set OPENROUTER_API_KEY or add a tenant provider config.',
          );
        }
        return new OpenAiLlmProvider(key, model, {
          baseURL: 'https://openrouter.ai/api/v1',
        });
      }
      default:
        // An unknown provider means a config row references an adapter that
        // does not exist. Failing loudly beats silently using the wrong model
        // — the tenant chose that provider for a reason.
        throw new Error(
          `Unknown LLM provider "${provider}". Add an adapter in packages/providers/src/llm/.`,
        );
    }
  }

  private buildEmbedding(provider: string, apiKey?: string): EmbeddingProvider {
    switch (provider) {
      case 'openai': {
        const key = apiKey ?? this.options.platformDefaults.openaiApiKey;
        if (!key) {
          throw new Error(
            'No OpenAI API key configured. Set OPENAI_API_KEY or add a tenant provider config.',
          );
        }
        return new OpenAiEmbeddingProvider(key);
      }
      default:
        throw new Error(
          `Unknown embedding provider "${provider}". Add an adapter in packages/providers/src/llm/.`,
        );
    }
  }
}

let singleton: ProviderResolver | undefined;

/**
 * Process-wide resolver.
 *
 * Deliberately not constructed at module load: reading env at import time
 * breaks in the edge runtime and makes tests awkward to configure.
 */
export function providers(options?: ResolverOptions): ProviderResolver {
  if (options) {
    singleton = new ProviderResolver(options);
  }
  if (!singleton) {
    throw new Error(
      'Provider resolver not initialised. Call providers({ platformDefaults }) during startup.',
    );
  }
  return singleton;
}
