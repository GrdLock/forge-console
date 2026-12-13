/**
 * Synthesises the adventure's small sounds and three ambience loops, and the shooter's sounds and
 * eight music loops (session 13b), into assets/library, so the library has nothing to download or
 * license: they are made for Forge (CC0). Deterministic: the shooter's part runs after the
 * adventure's, so the older files come out byte for byte the same.
 * Run: node scripts/make-sounds.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 22050;
const OUT = join(import.meta.dirname, "../assets/library");

let seed = 12345;
const rnd = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const noise = (): number => rnd() * 2 - 1;

function wav(samples: Float32Array, rate = RATE): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const k = peak > 0 ? Math.min(1, 0.9 / peak) : 1;
  samples.forEach((s, i) =>
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s * k)) * 32767), i * 2),
  );
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

type Gen = (t: number, i: number) => number;
function make(seconds: number, gen: Gen): Float32Array {
  const n = Math.floor(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = gen(i / RATE, i);
  return out;
}
const env = (t: number, dur: number, attack = 0.005): number =>
  t < attack ? t / attack : Math.max(0, 1 - (t - attack) / (dur - attack)) ** 2;
/** A one-pole low-pass over noise, remembering state per generator. */
function lowpass(a: number): (x: number) => number {
  let y = 0;
  return (x) => (y += a * (x - y));
}

const sounds: Record<string, Float32Array> = {
  swing: (() => {
    const lp = lowpass(0.25);
    return make(0.18, (t) => lp(noise()) * env(t, 0.18, 0.04) * (0.6 + 2 * t));
  })(),
  hit: (() => {
    const lp = lowpass(0.3);
    return make(
      0.16,
      (t) => (lp(noise()) * 0.7 + Math.sin(2 * Math.PI * 160 * t) * 0.6) * env(t, 0.16),
    );
  })(),
  blip: make(0.05, (t) => Math.sin(2 * Math.PI * 740 * t) * env(t, 0.05, 0.002) * 0.6),
  chime: make(
    0.9,
    (t) =>
      (Math.sin(2 * Math.PI * 880 * t) +
        0.5 * Math.sin(2 * Math.PI * 1320 * t) +
        0.25 * Math.sin(2 * Math.PI * 1760 * t)) *
      env(t, 0.9, 0.003) *
      0.5,
  ),
  door: (() => {
    const lp = lowpass(0.08);
    return make(
      0.4,
      (t) =>
        (lp(noise()) * 1.5 + Math.sin(2 * Math.PI * (90 - 30 * t) * t) * 0.8) * env(t, 0.4, 0.02),
    );
  })(),
  thud: make(0.22, (t) => Math.sin(2 * Math.PI * (90 - 120 * t) * t) * env(t, 0.22, 0.003)),
  splash: (() => {
    const lp = lowpass(0.5);
    return make(0.45, (t) => lp(noise()) * env(t, 0.45, 0.03) * (0.7 + 0.3 * Math.sin(40 * t)));
  })(),
  roll: (() => {
    const lp = lowpass(0.1);
    return make(
      0.35,
      (t) => lp(noise()) * 1.4 * Math.sin((Math.PI * t) / 0.35) * (0.7 + 0.3 * Math.sin(70 * t)),
    );
  })(),
  creak: make(0.5, (t) => {
    const f = 180 + 60 * Math.sin(9 * t) + 80 * t;
    return (
      (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t)) *
      Math.sin((Math.PI * t) / 0.5) *
      0.5
    );
  }),
};

