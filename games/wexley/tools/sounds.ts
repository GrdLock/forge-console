/**
 * Wexley Hall's sounds, made by script into `games/wexley/assets/` (16-bit mono WAV, 22050 Hz):
 * `node games/wexley/tools/sounds.ts`. Footsteps, doors, the torch, panels, the lodge's
 * shutters, the clock, the stings, the Lamplighter's wax creak and the hall's room tone. Each is a
 * few lines of noise, filters and envelopes, seeded, so the files come out the same every time.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 22050;
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");

let seed = 1;
const rand = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const noise = (): number => rand() * 2 - 1;

type Buf = Float32Array;
const buf = (secs: number): Buf => new Float32Array(Math.round(secs * RATE));

function lowpass(b: Buf, hz: number): Buf {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  let y = 0;
  for (let i = 0; i < b.length; i++) b[i] = y += a * (b[i]! - y);
  return b;
}
function highpass(b: Buf, hz: number): Buf {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  let y = 0;
  for (let i = 0; i < b.length; i++) {
    y += a * (b[i]! - y);
    b[i] = b[i]! - y;
  }
  return b;
}
function bandpass(b: Buf, hz: number, q: number): Buf {
  const w = (2 * Math.PI * hz) / RATE;
  const al = Math.sin(w) / (2 * q);
  const b0 = al,
    b2 = -al,
    a0 = 1 + al,
    a1 = -2 * Math.cos(w),
    a2 = 1 - al;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < b.length; i++) {
    const x = b[i]!;
    const y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    b[i] = y;
  }
  return b;
}
/** Attack and decay in seconds; the rest of the sound decays exponentially. */
function env(b: Buf, attack: number, decay: number, start = 0): Buf {
  const s0 = Math.round(start * RATE);
  for (let i = 0; i < b.length; i++) {
    const t = (i - s0) / RATE;
    b[i] = b[i]! * (t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / decay));
  }
  return b;
}
function mix(into: Buf, from: Buf, at = 0, gain = 1): Buf {
  const o = Math.round(at * RATE);
  for (let i = 0; i < from.length && i + o < into.length; i++)
    into[i + o] = into[i + o]! + from[i]! * gain;
  return into;
}
function noiseBuf(secs: number): Buf {
  const b = buf(secs);
  for (let i = 0; i < b.length; i++) b[i] = noise();
  return b;
}
function tone(
  secs: number,
  hz: number | ((t: number) => number),
  shape: "sine" | "saw" | "tri" = "sine",
): Buf {
  const b = buf(secs);
  let ph = 0;
  for (let i = 0; i < b.length; i++) {
    const f = typeof hz === "number" ? hz : hz(i / RATE);
    ph += f / RATE;
    const p = ph % 1;
    b[i] =
      shape === "sine"
        ? Math.sin(2 * Math.PI * p)
        : shape === "saw"
          ? 2 * p - 1
          : 4 * Math.abs(p - 0.5) - 1;
  }
  return b;
}
/** A bell: inharmonic partials with their own decays. */
function bell(secs: number, hz: number, decay: number): Buf {
  const b = buf(secs);
  for (const [r, g, d] of [
    [1, 1, 1],
    [2.76, 0.5, 0.6],
    [5.4, 0.25, 0.35],
    [0.5, 0.4, 1.4],
  ] as const)
    mix(b, env(tone(secs, hz * r), 0.002, decay * d), 0, g);
  return b;
}
/** A small room: a few feedback combs. */
function room(b: Buf, amount: number, size = 1): Buf {
  const outB = Float32Array.from(b);
  for (const ms of [29.7, 37.1, 41.1, 43.7]) {
    const d = Math.round((ms * size * RATE) / 1000);
    const line = new Float32Array(d);
    let k = 0;
    for (let i = 0; i < b.length; i++) {
      const y = line[k]!;
      line[k] = b[i]! + y * 0.72;
      k = (k + 1) % d;
      outB[i] = outB[i]! + y * amount * 0.25;
    }
  }
  return outB;
}
function normalize(b: Buf, peak: number): Buf {
  let m = 0;
  for (const v of b) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < b.length; i++) b[i] = (b[i]! / m) * peak;
  return b;
}
/** Fades a loop's ends into each other, so it loops without a click. */
function loopable(b: Buf, fade = 0.3): Buf {
  const n = Math.round(fade * RATE);
  const outB = b.slice(0, b.length - n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    outB[i] = outB[i]! * t + b[b.length - n + i]! * (1 - t);
  }
  return outB;
}

