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

// ---- Sparkwing Squadron (session 13d): period sounds and music --------------------------------

/** A sawtooth, for engines and brass. */
const saw = (f: number, t: number): number => 2 * ((f * t) % 1) - 1;
function bandpass(lo: number, hi: number): (x: number) => number {
  const a = lowpass(hi);
  const b = lowpass(lo);
  return (x) => {
    const y = a(x);
    return y - b(y);
  };
}

const periodSounds: Record<string, Float32Array> = {
  // a radial engine passing: a low buzz rising then falling in pitch and loudness
  prop: (() => {
    const lp = lowpass(0.12);
    return make(1.6, (t) => {
      const k = t / 1.6;
      const f = 62 * (1.12 - 0.24 * k);
      const loud = Math.exp(-((k - 0.45) ** 2) / 0.06);
      return (lp(saw(f, t) + saw(f * 1.01, t) * 0.6) * 1.4 + lp(noise()) * 0.3) * loud * 0.8;
    });
  })(),
  // a short burst of machine-gun fire: four sharp cracks
  guns: (() => {
    const hp = bandpass(0.05, 0.7);
    return make(0.34, (t) => {
      let v = 0;
      for (let i = 0; i < 4; i++) {
        const s = t - i * 0.075;
        if (s >= 0)
          v += hp(noise()) * Math.exp(-s * 90) * 1.1 + tone(140, s) * Math.exp(-s * 60) * 0.4;
      }
      return v * 0.6 * env(t, 0.34, 0.001);
    });
  })(),
  // a cannon: one heavy thump with a crack on top
  cannon: (() => {
    const lp = lowpass(0.1);
    return make(
      0.45,
      (t) =>
        ((lp(noise()) * 1.4 + tone(90 - 60 * t, t) * 0.9) * Math.exp(-t * 11) +
          noise() * Math.exp(-t * 120) * 0.5) *
        env(t, 0.45, 0.001),
    );
  })(),
  // a rocket: a hiss that roars and goes
  rocket: (() => {
    const bp = bandpass(0.03, 0.35);
    return make(0.9, (t) => bp(noise()) * 1.8 * env(t, 0.9, 0.04) * (0.6 + 0.4 * Math.sin(t * 40)));
  })(),
  // flak: a dull crump far off, with an airy tail
  flak: (() => {
    const lp = lowpass(0.06);
    const lp2 = lowpass(0.25);
    return make(
      0.8,
      (t) =>
        (lp(noise()) * 1.8 + tone(55, t) * 0.4) * Math.exp(-t * 9) +
        lp2(noise()) * 0.25 * Math.exp(-t * 4),
    );
  })(),
  // a ship going up: a long, deep blast and the groan of steel
  "boom-ship": (() => {
    const lp = lowpass(0.04);
    const lp2 = lowpass(0.2);
    return make(2.4, (t) => {
      const blast =
        (lp(noise()) * 2.4 + lp2(noise()) * 0.6 * Math.exp(-t * 5) + tone(40 - 12 * t, t)) *
        Math.exp(-t * 1.6);
      const groan =
        t > 0.6 ? saw(70 + 12 * Math.sin(t * 3), t) * 0.12 * Math.exp(-(t - 0.6) * 1.5) : 0;
      return (blast + groan) * env(t, 2.4, 0.004);
    });
  })(),
  // a big splash: a rush of water up and falling back
  "splash-big": (() => {
    const lp = lowpass(0.3);
    const lp2 = lowpass(0.08);
    return make(
      1.3,
      (t) =>
        lp(noise()) * 1.2 * Math.exp(-t * 3) * Math.min(1, t * 30) +
        lp2(noise()) * 0.8 * Math.exp(-t * 6),
    );
  })(),
  // a short air-raid siren: rising, not falling
  siren: make(1.6, (t) => {
    const f = 260 + 360 * Math.min(1, t / 1.2);
    return (tri(f, t) * 0.5 + tone(f * 2, t) * 0.12) * env(t, 1.6, 0.08) * 0.7;
  }),
  // the radio: a click, a hiss and a squelch
  radio: (() => {
    const bp = bandpass(0.15, 0.6);
    return make(
      0.5,
      (t) =>
        (t < 0.01 ? 0.8 : 0) +
        bp(noise()) * 0.35 * env(t, 0.5, 0.02) +
        (t > 0.42 ? tone(1800, t) * 0.2 * env(t - 0.42, 0.08, 0.002) : 0),
    );
  })(),
};
for (const [name, s] of Object.entries(periodSounds))
  writeFileSync(join(OUT, "sounds", `${name}.wav`), wav(s));