/** Loops: all periodic over their length so they join without a click. */
const LOOP = 6;
function loop(f: (phase: number) => number): Float32Array {
  return make(LOOP, (t) => f(t / LOOP));
}
function noiseBed(cut: number, shape: (p: number) => number): Float32Array {
  const raw = make(LOOP, () => noise());
  // low-pass, then crossfade the end into the start so the loop is seamless
  const lp = lowpass(cut);
  const out = new Float32Array(raw.length);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < raw.length; i++) out[i] = lp(raw[i]!);
  const fade = Math.floor(RATE * 0.5);
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    out[raw.length - fade + i] = out[raw.length - fade + i]! * (1 - w) + out[i]! * w;
  }
  return out.map((v, i) => v * shape(i / raw.length));
}
const music: Record<string, Float32Array> = {
  "amb-sea": noiseBed(0.06, (p) => 0.6 + 0.4 * Math.sin(2 * Math.PI * p * 3)),
  "amb-wind": noiseBed(0.1, (p) => 0.5 + 0.5 * Math.sin(2 * Math.PI * p * 2 + 1) ** 2),
  "amb-cave": (() => {
    const bed = noiseBed(0.03, () => 0.5);
    const drone = loop(
      (p) =>
        Math.sin(2 * Math.PI * 55 * LOOP * p) * 0.25 +
        Math.sin(2 * Math.PI * 82.5 * LOOP * p) * 0.15,
    );
    // a slow drip every 1.5 s
    return bed.map((v, i) => {
      const t = (i / RATE) % 1.5;
      const drip = Math.sin(2 * Math.PI * 1500 * t) * Math.exp(-t * 40) * 0.2;
      return v + drone[i]! + drip;
    });
  })(),
};

for (const [name, s] of Object.entries(sounds))
  writeFileSync(join(OUT, "sounds", `${name}.wav`), wav(s));
for (const [name, s] of Object.entries(music))
  writeFileSync(join(OUT, "music", `${name}.wav`), wav(s));
console.log(`wrote ${Object.keys(sounds).length} sounds and ${Object.keys(music).length} loops`);

// ---- the shooter (session 13b) ------------------------------------------------------------------

const tone = (f: number, t: number): number => Math.sin(2 * Math.PI * f * t);
const square = (f: number, t: number, duty = 0.5): number => ((f * t) % 1 < duty ? 0.6 : -0.6);
const tri = (f: number, t: number): number => {
  const p = (f * t) % 1;
  return p < 0.5 ? 4 * p - 1 : 3 - 4 * p;
};

const shooterSounds: Record<string, Float32Array> = {
  // a soft "pew": a quick falling square, quiet, since it repeats a lot
  shot: make(0.07, (t) => square(1400 - 9000 * t, t, 0.25) * env(t, 0.07, 0.002) * 0.35),
  zap: make(
    0.22,
    (t) =>
      (square(900 + 600 * Math.sin(80 * t), t, 0.3) * 0.4 + tone(1800 - 3000 * t, t) * 0.3) *
      env(t, 0.22, 0.004),
  ),
  boom: (() => {
    const lp = lowpass(0.18);
    return make(
      0.45,
      (t) => (lp(noise()) * 1.6 + tone(70 - 40 * t, t) * 0.7) * env(t, 0.45, 0.003),
    );
  })(),
  "boom-big": (() => {
    const lp = lowpass(0.08);
    const lp2 = lowpass(0.4);
    return make(
      1.2,
      (t) =>
        (lp(noise()) * 2 + lp2(noise()) * 0.5 * Math.exp(-t * 6) + tone(48 - 20 * t, t) * 0.9) *
        env(t, 1.2, 0.004),
    );
  })(),
  bomb: (() => {
    const lp = lowpass(0.05);
    return make(1.0, (t) => {
      const sweep = t < 0.3 ? lp(noise()) * (t / 0.3) * 1.5 : 0;
      const blast =
        t >= 0.3 ? (lp(noise()) * 2.2 + tone(55, t) * 0.8) * env(t - 0.3, 0.7, 0.003) : 0;
      return sweep + blast;
    });
  })(),
  powerup: make(0.45, (t) => {
    const notes = [523, 659, 784, 1047];
    const i = Math.min(3, Math.floor(t / 0.09));
    return square(notes[i]!, t, 0.5) * 0.5 * env(t, 0.45, 0.004);
  }),
  medal: make(1.1, (t) => {
    let v = 0;
    [1568, 2093, 2637, 3136].forEach((f, i) => {
      const s = t - i * 0.08;
      if (s > 0) v += tone(f, s) * Math.exp(-s * 5) * 0.3;
    });
    return v;
  }),
  extend: make(1.0, (t) => {
    const seq = [523, 659, 784, 659, 784, 1047];
    const i = Math.min(5, Math.floor(t / 0.11));
    const s = t - i * 0.11;
    return (
      (square(seq[i]!, t, 0.5) * 0.4 + tri(seq[i]! / 2, t) * 0.3) *
      (i === 5 ? env(s, 0.45, 0.004) : env(s, 0.11, 0.004))
    );
  }),
  // a friendly two-tone siren for a boss: not scary, a "heads up"
  warn: make(1.4, (t) => {
    const f = Math.floor(t / 0.35) % 2 ? 660 : 880;
    return (
      (tri(f, t) * 0.5 + tone(f * 2, t) * 0.15) *
      (0.5 + 0.5 * Math.sin((Math.PI * (t % 0.35)) / 0.35))
    );
  }),
  graze: make(0.04, (t) => tone(2600, t) * env(t, 0.04, 0.001) * 0.4),
};
for (const [name, s] of Object.entries(shooterSounds))
  writeFileSync(join(OUT, "sounds", `${name}.wav`), wav(s));

