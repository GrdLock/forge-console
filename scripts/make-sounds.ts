/**
 * Synthesises the adventure's small sounds and three ambience loops into assets/library, so the
 * library has nothing to download or license: they are made for Forge (CC0). Deterministic.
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

function wav(samples: Float32Array): Buffer {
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
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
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