/**
 * Sparkwing Squadron's score (session 13d, after the owner's playtest): driving arcade-shooter
 * tracks in a wartime spirit. Each has a written lead melody (an eight-bar theme, played again
 * with a brass harmony under it, or a full sixteen bars), bright brass on the lead with a fife an
 * octave up, a tuba bass pushing in eighths, oom-pah brass stabs on the off beats, strings on
 * some, and a pushing beat: a kick on every beat, the snare on two and four, eighth-note hats,
 * a snare fill every fourth bar and a crash at each half. Loops join without a click (notes that
 * ring past the end wrap round).
 */
interface Arcade {
  bpm: number;
  root: number;
  minor: boolean;
  /** Chord degree per bar; eight bars, played twice unless `b` is given. */
  prog: number[];
  /** Bars of `deg.len16` notes (`r` a rest), `|` between bars. */
  theme: string;
  /** A second eight bars (its own chords and melody) in place of the harmonised repeat. */
  b?: { prog: number[]; theme: string };
  strings: boolean;
  /** A galloping kick and toms (the boss). */
  gallop?: boolean;
}

type Note = { deg: number | null; len: number };
function parseTheme(theme: string): Note[][] {
  return theme.split("|").map((bar) => {
    const notes = bar
      .trim()
      .split(/\s+/)
      .map((tok) => {
        const [d, l] = tok.split(".");
        return { deg: d === "r" ? null : Number(d), len: Number(l) };
      });
    const sum = notes.reduce((a, n) => a + n.len, 0);
    if (sum !== 16) throw new Error(`a bar of ${sum} sixteenths: ${bar}`);
    return notes;
  });
}