/**
 * Chiptune loops: a square lead, a triangle bass, a pulse arpeggio and noise drums over a chord
 * loop. A seeded motif is built for two bars and varied (A A' B A''), so each tune has a hook.
 * Notes that ring past the end wrap round to the start, so the loop joins without a click.
 */
const MRATE = 16000;
interface Tune {
  bpm: number;
  root: number; // MIDI
  minor: boolean;
  prog: number[]; // scale degrees, one per bar (0-based)
  seed: number;
  lead: number; // duty
  drums: "march" | "skip" | "drive" | "soft";
  swing?: number;
}
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);

function tune(t: Tune): Float32Array {
  let s = t.seed;
  const r = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const scale = t.minor ? MINOR : MAJOR;
  const note = (deg: number, oct = 0): number => {
    const o = Math.floor(deg / 7);
    const d = ((deg % 7) + 7) % 7;
    return t.root + scale[d]! + 12 * (o + oct);
  };
  const beat = 60 / t.bpm;
  const bars = t.prog.length;
  const n = Math.round(bars * 4 * beat * MRATE);
  const out = new Float32Array(n);
  const add = (start: number, dur: number, gen: (u: number) => number): void => {
    const i0 = Math.round(start * MRATE);
    const len = Math.round(dur * MRATE);
    for (let i = 0; i < len; i++) out[(i0 + i) % n]! += gen(i / MRATE);
  };
  // the motif: eighth-note steps over two bars, as scale offsets from the chord root (or a rest)
  const motif: (number | null)[] = [];
  let pos = 2;
  for (let i = 0; i < 16; i++) {
    if (i % 2 === 1 && r() < 0.3) {
      motif.push(null);
      continue;
    }
    pos += r() < 0.5 ? (r() < 0.5 ? 1 : -1) : r() < 0.5 ? 2 : -2;
    pos = Math.max(-1, Math.min(7, pos));
    if (i % 4 === 0) pos = [0, 2, 4][Math.floor(r() * 3)]!;
    motif.push(pos);
  }
  const variant = (v: number): (number | null)[] =>
    motif.map((m, i) =>
      m === null
        ? null
        : v === 0
          ? m
          : v === 1 && i >= 12
            ? m + 2
            : v === 2
              ? i % 4 === 0
                ? m + 4
                : m + 1
              : m - (i >= 12 ? 2 : 0),
    );
  const plan = [0, 1, 2, 3];
  for (let bar = 0; bar < bars; bar++) {
    const chord = t.prog[bar]!;
    const t0 = bar * 4 * beat;
    // bass: root on the beats, fifth on the off-beats
    for (let b = 0; b < 4; b++) {
      const f = hz(note(chord + (b % 2 ? 4 : 0), -2));
      add(t0 + b * beat, beat * 0.9, (u) => tri(f, u) * 0.38 * env(u, beat * 0.9, 0.004));
    }
    // arpeggio: chord tones in sixteenths, soft pulse
    for (let k = 0; k < 16; k++) {
      const f = hz(note(chord + [0, 2, 4, 7][k % 4]!, 0));
      add(
        t0 + (k * beat) / 4,
        beat / 4,
        (u) => square(f, u, 0.125) * 0.07 * env(u, beat / 4, 0.002),
      );
    }
    // lead: two bars of the motif per phrase
    const phrase = variant(plan[Math.floor(bar / 2) % 4]!);
    for (let k = 0; k < 8; k++) {
      const m = phrase[(bar % 2) * 8 + k];
      if (m === null || m === undefined) continue;
      const f = hz(note(chord + m, 1));
      const st = t0 + (k * beat) / 2 + (k % 2 ? (t.swing ?? 0) * beat : 0);
      add(
        st,
        beat * 0.48,
        (u) =>
          square(f * (1 + 0.003 * Math.sin(30 * u)), u, t.lead) * 0.16 * env(u, beat * 0.48, 0.006),
      );
    }
    // drums
    for (let k = 0; k < 8; k++) {
      const at = t0 + (k * beat) / 2;
      const kick =
        t.drums === "drive"
          ? k % 2 === 0
          : t.drums === "march"
            ? k % 4 === 0 || k === 6
            : k % 4 === 0;
      const snare = t.drums === "soft" ? k === 4 : k % 4 === 2;
      if (kick) add(at, 0.15, (u) => tone(110 - 400 * u, u) * 0.5 * env(u, 0.15, 0.002));
      if (snare && t.drums !== "soft") add(at, 0.12, (u) => noise() * 0.22 * env(u, 0.12, 0.002));
      if (t.drums === "skip" || t.drums === "drive")
        add(at + beat / 4, 0.03, (u) => noise() * 0.07 * env(u, 0.03, 0.001));
      else add(at, 0.03, (u) => noise() * 0.06 * env(u, 0.03, 0.001));
    }
  }
  return out;
}

