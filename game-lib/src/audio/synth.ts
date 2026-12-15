/**
 * Turns sound data into samples (session 14b): plain arithmetic, no browser, so it is tested in
 * Node and both adapters share it. A song's patterns are each made once and laid end to end, so
 * a three-minute song costs little more than its few different bars.
 */
import { type Instrument, type Sfx, type Song, type Step } from "./data.ts";

export const SYNTH_RATE = 22050;

/** Noise from a small seeded generator: the same sound every time. */
const noiseFrom = (seed: number): (() => number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 2147483648 - 1;
  };
};

const wave = (kind: Sfx["wave"], p: number, noise: () => number): number => {
  switch (kind) {
    case "square":
      return p < 0.5 ? 0.6 : -0.6;
    case "triangle":
      return 1 - 4 * Math.abs(p - 0.5);
    case "saw":
      return (2 * p - 1) * 0.7;
    case "sine":
      return Math.sin(p * Math.PI * 2);
    case "noise":
      return noise();
  }
};

export function renderSfx(s: Sfx, rate = SYNTH_RATE): Float32Array {
  const n = Math.max(1, Math.round(s.seconds * rate));
  const out = new Float32Array(n);
  const noise = noiseFrom(7919);
  const attack = Math.min(s.attack ?? 0.004, s.seconds * 0.5);
  const mix = s.noise ?? 0;
  const volume = (s.volume ?? 0.7) * 0.8;
  const slide = Math.log((s.to ?? s.from) / s.from);
  // muffled: a simple low-pass whose corner falls as `muffle` rises
  const k = 1 - Math.min(0.97, (s.muffle ?? 0) * 0.97);
  let phase = 0;
  let held = 0;
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const u = i / n;
    let f = s.from * Math.exp(slide * u);
    if (s.vibrato) f *= 2 ** ((s.vibrato.depth * Math.sin(t * s.vibrato.rate * Math.PI * 2)) / 12);
    if (s.notes)
      f *= 2 ** (s.notes[Math.min(s.notes.length - 1, Math.floor(u * s.notes.length))]! / 12);
    phase += f / rate;
    if (phase >= 1) {
      phase %= 1;
      held = noise();
    }
    // noise follows the pitch too: low is a rumble, high a hiss
    let v = s.wave === "noise" ? held : wave(s.wave, phase, noise);
    if (mix > 0 && s.wave !== "noise") v = v * (1 - mix) + noise() * mix;
    low += (v - low) * k;
    const env = t < attack ? t / attack : (1 - (t - attack) / (s.seconds - attack)) ** 1.6;
    out[i] = low * env * volume;
  }
  return out;
}

interface Voice {
  readonly tail: number;
  play(
    out: Float32Array,
    at: number,
    seconds: number,
    midi: number,
    vol: number,
    rate: number,
  ): void;
}

const tone = (
  shape: (p: number, t: number) => number,
  o: {
    attack: number;
    decay: number;
    sustain: number;
    release: number;
    level: number;
    detune?: number;
  },
): Voice => ({
  tail: o.release,
  play(out, at, seconds, midi, vol, rate) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    const n = Math.min(out.length - at, Math.round((seconds + o.release) * rate));
    const w = f / rate;
    const w2 = w * (1 + (o.detune ?? 0));
    let p = 0;
    let q = 0.37;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const body =
        t < o.attack
          ? t / o.attack
          : o.sustain + (1 - o.sustain) * Math.exp(-(t - o.attack) / o.decay);
      const env = t <= seconds ? body : body * Math.max(0, 1 - (t - seconds) / o.release);
      let v = shape(p, t);
      p += w;
      if (p >= 1) p -= 1;
      if (o.detune) {
        v = (v + shape(q, t)) * 0.5;
        q += w2;
        if (q >= 1) q -= 1;
      }
      out[at + i]! += v * env * o.level * vol;
    }
  },
});

