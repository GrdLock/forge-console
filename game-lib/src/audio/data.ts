/**
 * Sound as data (session 14b): `sfx.json` (short synthesised sounds) and `songs.json` (patterns
 * of notes for a fixed set of instruments). Numbers and fixed names only, so a made game gets
 * sounds of its own with no files and nothing to screen. `synth.ts` turns them into samples.
 */
import { z } from "zod";

export const WAVES = ["square", "triangle", "saw", "sine", "noise"] as const;
export const INSTRUMENTS = [
  "lead",
  "bass",
  "pad",
  "pluck",
  "kick",
  "snare",
  "hat",
  "noise",
] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

export const AUDIO_LIMITS = {
  sounds: 64,
  songs: 8,
  songSeconds: 180,
  patterns: 16,
  order: 96,
} as const;

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/);
const hz = z.number().min(20).max(8000);

export const sfxSchema = z.strictObject({
  wave: z.enum(WAVES),
  /** Pitch at the start, and where it slides to (Hz). */
  from: hz,
  to: hz.optional(),
  seconds: z.number().min(0.02).max(2),
  /** Seconds to fade in; the rest fades out. */
  attack: z.number().min(0).max(1).optional(),
  volume: z.number().min(0).max(1).optional(),
  /** Semitones up and down, and how many times a second. */
  vibrato: z
    .strictObject({ depth: z.number().min(0).max(12), rate: z.number().min(0.1).max(40) })
    .optional(),
  /** Semitone steps played one after another (a pick-up's little tune). */
  notes: z.array(z.number().min(-36).max(36)).min(1).max(12).optional(),
  /** How much noise is mixed in, and how muffled it is, 0 to 1. */
  noise: z.number().min(0).max(1).optional(),
  muffle: z.number().min(0).max(1).optional(),
});
export const sfxFileSchema = z
  .record(id, sfxSchema)
  .refine(
    (f) => Object.keys(f).length <= AUDIO_LIMITS.sounds,
    `at most ${AUDIO_LIMITS.sounds} sounds`,
  );

const pitch = z.number().int().min(-1).max(108);
const step = z.union([pitch, z.array(z.number().int().min(12).max(108)).min(1).max(4)]);
const track = z
  .array(step)
  .refine((t) => t.length === 16 || t.length === 32, "a track is 16 or 32 steps (four a beat)");

export const songSchema = z
  .strictObject({
    /** Beats a minute. */
    tempo: z.number().min(40).max(240),
    /**
     * Each pattern: instrument to its 16 or 32 steps, four a beat. 0 is silence, -1 holds the note
     * before, else a MIDI note (60 is middle C), or up to four at once; a drum is any number over 0.
     */
    patterns: z.record(id, z.partialRecord(z.enum(INSTRUMENTS), track)),
    /** The patterns in the order they play; the song then starts again. */
    order: z.array(id).min(1).max(AUDIO_LIMITS.order),
    /** How loud each instrument is, 0 to 1 (default 1). */
    mix: z.partialRecord(z.enum(INSTRUMENTS), z.number().min(0).max(1)).optional(),
  })
  .superRefine((s, ctx) => {
    const n = Object.keys(s.patterns).length;
    if (n > AUDIO_LIMITS.patterns)
      ctx.addIssue({ code: "custom", message: `at most ${AUDIO_LIMITS.patterns} patterns` });
    for (const [name, p] of Object.entries(s.patterns)) {
      const lengths = new Set(Object.values(p).map((t) => t?.length));
      if (lengths.size !== 1)
        ctx.addIssue({
          code: "custom",
          message: `pattern ${name}: give at least one track, all as long`,
        });
    }
    for (const o of s.order)
      if (!s.patterns[o]) ctx.addIssue({ code: "custom", message: `order names no pattern: ${o}` });
    if (songSeconds(s) > AUDIO_LIMITS.songSeconds)
      ctx.addIssue({ code: "custom", message: `a song is at most ${AUDIO_LIMITS.songSeconds} s` });
  });
export const songsFileSchema = z
  .record(id, songSchema)
  .refine(
    (f) => Object.keys(f).length <= AUDIO_LIMITS.songs,
    `at most ${AUDIO_LIMITS.songs} songs`,
  );

export type Sfx = z.infer<typeof sfxSchema>;
export type Step = number | readonly number[];
export interface Song {
  readonly tempo: number;
  readonly patterns: Readonly<
    Record<string, { readonly [I in Instrument]?: readonly Step[] | undefined }>
  >;
  readonly order: readonly string[];
  readonly mix?: { readonly [I in Instrument]?: number | undefined } | undefined;
}

const stepsOf = (s: Song, pattern: string): number =>
  Object.values(s.patterns[pattern] ?? {}).find((t) => t)?.length ?? 16;

/** How long a song is before it starts again. */
export function songSeconds(s: Song): number {
  return s.order.reduce((a, p) => a + stepsOf(s, p), 0) * (15 / s.tempo);
}
