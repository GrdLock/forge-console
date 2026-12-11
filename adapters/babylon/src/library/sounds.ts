/**
 * Sounds and music from the built-in library, played with Web Audio. Files are fetched and
 * decoded before the game starts (`preload`); a sound that isn't loaded falls back to the
 * blip, so a game is never silent where something happened. Music loops with a short fade.
 */
import { libraryRefs } from "@forge/game-kit";
import { type SoundPlayer, createBlipSound } from "../audio.ts";
import { type LibraryManifest, type SoundEntry, fileUrl, libraryName } from "./manifest.ts";

export interface LibrarySoundPlayer extends SoundPlayer {
  /** Fetch and decode every sound and music loop a recipe (or list of refs) uses. */
  preload(recipeOrRefs: unknown): Promise<void>;
  /** Call from a user gesture: browsers start audio suspended. */
  resume(): void;
  /** 0 to 1. */
  setVolume(volume: number): void;
}

export interface LibrarySoundOptions {
  readonly baseUrl: string;
  readonly manifest: LibraryManifest;
  /** For tests. */
  readonly context?: () => AudioContext;
  readonly fetch?: typeof fetch;
  /** What plays for a sound that isn't loaded. */
  readonly fallback?: SoundPlayer;
}

const MUSIC_VOLUME = 0.35;
const FADE = 0.6;

export function createLibrarySound(options: LibrarySoundOptions): LibrarySoundPlayer {
  const fallback = options.fallback ?? createBlipSound();
  const doFetch = options.fetch ?? ((url: string) => fetch(url));
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let volume = 1;
  const buffers = new Map<string, AudioBuffer>();
  let music: { name: string; source: AudioBufferSourceNode; gain: GainNode } | null = null;

  const context = () => {
    if (!ctx) {
      ctx = options.context?.() ?? new AudioContext();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    }
    return ctx;
  };

  const entryOf = (name: string): SoundEntry | undefined =>
    options.manifest.sounds[name] ?? options.manifest.music[name];

  async function load(name: string): Promise<void> {
    if (buffers.has(name)) return;
    const entry = entryOf(name);
    if (!entry) return;
    try {
      const response = await doFetch(fileUrl(options.baseUrl, entry.file));
      if (!response.ok) return;
      const data = await response.arrayBuffer();
      buffers.set(name, await context().decodeAudioData(data));
    } catch {
      // A missing or broken file: the blip stands in.
    }
  }

  function stopMusic(): void {
    if (!music || !ctx) return;
    const { source, gain } = music;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + FADE);
    source.stop(now + FADE);
    music = null;
  }

  return {
    async preload(recipeOrRefs) {
      const names = libraryRefs(recipeOrRefs).map((r) => libraryName(r)!);
      await Promise.all(names.map(load));
    },
    resume() {
      if (ctx?.state === "suspended") void ctx.resume();
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, v));
      if (master) master.gain.value = volume;
    },
    play(sound) {
      const name = libraryName(sound);
      const buffer = name ? buffers.get(name) : undefined;
      if (!buffer || !name) {
        fallback.play(sound);
        return;
      }
      try {
        const c = context();
        if (c.state === "suspended") void c.resume();
        const source = c.createBufferSource();
        source.buffer = buffer;
        const gain = c.createGain();
        gain.gain.value = entryOf(name)?.volume ?? 1;
        source.connect(gain).connect(master!);
        source.start();
      } catch {
        // No audio device: games stay playable without sound.
      }
    },
    music(asset) {
      const name = asset ? libraryName(asset) : undefined;
      if (music && music.name === name) return;
      stopMusic();
      const buffer = name ? buffers.get(name) : undefined;
      if (!buffer || !name) return;
      try {
        const c = context();
        const source = c.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const gain = c.createGain();
        const target = MUSIC_VOLUME * (entryOf(name)?.volume ?? 1);
        gain.gain.setValueAtTime(0, c.currentTime);
        gain.gain.linearRampToValueAtTime(target, c.currentTime + FADE);
        source.connect(gain).connect(master!);
        source.start();
        music = { name, source, gain };
      } catch {
        music = null;
      }
    },
    dispose() {
      stopMusic();
      fallback.dispose();
      void ctx?.close();
      ctx = null;
      master = null;
    },
  };
}
