/**
 * Sounds. There are no sound assets yet, so each sound id plays a short blip whose pitch
 * comes from its name: enough to hear that something happened. Music is not played yet.
 * `NO_SOUND` is silent (tests, and kid-mode quiet hours later).
 */
import { hash } from "./world/convert.ts";

export interface SoundPlayer {
  play(sound: string): void;
  music(asset: string | undefined): void;
  dispose(): void;
}

export const NO_SOUND: SoundPlayer = { play: () => {}, music: () => {}, dispose: () => {} };

export function createBlipSound(): SoundPlayer {
  let ctx: AudioContext | null = null;
  return {
    play(sound) {
      try {
        ctx ??= new AudioContext();
        if (ctx.state === "suspended") void ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = 330 + (hash(sound) % 12) * 55;
        const now = ctx.currentTime;
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      } catch {
        // No audio device: games stay playable without sound.
      }
    },
    music: () => {},
    dispose() {
      void ctx?.close();
      ctx = null;
    },
  };
}