const shooterMusic: Record<string, Tune> = {
  "sky-title": {
    bpm: 112,
    root: 60,
    minor: false,
    prog: [0, 4, 5, 3, 0, 4, 3, 4],
    seed: 11,
    lead: 0.5,
    drums: "soft",
  },
  "sky-harbour": {
    bpm: 132,
    root: 62,
    minor: false,
    prog: [0, 3, 4, 0, 5, 3, 1, 4],
    seed: 21,
    lead: 0.25,
    drums: "skip",
    swing: 0.08,
  },
  "sky-canyon": {
    bpm: 144,
    root: 57,
    minor: true,
    prog: [0, 5, 6, 4, 0, 5, 3, 4],
    seed: 31,
    lead: 0.5,
    drums: "drive",
  },
  "sky-marsh": {
    bpm: 104,
    root: 55,
    minor: true,
    prog: [0, 3, 0, 4, 5, 3, 6, 4],
    seed: 41,
    lead: 0.125,
    drums: "soft",
  },
  "sky-frost": {
    bpm: 124,
    root: 64,
    minor: false,
    prog: [0, 5, 3, 4, 0, 5, 1, 4],
    seed: 51,
    lead: 0.25,
    drums: "skip",
  },
  "sky-gears": {
    bpm: 150,
    root: 52,
    minor: true,
    prog: [0, 0, 5, 6, 0, 0, 3, 4],
    seed: 61,
    lead: 0.5,
    drums: "march",
  },
  "sky-storm": {
    bpm: 156,
    root: 59,
    minor: true,
    prog: [0, 5, 3, 6, 0, 5, 4, 4],
    seed: 71,
    lead: 0.25,
    drums: "drive",
  },
  "sky-boss": {
    bpm: 160,
    root: 53,
    minor: true,
    prog: [0, 1, 0, 6, 0, 1, 4, 4],
    seed: 81,
    lead: 0.5,
    drums: "drive",
  },
};
for (const [name, t] of Object.entries(shooterMusic))
  writeFileSync(join(OUT, "music", `${name}.wav`), wav(tune(t), MRATE));
console.log(
  `wrote ${Object.keys(shooterSounds).length} shooter sounds and ${Object.keys(shooterMusic).length} loops`,
);
