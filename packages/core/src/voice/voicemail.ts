/**
 * Voicemail detection (brief §7.6).
 *
 * Two independent signals, combined: transcript heuristics on whatever the
 * STT produces from the first few seconds of audio, and the absence of
 * turn-taking (a machine greeting is a monologue; a human answering
 * typically produces some acknowledgment or a question within a few
 * seconds). Neither signal alone is reliable enough — voicemail greetings
 * vary wildly, and a taciturn human answering "Hello?" and waiting looks
 * similar to early monologue.
 *
 * Getting this wrong costs a full pitch delivered to an answering machine
 * (brief: "don't waste a full pitch on an answering machine"), so detection
 * runs BEFORE the AI commits to its opening pitch — it gates whether the
 * conversation engine proceeds normally or switches to the short voicemail
 * message + hangup path.
 */

export interface VoicemailSignal {
  /** Transcript of the first few seconds of audio after the call connects. */
  earlyTranscript: string;
  /** Seconds elapsed since answer, when this transcript was captured. */
  elapsedSeconds: number;
  /** Whether a beep tone was detected in the audio (if the STT/DSP layer reports one). */
  beepDetected: boolean;
}

export interface VoicemailAssessment {
  isVoicemail: boolean;
  confidence: number;
  reason: string;
}

/**
 * Common voicemail greeting phrases across Indian telecom carriers and
 * generic voicemail systems. Deliberately broad — a false positive here
 * (treating a slow-talking human as a machine) costs one repeated greeting;
 * a false negative costs a full pitch to nobody.
 */
const VOICEMAIL_PHRASES = [
  /the (person|number) you (are|have) (trying to reach|dialed|called)/i,
  /is (not available|switched off|unreachable)/i,
  /please leave (a message|your message)/i,
  /after the (tone|beep)/i,
  /(record|recording) your message/i,
  /mailbox (is full|of)/i,
  /this call (is being|may be) recorded/i, // generic system message preamble
  /the number you dialed is currently/i,
  /^(hi|hello)[,.]?\s*(you'?ve reached|this is)/i, // personal voicemail greeting pattern
];

/**
 * A human answering typically produces one of these within the first few
 * seconds; a voicemail greeting is a monologue that does not.
 */
const HUMAN_RESPONSE_PATTERNS = [
  /^(hello|hi|hey)\??$/i,
  /^(yes|yeah|speaking)\??$/i,
  /who('?s| is) (this|calling)/i,
  /^(sorry,? )?(who|what)/i,
];

export function assessVoicemail(signal: VoicemailSignal): VoicemailAssessment {
  if (signal.beepDetected) {
    // The beep is the strongest single signal available — a live human call
    // never produces one, and every standard voicemail system does.
    return { isVoicemail: true, confidence: 0.95, reason: 'Beep tone detected' };
  }

  const text = signal.earlyTranscript.trim();
  if (!text) {
    return { isVoicemail: false, confidence: 0, reason: 'No transcript yet' };
  }

  for (const pattern of VOICEMAIL_PHRASES) {
    if (pattern.test(text)) {
      return { isVoicemail: true, confidence: 0.85, reason: `Matched voicemail phrasing: "${text.slice(0, 60)}"` };
    }
  }

  for (const pattern of HUMAN_RESPONSE_PATTERNS) {
    if (pattern.test(text)) {
      return { isVoicemail: false, confidence: 0.9, reason: 'Short human-style response detected' };
    }
  }

  // Long uninterrupted monologue with no turn-taking is voicemail-shaped even
  // without matching a specific phrase — most humans do not deliver a
  // 15-second unprompted speech immediately upon picking up, but many
  // voicemail greetings are exactly that length.
  const wordCount = text.split(/\s+/).length;
  if (signal.elapsedSeconds >= 4 && wordCount >= 15) {
    return {
      isVoicemail: true,
      confidence: 0.55,
      reason: `Long uninterrupted greeting (${wordCount} words in ${signal.elapsedSeconds}s) with no matched phrase`,
    };
  }

  return { isVoicemail: false, confidence: 0.5, reason: 'No voicemail signal found yet' };
}

/**
 * The message played when voicemail is detected — short, identifies the
 * caller, and does not pitch. A callback number or a promise to try again is
 * the entire content; a full sales pitch to an answering machine wastes the
 * only thing a voicemail message can accomplish, which is prompting a
 * callback.
 */
export function voicemailMessage(companyName: string, language = 'en'): string {
  const messages: Record<string, string> = {
    en: `Hi, this is ${companyName}. Sorry we missed you — we'll try again soon, or feel free to call us back.`,
    hi: `नमस्ते, यह ${companyName} से है। हम फिर से कोशिश करेंगे, या आप हमें वापस कॉल कर सकते हैं।`,
  };
  return messages[language] ?? messages.en!;
}
