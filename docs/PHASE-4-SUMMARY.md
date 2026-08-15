# Phase 4 — Voice Calling · Code Complete, Spike Outstanding

**Verification:** `typecheck` 9/9 packages · `lint` clean · `next build` 33 routes · **198 unit tests passing** (up from 143).

**This phase is not the same kind of "complete" as Phases 1–3.** The roadmap itself states the gate: *"do a 1-week spike before committing to the full phase — prove ≤1200ms p95 on a single hardcoded call path with real Exotel audio."* I have no Exotel/Deepgram/Sarvam credentials, so that spike has not run. Everything below is what could be built and verified without it — which is substantial, but it is not the same as a working phone call.

---

## What was built

### `packages/providers` — three new provider categories
`telephony/` (Exotel), `stt/` (Deepgram), `tts/` (Sarvam) — same interface-first pattern as every other provider, so a Twilio or a different STT vendor is a sibling adapter file, not a rewrite.

### `packages/core/src/voice` — the part that's actually proven, 55 new tests

| Module | Tests | What it does |
|---|---:|---|
| `turn-state` | 22 | The barge-in state machine — pure, no I/O, every transition tested |
| `voicemail` | 12 | Transcript heuristics + beep detection, tuned against invented but representative phrases |
| `latency` | 21 | Stage tracking + percentile math — **this is the exact function the spike will run** |

This is the one place I can say with confidence Phase 4 delivered something real: the barge-in logic, the voicemail decision, and the latency percentile calculation are all pure functions with no external dependency, fully exercised by tests, and correct as far as unit tests can prove.

### `apps/media` — the media plane skeleton
`CallSession` wires the turn-state machine, STT/TTS providers, and the *unmodified* Phase 3 `processTurn()` engine together. The WS server accepts Exotel's inbound stream connection and hands off to a session. This compiles, typechecks, and is structurally complete against Exotel's *published* API documentation.

---

## What "structurally complete against documentation" does NOT mean

It does not mean tested against a real call. Three things in this phase are explicitly unconfirmed, flagged in code comments at the point they matter, not buried:

1. **The Exotel media-stream handshake is a stub.** `apps/media/src/index.ts`'s `waitForCallId()` returns `null` unconditionally. Exotel's `start` event is supposed to carry a custom parameter identifying the call, but `ExotelMediaSocket` doesn't yet surface it to the caller — I did not want to guess at a field name I can't verify and ship it silently as if it worked. **No call can currently be routed to a `CallSession` until this is wired against a real stream payload.**

2. **Exotel's webhook signature scheme is a placeholder.** `ExotelTelephonyProvider.verifyWebhookSignature` computes a hash over `url + body + apiToken` as a reasonable guess, but Exotel's actual scheme varies by subscription tier and isn't consistently documented. Flagged inline with a `⚠️ UNCONFIRMED` comment.

3. **Nothing here has measured real latency.** The `LatencyTracker` and `buildLatencyReport` functions are exactly what the spike needs — run them against a handful of real calls and `report.p95` is the go/no-go number — but no real audio has passed through this pipeline.

---

## What the spike needs to do, concretely

1. Get Exotel, Deepgram, and Sarvam trial/sandbox credentials.
2. Wire the real `start` event payload into `ExotelMediaSocket` (confirm the field name Exotel uses for the custom call-identifying parameter).
3. Confirm the webhook signature scheme from the account's dashboard configuration.
4. Place ~10–20 real calls through the full `CallSession` pipeline.
5. Feed each turn's `LatencyTracker.finish().total` into `buildLatencyReport()`.
6. If `report.meetsTarget` is false, the bottleneck is visible per-turn (`result.bottleneck`) — that's the diagnostic the whole instrumentation module exists to produce.

If p95 comes in over 1200ms, per the roadmap: **replan before continuing**, not patch around it. The architecture doc's mitigations (sentence-level TTS streaming, regional media nodes, fallback to text channels) are the options to reach for.

---

## Other honest gaps

- **Recording and consent disclosure are schema-ready but not wired.** `calls.recording_consent_given` and `consent_disclosure_played` columns exist (Phase 3 migration); nothing in `CallSession` plays a disclosure message or triggers recording yet.
- **DTMF is not handled anywhere.** The Exotel interface declares `supportsDtmf: true` in capabilities but no code path consumes DTMF input.
- **The live calling console (screen 38) queries a snapshot, not a live subscription.** It will show real active calls the moment the media plane creates them, but does not auto-refresh — a Supabase Realtime subscription is the remaining piece, deferred since there's no live call traffic yet to justify building and testing it against.
- **Speculative retrieval on interim transcripts** (architecture doc §5, one of the two techniques that does "most of the work" on the latency budget) is noted in `CallSession` but not implemented — it needs its own cancellation-on-correction state that wasn't worth building before real latency numbers show whether it's actually necessary.

---

## Bugs the tests caught here

None in the tested modules — 55/55 new tests passed on first correct implementation, which itself is informative: the turn-state machine and voicemail heuristics were simple enough as *pure functions* to get right without a debugging cycle. That is not evidence the *integration* is correct; it's evidence the *logic* is sound, which is all pure-function tests can promise.

One real lint catch: `summarize()` in `latency.ts` used `Object.values().reduce()` in a way TypeScript couldn't type precisely, producing `any` silently. Rewrote as an explicit loop — same behavior, but the compiler can now actually verify it.

---

## What Phase 5 (Compliance) needs from here

Phase 5 is DLT registration, DND scrubbing UI, WhatsApp template lifecycle, and DPDP/GDPR tooling — none of it blocks on the voice spike. It can proceed in parallel with someone running the Exotel spike. The one dependency: the compliance centre's voice-channel readiness check (`app.channel_readiness` from Phase 2) already gates on DLT registration — that logic doesn't change regardless of when the spike happens.
