import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { providers, ExotelMediaSocket } from '@arvo/providers';
import { CallSession } from './call-session';
import { serviceClient } from './internal/service-client';

/**
 * Media plane entrypoint.
 *
 * Exotel connects TO this server's WSS endpoint (the `mediaStreamUrl` passed
 * to `placeCall` in the telephony provider) rather than the other way
 * around — see the note on `ExotelTelephonyProvider.attachMediaStream`.
 * This server's only job on connection is: read the call id Exotel embeds in
 * the stream's `start` event, look up which tenant/conversation it belongs
 * to, and hand off to a fresh `CallSession`.
 *
 * One process can host many concurrent `CallSession`s because each is
 * self-contained and holds no cross-call state (architecture doc §2) — this
 * is what lets the media plane scale horizontally by running more replicas
 * rather than needing call affinity or sharding logic here.
 */

const PORT = Number(process.env.PORT ?? 8080);

function assertEnv(): void {
  const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'OPENAI_API_KEY', 'DEEPGRAM_API_KEY', 'SARVAM_API_KEY'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

function main(): void {
  assertEnv();

  providers({
    platformDefaults: {
      openaiApiKey: process.env.OPENAI_API_KEY,
      openrouterApiKey: process.env.OPENROUTER_API_KEY,
    },
  });

  const httpServer = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('AI Revenue OS media plane\n');
  });

  const wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (ws: WebSocket) => {
    handleConnection(ws).catch((cause: unknown) => {
      console.error('[media] connection handler threw', cause);
      ws.close();
    });
  });

  httpServer.listen(PORT, () => {
    console.warn(`[media] listening on :${PORT}`);
  });

  installShutdownHandlers(httpServer);
}

/**
 * Waits for Exotel's `start` event to learn which call this socket belongs
 * to, resolves the conversation/tenant/employee context from the database,
 * and starts a `CallSession`.
 *
 * Everything before the `start` event is buffered by `ExotelMediaSocket`
 * itself (it only invokes the frame handler after `streamSid` is known), so
 * this function's only job is the one-time lookup and handoff.
 */
async function handleConnection(ws: WebSocket): Promise<void> {
  const media = new ExotelMediaSocket(ws);

  // The call's identity arrives via a custom parameter Exotel echoes back in
  // the `start` event — configured when the call is placed. We wait for the
  // very first frame delivery to know the socket is live, then read the
  // pending lookup that placeCall's caller registered.
  //
  // NOTE: this handshake path is exactly the part that needs confirming
  // against a live Exotel account — the custom-parameter mechanism and its
  // exact field name are per Exotel's Voicebot Applet docs and have not been
  // exercised against a real stream. See docs/PHASE-4-SUMMARY.md.
  const providerCallId = await waitForCallId(ws);
  if (!providerCallId) {
    console.error('[media] connection closed before call id was known');
    media.close();
    return;
  }

  const db = serviceClient();
  const { data: call } = await db
    .from('calls')
    .select('id, tenant_id, conversation_id')
    .eq('provider_call_id', providerCallId)
    .maybeSingle();

  if (!call?.conversation_id) {
    console.error('[media] no call record found for provider call id', { providerCallId });
    media.close();
    return;
  }

  const { data: conversation } = await db
    .from('conversations')
    .select('employee_id, lead_id')
    .eq('id', call.conversation_id)
    .single();

  if (!conversation?.employee_id || !conversation.lead_id) {
    media.close();
    return;
  }

  const { data: employee } = await db
    .from('ai_employees')
    .select('active_prompt_version_id, languages, voice_id')
    .eq('id', conversation.employee_id)
    .single();

  const { data: promptVersion } = employee?.active_prompt_version_id
    ? await db
        .from('prompt_versions')
        .select('system_prompt')
        .eq('id', employee.active_prompt_version_id)
        .single()
    : { data: null };

  const { data: tenant } = await db
    .from('tenants')
    .select('name')
    .eq('id', call.tenant_id)
    .single();

  if (!promptVersion || !employee) {
    media.close();
    return;
  }

  const resolver = providers();
  const [llm, stt, tts] = await Promise.all([
    resolver.llm(call.tenant_id),
    Promise.resolve(
      resolver.stt({
        deepgramApiKey: process.env.DEEPGRAM_API_KEY!,
        sarvamApiKey: process.env.SARVAM_API_KEY!,
      }),
    ),
    Promise.resolve(
      resolver.tts({
        deepgramApiKey: process.env.DEEPGRAM_API_KEY!,
        sarvamApiKey: process.env.SARVAM_API_KEY!,
      }),
    ),
  ]);

  const session = new CallSession({
    tenantId: call.tenant_id,
    conversationId: call.conversation_id,
    employeeId: conversation.employee_id,
    leadId: conversation.lead_id,
    systemPrompt: promptVersion.system_prompt,
    language: employee.languages[0] ?? 'en',
    media,
    stt,
    tts,
    llm,
    ttsVoiceId: employee.voice_id ?? 'default',
    companyName: tenant?.name ?? 'us',
  });

  await session.start();
}

/**
 * Resolves once the socket's first inbound frame arrives, carrying the
 * provider call id. Placeholder implementation: `ExotelMediaSocket` does not
 * currently surface the call id from the `start` event to callers (it only
 * tracks `streamSid` internally for outbound `clear`/`media` framing) — this
 * is a known integration gap to close during the Phase 4 spike, once the
 * exact `start` event payload is confirmed against a live stream.
 */
function waitForCallId(_ws: WebSocket): Promise<string | null> {
  // Returns null immediately in the current build. Wiring this requires
  // extending ExotelMediaSocket to expose the parsed `start` event's call
  // identifier (see apps/media/src/index.ts caller and
  // packages/providers/src/telephony/exotel.ts) — deferred pending the spike
  // rather than guessed at without a real payload to verify against.
  return Promise.resolve(null);
}

function installShutdownHandlers(httpServer: ReturnType<typeof createServer>): void {
  const shutdown = (signal: string) => {
    console.warn(`[media] received ${signal}, closing server`);
    httpServer.close(() => process.exit(0));
    // Force-exit if connections do not drain promptly — active calls are
    // dropped rather than left in limbo indefinitely during a deploy.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