function wav(name: string, b: Buf): void {
  const data = Buffer.alloc(b.length * 2);
  for (let i = 0; i < b.length; i++)
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, b[i]!)) * 32767), i * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.writeUInt32LE(data.length, 40);
  writeFileSync(join(out, `${name}.wav`), Buffer.concat([head, data]));
}

const SOUNDS: Record<string, () => Buf> = {
  step: () => room(normalize(env(lowpass(noiseBuf(0.18), 900), 0.004, 0.035), 0.5), 0.5),
  "step-run": () => room(normalize(env(lowpass(noiseBuf(0.16), 1400), 0.002, 0.03), 0.7), 0.5),
  "step-water": () => {
    const b = env(bandpass(noiseBuf(0.4), 700, 1.2), 0.01, 0.09);
    mix(b, env(bandpass(noiseBuf(0.4), 2200, 3), 0.02, 0.05), 0.05, 0.5);
    return normalize(b, 0.6);
  },
  stairs: () => room(normalize(env(lowpass(noiseBuf(0.25), 600), 0.003, 0.06), 0.6), 0.6),
  "door-open": () => {
    // a hinge's creak: a scratchy tone that bends up, then a soft knock
    const b = buf(1.1);
    const creak = tone(0.9, (t) => 260 + 140 * t + 30 * Math.sin(t * 40), "saw");
    for (let i = 0; i < creak.length; i++)
      creak[i] = creak[i]! * (0.5 + 0.5 * noise()) * (Math.sin(i / 90) > 0 ? 1 : 0.4);
    mix(b, env(bandpass(creak, 900, 2), 0.08, 0.4), 0, 0.7);
    return room(normalize(b, 0.55), 0.6);
  },
  "door-shut": () => {
    const b = env(lowpass(noiseBuf(0.6), 300), 0.002, 0.07);
    mix(b, env(tone(0.6, 70), 0.002, 0.12), 0, 0.8);
    mix(b, env(bandpass(noiseBuf(0.3), 2500, 4), 0.001, 0.02), 0.01, 0.4);
    return room(normalize(b, 0.8), 0.9);
  },
  locked: () => {
    const b = buf(0.4);
    for (const at of [0, 0.12]) mix(b, env(bandpass(noiseBuf(0.15), 1800, 5), 0.001, 0.015), at, 1);
    mix(b, env(tone(0.3, 180), 0.001, 0.05), 0.12, 0.5);
    return room(normalize(b, 0.6), 0.5);
  },
  torch: () => normalize(env(bandpass(noiseBuf(0.08), 3000, 3), 0.0005, 0.008), 0.6),
  cupboard: () => {
    const b = env(lowpass(noiseBuf(0.5), 500), 0.01, 0.08);
    mix(b, env(bandpass(noiseBuf(0.3), 1600, 6), 0.001, 0.02), 0.2, 0.6);
    return room(normalize(b, 0.6), 0.4);
  },
  take: () => normalize(env(bandpass(noiseBuf(0.25), 1200, 2), 0.005, 0.05), 0.5),
  panel: () => {
    const b = env(bandpass(noiseBuf(0.3), 900, 4), 0.001, 0.03);
    mix(b, env(tone(0.3, 120), 0.001, 0.06), 0, 0.4);
    return normalize(b, 0.55);
  },
  click: () => normalize(env(bandpass(noiseBuf(0.06), 2400, 6), 0.0005, 0.006), 0.5),
  wrong: () => normalize(env(tone(0.35, 110, "saw"), 0.005, 0.12), 0.35),
  solved: () => {
    const b = buf(1);
    mix(b, env(bandpass(noiseBuf(0.3), 1400, 5), 0.001, 0.02), 0, 0.8);
    mix(b, env(lowpass(tone(1, 55, "saw"), 300), 0.05, 0.4), 0.05, 0.6);
    return room(normalize(b, 0.6), 0.6);
  },
  breaker: () => {
    const b = env(lowpass(noiseBuf(0.5), 700), 0.001, 0.05);
    mix(b, env(tone(0.5, 60), 0.001, 0.15), 0, 0.7);
    return room(normalize(b, 0.8), 0.8);
  },
  "power-down": () => {
    const b = tone(1.8, (t) => 120 * Math.exp(-t * 1.4) + 20, "saw");
    lowpass(b, 500);
    env(b, 0.01, 0.7);
    mix(b, env(lowpass(noiseBuf(0.4), 600), 0.001, 0.06), 0, 0.7);
    return room(normalize(b, 0.7), 0.9);
  },
  "cam-switch": () => {
    const b = env(highpass(noiseBuf(0.18), 1500), 0.001, 0.05);
    mix(b, env(bandpass(noiseBuf(0.05), 3000, 5), 0.0005, 0.005), 0, 0.8);
    return normalize(b, 0.4);
  },
  "clock-chime": () => room(normalize(bell(3, 392, 1.2), 0.45), 1.4, 1.6),
  "dawn-chime": () => {
    const b = buf(5);
    [392, 330, 294, 196].forEach((f, i) => mix(b, bell(3.5, f, 1.3), i * 0.7, 0.8));
    return room(normalize(b, 0.5), 1.4, 1.6);
  },
  "shutter-down": () => {
    const b = buf(1.1);
    const motor = tone(0.9, (t) => 70 + 25 * t, "saw");
    lowpass(motor, 400);
    mix(b, env(motor, 0.05, 0.6), 0, 0.5);
    for (let k = 0; k < 14; k++)
      mix(b, env(bandpass(noiseBuf(0.05), 2000, 6), 0.0005, 0.008), k * 0.06, 0.25);
    mix(b, env(lowpass(noiseBuf(0.4), 400), 0.001, 0.08), 0.9, 1);
    return room(normalize(b, 0.8), 0.6);
  },
  "shutter-up": () => {
    const b = buf(1);
    const motor = tone(0.9, (t) => 95 - 20 * t, "saw");
    lowpass(motor, 400);
    mix(b, env(motor, 0.05, 0.6), 0, 0.5);
    for (let k = 0; k < 14; k++)
      mix(b, env(bandpass(noiseBuf(0.05), 2000, 6), 0.0005, 0.008), k * 0.06, 0.25);
    return room(normalize(b, 0.6), 0.6);
  },
  bang: () => {
    const b = buf(1.6);
    for (const at of [0, 0.32, 0.58]) {
      mix(b, env(lowpass(noiseBuf(0.5), 250), 0.001, 0.08), at, 1);
      mix(b, env(tone(0.5, 48), 0.001, 0.15), at, 0.9);
    }
    return room(normalize(b, 0.95), 1.2, 1.3);
  },
  override: () => {
    const b = buf(2);
    const grind = noiseBuf(2);
    bandpass(grind, 400, 1.5);
    mix(b, env(grind, 0.3, 0.8), 0, 0.7);
    mix(b, env(tone(2, 40, "saw"), 0.3, 0.9), 0, 0.4);
    return room(normalize(b, 0.7), 1);
  },
  ping: () => room(normalize(bell(2.5, 523, 0.8), 0.35), 1.2, 1.5),
  breath: () => {
    const b = noiseBuf(1.4);
    bandpass(b, 600, 0.8);
    for (let i = 0; i < b.length; i++) {
      const t = i / RATE;
      b[i] = b[i]! * Math.sin(Math.min(1, t / 1.3) * Math.PI) ** 2;
    }
    return room(normalize(b, 0.45), 0.6);
  },
  catch: () => {
    // a stab of strings, a low hit and the wax figure's breath
    const b = buf(2.2);
    for (const f of [146.8, 155.6, 207.7, 311.1])
      mix(
        b,
        env(
          lowpass(
            tone(2.2, (t) => f * (1 + 0.004 * Math.sin(t * 30)), "saw"),
            2600,
          ),
          0.004,
          0.5,
        ),
        0,
        0.3,
      );
    mix(b, env(lowpass(noiseBuf(0.8), 200), 0.001, 0.2), 0, 1.2);
    mix(b, env(tone(1, 38), 0.001, 0.4), 0, 1);
    return room(normalize(b, 0.95), 1.1, 1.2);
  },
  "sting-1": () => {
    const b = buf(2.5);
    for (const f of [220, 233.1, 329.6])
      mix(b, env(lowpass(tone(2.5, f, "saw"), 1800), 0.01, 0.7), 0, 0.3);
    return room(normalize(b, 0.7), 1.1, 1.2);
  },
  "wax-creak": () => {
    // a slow, sticky creak and a faint gas hiss: the Lamplighter moving
    const b = buf(2.4);
    const c = tone(2.4, (t) => 95 + 40 * Math.sin(t * 2.3) + 12 * Math.sin(t * 17), "saw");
    for (let i = 0; i < c.length; i++) c[i] = c[i]! * (0.6 + 0.4 * noise());
    bandpass(c, 520, 1.6);
    for (let i = 0; i < c.length; i++) c[i] = c[i]! * (0.5 + 0.5 * Math.sin((i / RATE) * 2.6));
    mix(b, c, 0, 0.8);
    mix(b, highpass(lowpass(noiseBuf(2.4), 6000), 2500), 0, 0.06);
    return loopable(normalize(b, 0.5), 0.2);
  },
  "diver-boots": () => {
    // lead boots on wet stone, slow, and a valve's hiss between steps
    const b = buf(3.2);
    for (const t of [0.2, 1.8]) {
      mix(b, env(lowpass(noiseBuf(0.5), 260), 0.004, 0.12), t, 0.9);
      mix(b, env(tone(0.4, 58, "sine"), 0.004, 0.14), t, 0.7);
      mix(b, env(bandpass(noiseBuf(0.6), 900, 1.2), 0.02, 0.2), t + 0.05, 0.25);
    }
    mix(b, env(highpass(noiseBuf(0.9), 3000), 0.2, 0.3), 1.0, 0.08);
    return loopable(room(normalize(b, 0.55), 0.7, 1.3), 0.15);
  },
  "moth-wings": () => {
    // big soft wingbeats, dusty, a dry flutter on top
    const secs = 2.4;
    const b = buf(secs);
    const w = bandpass(noiseBuf(secs), 220, 0.8);
    for (let i = 0; i < w.length; i++)
      w[i] = w[i]! * Math.max(0, Math.sin((i / RATE) * Math.PI * 2 * 2.5)) ** 3;
    mix(b, w, 0, 1);
    const f = bandpass(noiseBuf(secs), 2600, 2);
    for (let i = 0; i < f.length; i++)
      f[i] = f[i]! * (0.5 + 0.5 * Math.sin((i / RATE) * Math.PI * 2 * 18));
    mix(b, f, 0, 0.1);
    return loopable(normalize(b, 0.5), 0.2);
  },
  "troupe-clack": () => {
    // wooden joints knocking, quick and uneven: three small figures moving at once
    const secs = 2;
    const b = buf(secs);
    for (let k = 0; k < 14; k++)
      mix(
        b,
        env(bandpass(noiseBuf(0.05), 900 + rand() * 900, 8), 0.0005, 0.01),
        rand() * (secs - 0.1),
        0.5 + rand() * 0.5,
      );
    return loopable(room(normalize(b, 0.5), 0.5, 1.1), 0.1);
  },
  "warden-tick": () => {
    // a heavy clockwork tick and a winding ratchet: the Warden is never quiet
    const b = buf(2);
    for (let k = 0; k < 4; k++)
      mix(b, env(bandpass(noiseBuf(0.05), 1800, 7), 0.0005, 0.012), k * 0.5, 0.9);
    for (let k = 0; k < 4; k++)
      mix(b, env(bandpass(noiseBuf(0.08), 420, 4), 0.001, 0.03), k * 0.5 + 0.25, 0.5);
    mix(b, normalize(tone(2, 41, "tri"), 0.08));
    return loopable(room(normalize(b, 0.55), 0.6, 1.2), 0.1);
  },
  "ship-bell": () => {
    const b = bell(3.5, 660, 1.5);
    mix(b, bell(3.5, 1661, 0.6), 0, 0.3);
    return room(normalize(b, 0.6), 1.3, 1.6);
  },
  "generator-hum": () => {
    const secs = 4;
    const b = normalize(tone(secs, 50, "saw"), 0.3);
    lowpass(b, 400);
    for (let i = 0; i < b.length; i++)
      b[i] = b[i]! * (0.8 + 0.2 * Math.sin((i / RATE) * Math.PI * 2 * 12.5));
    mix(b, normalize(bandpass(noiseBuf(secs), 1200, 1), 0.05));
    return loopable(b, 0.3);
  },
  "amb-hall": () => {
    // the hall at night: a low room tone, far wind and the odd tick of the building settling
    const secs = 24;
    const b = lowpass(noiseBuf(secs), 180);
    normalize(b, 0.25);
    const wind = bandpass(noiseBuf(secs), 420, 0.7);
    for (let i = 0; i < wind.length; i++)
      wind[i] = wind[i]! * (0.4 + 0.6 * Math.sin(((i / RATE) * 2 * Math.PI) / 12) ** 2);
    mix(b, normalize(wind, 0.12));
    mix(b, normalize(tone(secs, 49.5), 0.05));
    for (let k = 0; k < 9; k++)
      mix(
        b,
        env(bandpass(noiseBuf(0.2), 1500 + rand() * 1500, 6), 0.0005, 0.012),
        1 + rand() * (secs - 3),
        0.12,
      );
    return loopable(room(b, 0.6, 1.6), 0.8);
  },
};

for (const [name, make] of Object.entries(SOUNDS)) {
  seed = [...name].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0, 7);
  wav(name, make());
}
console.log(`wexley: ${Object.keys(SOUNDS).length} sounds`);