function arcade(sc: Arcade, seedNo: number): Float32Array {
  let ns = seedNo;
  const nz = (): number => {
    ns = (Math.imul(ns, 1664525) + 1013904223) >>> 0;
    return (ns / 4294967296) * 2 - 1;
  };
  const scale = sc.minor ? MINOR : MAJOR;
  const midi = (deg: number, oct = 0): number => {
    const o = Math.floor(deg / 7);
    const d = ((deg % 7) + 7) % 7;
    return sc.root + scale[d]! + 12 * (o + oct);
  };
  const beat = 60 / sc.bpm;
  const six = beat / 4;
  const first = parseTheme(sc.theme);
  const second = sc.b ? parseTheme(sc.b.theme) : first;
  const progs = [...sc.prog, ...(sc.b ? sc.b.prog : sc.prog)];
  const bars = progs.length;
  const n = Math.round(bars * 4 * beat * MRATE);
  const out = new Float32Array(n);
  const add = (start: number, dur: number, gen: (u: number) => number): void => {
    const i0 = Math.round(start * MRATE);
    const len = Math.round(dur * MRATE);
    for (let i = 0; i < len; i++) out[(i0 + i) % n]! += gen(i / MRATE);
  };
  const lead = (f: number, dur: number, gain: number) => {
    const lp = lowpass(0.16);
    return (u: number) => {
      const vib = 1 + (u > 0.15 ? 0.006 * Math.sin(2 * Math.PI * 5.5 * u) : 0);
      const v = saw(f * vib, u) + saw(f * vib * 1.003, u) * 0.8 + tri(f * 2 * vib, u) * 0.25;
      const a = Math.min(1, u / 0.012) * Math.max(0, Math.min(1, (dur - u) / 0.03));
      const swell = 0.85 + 0.15 * Math.min(1, u / 0.12);
      return lp(v) * a * swell * gain;
    };
  };
  const fife = (f: number, dur: number) => (u: number) =>
    tri(f, u) * Math.min(1, u / 0.01) * Math.max(0, Math.min(1, (dur - u) / 0.02)) * 0.07;
  const brass = (f: number, dur: number, gain: number) => {
    const lp = lowpass(0.07);
    return (u: number) => {
      const v = saw(f, u) + saw(f * 1.005, u) + saw(f * 0.995, u) * 0.7;
      return lp(v) * Math.min(1, u / 0.02) * Math.max(0, Math.min(1, (dur - u) / 0.04)) * gain;
    };
  };
  const tuba = (f: number, dur: number) => {
    const lp = lowpass(0.045);
    return (u: number) =>
      (lp(saw(f, u)) * 0.8 + tone(f, u) * 0.6) *
      Math.min(1, u / 0.008) *
      Math.max(0, Math.min(1, (dur - u) / 0.03)) *
      0.34;
  };
  const strings = (f: number, dur: number) => {
    const lp = lowpass(0.03);
    return (u: number) => {
      const v = saw(f, u) + saw(f * 1.006, u) + saw(f * 0.994, u);
      return lp(v) * Math.min(1, u / 0.25) * Math.max(0, Math.min(1, (dur - u) / 0.3)) * 0.09;
    };
  };
  const kick = (u: number) => tone(52 + 90 * Math.exp(-u * 30), u) * Math.exp(-u * 11) * 0.62;
  const snare = (k: number) => (u: number) =>
    (nz() * 0.34 + tone(185, u) * 0.16) * Math.exp(-u * 24) * k;
  const hat = (k: number) => {
    let last = 0;
    return (u: number) => {
      const x = nz();
      const y = x - last;
      last = x;
      return y * Math.exp(-u * 70) * 0.07 * k;
    };
  };
  const crash = (u: number) => {
    const x = nz();
    return x * Math.exp(-u * 2.2) * 0.1;
  };
  const tom = (f: number) => (u: number) =>
    tone(f * (1 + 0.5 * Math.exp(-u * 20)), u) * Math.exp(-u * 9) * 0.35;

  for (let bar = 0; bar < bars; bar++) {
    const chord = progs[bar]!;
    const t0 = bar * 4 * beat;
    const half = bar >= 8;
    const harmonise = half && !sc.b;
    // the melody: lead brass, with the fife an octave up and, the second time, a harmony
    const notes = (half ? second : first)[bar % 8]!;
    let at = 0;
    for (const nt of notes) {
      if (nt.deg !== null) {
        const dur = nt.len * six * (nt.len >= 4 ? 0.94 : 0.8);
        const f = hz(midi(nt.deg, 1));
        add(t0 + at * six, dur + 0.05, lead(f, dur, 0.3));
        add(t0 + at * six, dur, fife(f * 2, dur));
        if (harmonise) add(t0 + at * six, dur, brass(hz(midi(nt.deg - 2, 1)), dur, 0.17));
      }
      at += nt.len;
    }
    // tuba: the root on the beat, the fifth or the octave on the off beat
    for (let k = 0; k < 8; k++) {
      const deg = k % 2 === 0 ? chord : chord + (k % 4 === 1 ? 4 : 7);
      const f = hz(midi(deg, -1));
      add(t0 + k * 2 * six, 2 * six * 0.85, tuba(f, 2 * six * 0.85));
    }
    // oom-pah stabs on beats two and four
    for (const k of [1, 3])
      for (const d of [0, 2, 4])
        add(t0 + k * beat, beat * 0.42, brass(hz(midi(chord + d, 0)), beat * 0.42, 0.075));
    if (sc.strings)
      for (const d of [0, 2, 4])
        add(t0, 4 * beat + 0.2, strings(hz(midi(chord + d, 0)), 4 * beat + 0.2));
    // drums
    for (let k = 0; k < 4; k++) add(t0 + k * beat, 0.35, kick);
    if (sc.gallop)
      for (let k = 0; k < 4; k++) {
        add(t0 + k * beat + 3 * six, 0.2, (u) => kick(u) * 0.6);
        if (bar % 2 === 1 && k >= 2) {
          add(t0 + k * beat + six, 0.25, tom(140));
          add(t0 + k * beat + 2 * six, 0.25, tom(110));
        }
      }
    const fill = bar % 4 === 3;
    for (let k = 0; k < 16; k++) {
      const t = t0 + k * six;
      if (fill && k >= 12) add(t, 0.16, snare(0.55 + (k - 12) * 0.12));
      else if (k === 4 || k === 12) add(t, 0.2, snare(1));
      if (k % 2 === 0) add(t, 0.06, hat(k % 4 === 2 ? 1.2 : 0.8));
      else if (sc.bpm >= 160) add(t, 0.04, hat(0.45));
    }
    if (bar % 8 === 0) add(t0, 1.6, crash);
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.9) for (let i = 0; i < n; i++) out[i]! *= 0.9 / peak;
  return out;
}