const drum = (
  seconds: number,
  level: number,
  hit: (t: number, noise: () => number) => number,
): Voice => ({
  tail: seconds,
  play(out, at, _held, midi, vol, rate) {
    const noise = noiseFrom(104729 + midi);
    const n = Math.min(out.length - at, Math.round(seconds * rate));
    for (let i = 0; i < n; i++) out[at + i]! += hit(i / rate, noise) * level * vol;
  },
});

const tri = (p: number): number => 1 - 4 * Math.abs(p - 0.5);
const sin = (p: number): number => Math.sin(p * Math.PI * 2);

const VOICES: Readonly<Record<Instrument, Voice>> = {
  lead: tone((p) => (p < 0.25 ? 0.6 : -0.2) + tri(p) * 0.35, {
    attack: 0.008,
    decay: 0.25,
    sustain: 0.55,
    release: 0.08,
    level: 0.2,
  }),
  bass: tone((p) => tri(p) * 0.9 + (p < 0.5 ? 0.18 : -0.18), {
    attack: 0.006,
    decay: 0.3,
    sustain: 0.6,
    release: 0.05,
    level: 0.36,
  }),
  pad: tone((p) => sin(p) * 0.7 + tri(p) * 0.3, {
    attack: 0.12,
    decay: 0.8,
    sustain: 0.75,
    release: 0.35,
    level: 0.11,
    detune: 0.006,
  }),
  pluck: tone((p, t) => tri(p) * 0.6 + (2 * p - 1) * 0.4 * Math.exp(-t * 14), {
    attack: 0.003,
    decay: 0.16,
    sustain: 0.04,
    release: 0.12,
    level: 0.3,
  }),
  kick: drum(
    0.26,
    0.75,
    (t) => Math.sin(2 * Math.PI * (46 * t + 5.2 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 13),
  ),
  snare: drum(
    0.2,
    0.32,
    (t, noise) => (noise() * 0.8 + Math.sin(2 * Math.PI * 190 * t) * 0.5) * Math.exp(-t * 20),
  ),
  hat: drum(0.07, 0.14, (t, noise) => (noise() - noise()) * 0.6 * Math.exp(-t * 60)),
  noise: drum(0.5, 0.16, (t, noise) => noise() * Math.exp(-t * 7)),
};

const TAIL = 0.6;

/** One song as samples, exactly `songSeconds` long, so it loops with no gap. */
export function renderSong(song: Song, rate = SYNTH_RATE): Float32Array {
  const stepS = 15 / song.tempo;
  const made = new Map<string, { data: Float32Array; steps: number }>();
  const pattern = (name: string): { data: Float32Array; steps: number } => {
    const have = made.get(name);
    if (have) return have;
    const tracks = Object.entries(song.patterns[name] ?? {}) as [Instrument, readonly Step[]][];
    const steps = tracks[0]?.[1].length ?? 16;
    const data = new Float32Array(Math.ceil((steps * stepS + TAIL) * rate));
    for (const [inst, track] of tracks) {
      const vol = song.mix?.[inst] ?? 1;
      track.forEach((v, i) => {
        if (v === 0 || v === -1) return;
        let len = 1;
        while (track[i + len] === -1) len++;
        for (const midi of typeof v === "number" ? [v] : v)
          VOICES[inst].play(
            data,
            Math.round(i * stepS * rate),
            len * stepS * 0.96,
            midi,
            vol,
            rate,
          );
      });
    }
    const p = { data, steps };
    made.set(name, p);
    return p;
  };
  const total = song.order.reduce((a, name) => a + pattern(name).steps, 0);
  const n = Math.max(1, Math.round(total * stepS * rate));
  const out = new Float32Array(n);
  let at = 0;
  for (const name of song.order) {
    const p = pattern(name);
    const start = Math.round(at * stepS * rate);
    // the ring after the last bar is laid over the first, as it sounds when the song comes round
    for (let i = 0; i < p.data.length; i++) out[(start + i) % n]! += p.data[i]!;
    at += p.steps;
  }
  // kept inside the range without clicks, however many notes sound at once
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i]! * 1.1) * 0.8;
  return out;
}
