import { describe, expect, it } from "vitest";
import { MIC_SAMPLE_RATE } from "@forge/platform";
import { cleanTranscript, concatChunks, createSpeechSession, resample } from "./stt.ts";

const seconds = (s: number) => new Float32Array(Math.round(s * MIC_SAMPLE_RATE)).fill(0.1);

describe("speech to text", () => {
  it("joins chunks and resamples 48 kHz to 16 kHz", () => {
    expect(concatChunks([new Float32Array([1, 2]), new Float32Array([3])])).toEqual(
      new Float32Array([1, 2, 3]),
    );
    expect(resample(new Float32Array(4800), 48000).length).toBe(1600);
    const same = new Float32Array(3);
    expect(resample(same, MIC_SAMPLE_RATE)).toBe(same);
  });

  it("drops bracketed noise and stock hallucinations", () => {
    expect(cleanTranscript("[BLANK_AUDIO]")).toBe("");
    expect(cleanTranscript(" Thank you. ")).toBe("");
    expect(cleanTranscript("(music) make a cat game")).toBe("make a cat game");
  });

  it("transcribes a press, and ignores a tap", async () => {
    const s = createSpeechSession({ transcribe: async () => " Make a cat platformer " });
    s.push(seconds(0.1));
    expect(await s.finish()).toEqual({ ok: false, reason: "too-short" });
    s.push(seconds(1));
    s.push(seconds(1));
    expect(await s.finish()).toEqual({ ok: true, text: "Make a cat platformer" });
  });

  it("reports nothing heard and failures without throwing", async () => {
    const quiet = createSpeechSession({ transcribe: async () => "[BLANK_AUDIO]" });
    quiet.push(seconds(1));
    expect(await quiet.finish()).toEqual({ ok: false, reason: "nothing-heard" });
    const broken = createSpeechSession({
      transcribe: async () => {
        throw new Error("model missing");
      },
    });
    broken.push(seconds(1));
    expect(await broken.finish()).toEqual({ ok: false, reason: "failed" });
  });

  it("never sends more than 30 seconds to the model", async () => {
    let got = 0;
    const s = createSpeechSession({
      transcribe: async (pcm) => ((got = pcm.length), "hello there"),
    });
    s.push(seconds(45));
    await s.finish();
    expect(got).toBe(30 * MIC_SAMPLE_RATE);
  });
});