const periodMusic: Record<string, Arcade> = {
  // the title: a broad anthem
  "ww-title": {
    bpm: 132,
    root: 55,
    minor: false,
    prog: [0, 3, 4, 0, 5, 3, 1, 4],
    theme:
      "4.6 2.2 4.4 7.4 | 8.6 7.2 5.4 3.4 | 4.4 6.4 8.4 11.4 | 9.12 r.4 | " +
      "9.6 7.2 5.4 9.4 | 10.6 8.2 7.4 5.4 | 8.4 7.4 5.4 3.4 | 4.8 6.4 r.4",
    strings: true,
  },
  // Gull Point: a bright, heroic march, sixteen bars
  "ww-coast": {
    bpm: 152,
    root: 58,
    minor: false,
    prog: [0, 0, 3, 4, 0, 5, 3, 4],
    theme:
      "4.3 4.1 7.4 6.2 4.2 2.4 | 4.6 2.2 4.4 0.4 | 5.3 5.1 7.4 5.2 3.2 5.4 | 4.4 6.4 8.6 7.2 | " +
      "7.3 7.1 9.4 7.2 4.2 2.4 | 5.6 4.2 5.4 7.4 | 8.3 7.1 5.4 3.2 5.2 7.4 | 6.4 4.2 6.2 4.8",
    b: {
      prog: [3, 3, 0, 0, 1, 1, 4, 4],
      theme:
        "3.2 5.2 7.4 7.2 8.2 7.4 | 5.8 r.4 5.2 6.2 | 7.4 9.4 11.6 9.2 | 7.12 r.2 7.1 8.1 | " +
        "8.3 8.1 10.4 8.2 5.2 1.4 | 5.6 3.2 5.4 8.4 | 11.4 10.2 8.2 6.4 4.4 | 6.2 8.2 6.2 4.2 1.4 4.4",
    },
    strings: false,
  },
  // Kessel Fjord: minor and driving, low walls closing in
  "ww-fjord": {
    bpm: 156,
    root: 52,
    minor: true,
    prog: [0, 5, 2, 6, 0, 5, 3, 4],
    theme:
      "4.3 4.1 4.2 2.2 4.4 7.4 | 7.6 5.2 7.4 9.4 | 9.3 8.1 6.4 4.4 6.4 | 8.4 6.2 8.2 10.8 | " +
      "11.3 11.1 9.2 7.2 9.4 7.4 | 7.3 5.1 7.4 9.2 7.2 5.4 | 7.4 5.4 3.4 5.4 | 4.4 6.4 8.6 7.2",
    strings: true,
  },
  // Saltreed Delta: tense, staccato, a field march in the rain
  "ww-delta": {
    bpm: 150,
    root: 57,
    minor: true,
    prog: [0, 3, 0, 4, 5, 3, 4, 0],
    theme:
      "4.2 r.1 4.1 4.2 2.2 4.2 7.2 4.4 | 5.2 r.1 5.1 5.2 3.2 5.2 7.2 5.4 | 7.4 6.2 4.2 2.4 4.4 | " +
      "6.6 4.2 8.8 | 9.3 9.1 7.4 5.4 7.4 | 8.3 7.1 5.4 3.4 5.4 | 6.2 8.2 6.2 4.2 6.4 4.4 | 4.4 2.4 0.8",
    strings: false,
  },
  // Rimefast Shelf: quick and cold, high strings under the brass
  "ww-ice": {
    bpm: 158,
    root: 50,
    minor: true,
    prog: [0, 6, 5, 6, 0, 6, 3, 4],
    theme:
      "7.2 4.2 7.2 9.2 11.4 9.4 | 10.2 8.2 6.2 8.2 10.8 | 9.2 7.2 5.2 7.2 9.4 12.4 | 13.4 12.2 10.2 8.8 | " +
      "11.3 11.1 9.4 7.4 9.4 | 10.3 10.1 8.4 6.4 8.4 | 7.4 8.4 10.4 8.4 | 8.6 6.2 4.8",
    strings: true,
  },
  // Ashmoor Docks: a hard riff at night
  "ww-docks": {
    bpm: 164,
    root: 48,
    minor: true,
    prog: [0, 0, 5, 4, 0, 0, 3, 4],
    theme:
      "4.2 4.2 7.2 4.2 9.2 4.2 7.2 4.2 | 4.2 4.2 7.2 4.2 8.4 7.4 | 5.2 5.2 9.2 5.2 10.2 9.2 7.4 | 8.4 6.4 4.8 | " +
      "11.2 11.2 9.2 11.2 12.2 11.2 9.4 | 7.6 9.2 7.4 4.4 | 8.3 8.1 7.2 5.2 3.4 5.4 | 4.2 6.2 8.2 11.2 r.8",
    strings: false,
  },
  // Corvane's Anchorage: the fastest, everything at once
  "ww-storm": {
    bpm: 168,
    root: 53,
    minor: true,
    prog: [0, 5, 2, 6, 0, 5, 4, 4],
    theme:
      "7.4 4.2 7.2 9.4 7.4 | 9.4 7.2 9.2 12.8 | 11.4 9.2 11.2 13.4 11.4 | 13.6 12.2 10.8 | " +
      "14.2 13.2 11.2 9.2 11.4 7.4 | 12.2 11.2 9.2 7.2 9.4 5.4 | 8.4 6.4 8.4 11.4 | 11.8 r.4 6.2 8.2",
    strings: true,
  },
  // the Moonlight Run: a quick, cheerful chase
  "ww-moon": {
    bpm: 160,
    root: 60,
    minor: false,
    prog: [0, 5, 1, 4, 0, 5, 3, 4],
    theme:
      "4.2 7.2 9.2 7.2 4.2 7.2 9.4 | 9.2 7.2 5.2 7.2 9.8 | 8.2 5.2 3.2 5.2 8.4 10.4 | 11.4 10.2 8.2 6.8 | " +
      "7.2 9.2 11.2 9.2 7.4 4.4 | 5.2 7.2 9.2 12.2 11.4 9.4 | 10.4 8.2 7.2 5.4 7.4 | 6.2 8.2 11.4 r.8",
    strings: false,
  },
  // every boss: hard brass over a galloping kick and toms
  "ww-boss": {
    bpm: 172,
    root: 51,
    minor: true,
    prog: [0, 1, 0, 6, 0, 1, 4, 4],
    theme:
      "7.1 7.1 7.2 6.2 7.2 9.4 7.4 | 8.1 8.1 8.2 7.2 8.2 10.4 8.4 | 11.4 9.2 7.2 11.4 12.4 | 13.6 10.2 8.8 | " +
      "4.2 7.2 4.2 7.2 9.2 7.2 11.4 | 5.2 8.2 5.2 8.2 10.2 8.2 12.4 | 11.3 10.1 8.4 6.4 4.4 | 6.2 6.2 8.2 8.2 11.8",
    strings: true,
    gallop: true,
  },
};
let periodBytes = 0;
let seedNo = 4242;
for (const [name, sc] of Object.entries(periodMusic)) {
  const w = wav(arcade(sc, seedNo++), MRATE);
  periodBytes += w.length;
  writeFileSync(join(OUT, "music", `${name}.wav`), w);
}
console.log(
  `wrote ${Object.keys(periodSounds).length} period sounds and ${Object.keys(periodMusic).length} period loops (${(periodBytes / 1048576).toFixed(1)} MB)`,
);

