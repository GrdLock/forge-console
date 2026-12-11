/**
 * Speech to text for the talk button. Audio comes from the platform mic as 16 kHz float PCM and
 * is turned into text on this machine; it is never sent anywhere or saved.
 */
import { MIC_SAMPLE_RATE } from "@forge/platform";

export interface SpeechToText {
  transcribe(pcm: Float32Array): Promise<string>;
}

export const MIN_SPEECH_SECONDS = 0.4;
export const MAX_SPEECH_SECONDS = 30;

export type SpeechResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: "too-short" | "nothing-heard" | "failed" };

export function concatChunks(chunks: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Linear resample, used when the PC mic runs at 44.1 or 48 kHz. */
export function resample(pcm: Float32Array, from: number, to = MIC_SAMPLE_RATE): Float32Array {
  if (from === to) return pcm;
  const length = Math.floor((pcm.length * to) / from);
  const out = new Float32Array(length);
  const ratio = from / to;
  for (let i = 0; i < length; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    out[i] = (pcm[i0] ?? 0) * (1 - frac) + (pcm[Math.min(i0 + 1, pcm.length - 1)] ?? 0) * frac;
  }
  return out;
}

/** Whisper often "hears" these in silence or noise. They are not requests. */
const NOISE =
  /^[\s.,!?\-[\]()*♪]*(thank you\.?|thanks for watching\.?|you|bye\.?)?[\s.,!?\-[\]()*♪]*$/i;

export function cleanTranscript(text: string): string {
  const t = text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return NOISE.test(t) ? "" : t;
}

/** Collects one press of the talk button and turns it into text. */
export function createSpeechSession(stt: SpeechToText) {
  const chunks: Float32Array[] = [];
  return {
    push(pcm: Float32Array) {
      chunks.push(pcm);
    },
    async finish(): Promise<SpeechResult> {
      const pcm = concatChunks(chunks);
      chunks.length = 0;
      if (pcm.length < MIN_SPEECH_SECONDS * MIC_SAMPLE_RATE)
        return { ok: false, reason: "too-short" };
      try {
        const text = cleanTranscript(
          await stt.transcribe(pcm.subarray(0, MAX_SPEECH_SECONDS * MIC_SAMPLE_RATE)),
        );
        return text ? { ok: true, text } : { ok: false, reason: "nothing-heard" };
      } catch {
        return { ok: false, reason: "failed" };
      }
    },
  };
}