/**
 * The stage-clear jingle (a sound, so it plays once): a brass fanfare, three quick pick-ups to a
 * held major chord, over a snare roll and a crash.
 */
const clearJingle = ((): Float32Array => {
  const root = 58;
  const beat = 60 / 150;
  const n = Math.round(3.4 * RATE);
  const out = new Float32Array(n);
  let ns = 777;
  const nz = (): number => {
    ns = (Math.imul(ns, 1664525) + 1013904223) >>> 0;
    return (ns / 4294967296) * 2 - 1;
  };
  const add = (start: number, dur: number, gen: (u: number) => number): void => {
    const i0 = Math.round(start * RATE);
    for (let i = 0; i < Math.round(dur * RATE) && i0 + i < n; i++) out[i0 + i]! += gen(i / RATE);
  };
  const horn = (m: number, dur: number, gain: number) => {
    const lp = lowpass(0.12);
    const f = hz(m);
    return (u: number) => {
      const vib = 1 + (u > 0.3 ? 0.007 * Math.sin(2 * Math.PI * 5.5 * u) : 0);
      const v = saw(f * vib, u) + saw(f * vib * 1.004, u) * 0.8;
      return lp(v) * Math.min(1, u / 0.015) * Math.max(0, Math.min(1, (dur - u) / 0.25)) * gain;
    };
  };
  // da-da-da DAAA, then up to the held chord
  const pick = beat / 3;
  const line: [number, number, number][] = [
    [0, pick * 0.8, 7],
    [pick, pick * 0.8, 7],
    [2 * pick, pick * 0.8, 7],
    [beat, beat * 0.9, 12],
    [2 * beat, pick * 0.8, 11],
    [2 * beat + pick, pick * 0.8, 12],
    [2 * beat + 2 * pick, pick * 0.8, 14],
    [3 * beat, 2.1, 19],
  ];
  for (const [at, dur, off] of line) add(at, dur, horn(root + off, dur, 0.34));
  for (const off of [0, 4, 7, 12])
    add(3 * beat, 2.1, horn(root + off - 12, 2.1, off === 12 ? 0.12 : 0.18));
  for (let i = 0; i < 18; i++)
    add(i * (beat / 6), 0.08, (u) => nz() * 0.22 * Math.exp(-u * 30) * (0.5 + i / 36));
  add(3 * beat, 2.2, (u) => nz() * 0.16 * Math.exp(-u * 1.8));
  add(3 * beat, 0.5, (u) => tone(55, u) * 0.5 * Math.exp(-u * 6));
  return out;
})();
writeFileSync(join(OUT, "sounds", "ww-clear.wav"), wav(clearJingle));
console.log("wrote the stage-clear jingle");
