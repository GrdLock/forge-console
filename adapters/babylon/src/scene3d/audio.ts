/**
 * Sound for 3D games: the library's player (a sound or music loop by name, decoded once, played
 * after the first key press) plus two voices that need no files: an engine hum whose pitch and
 * loudness follow the frame's `engine`, and a skid noise. Copied from the 2D adapter's player,
 * because each adapter keeps to its own engine.
 */

export interface AudioSource {
  /** Where a built-in or package sound or track lives, or undefined if there is none. */
  url(kind: "sound" | "music", name: string): string | undefined;
  /** The samples of a sound or song the package gives as data (session 14b), else undefined. */
  samples?(kind: "sound" | "music", name: string): { data: Float32Array; rate: number } | undefined;
  /** 0..1 volume from the manifest. */
  volume(kind: "sound" | "music", name: string): number;
}

export interface GameAudio3d {
  /** Call from a user gesture (key, touch, click). */
  unlock(): void;
  play(name: string): void;
  music(name: string | null): void;
  /** The engine hum: pitch (1 is a cruise) and volume 0..1. */
  engine(pitch: number, volume: number): void;
  /** Hold the skid noise on or off. */
  skid(on: boolean): void;
  mute(muted: boolean): void;
  /** Keeps the playing song at this many seconds in (session 14b, a rhythm game's clock). */
  sync?(seconds: number): void;
  stop(): void;
  /**
   * Looping sounds placed in the world (session 13c): each by name, at a loudness and a pan from
   * -1 (left) to 1 (right). A name missing from the list fades out.
   */
  loops?(list: readonly { name: string; vol: number; pan: number }[]): void;
  /** A low drone and a heartbeat that rise with `tension`, 0 to 1. */
  drone?(tension: number): void;
}

export function createAudio3d(source: AudioSource): GameAudio3d {
  const Ctx: typeof AudioContext | undefined =
    typeof AudioContext !== "undefined"
      ? AudioContext
      : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  const buffers = new Map<string, Promise<AudioBuffer | null>>();
  let wantedMusic: string | null = null;
  let musicSource: AudioBufferSourceNode | null = null;
  let musicGain: GainNode | null = null;
  let muted = false;
  /** The song clock a rhythm game sends, and when the playing song's start was in audio time. */
  let wantedTime: number | null = null;
  let syncAgain = 0;
  let startedAt = 0;
  const lastPlayed = new Map<string, number>();
  // the synthesised voices
  let hum: { gain: GainNode; oscs: OscillatorNode[]; filter: BiquadFilterNode } | null = null;
  let skidVoice: { gain: GainNode } | null = null;
  let wantedEngine = { pitch: 1, volume: 0 };
  let wantedSkid = false;
  // world loops and the tension drone (session 13c)
  const loopVoices = new Map<
    string,
    { gain: GainNode; pan: StereoPannerNode; src: AudioBufferSourceNode | null }
  >();
  let droneVoice: { gain: GainNode; beat: GainNode; osc: OscillatorNode[] } | null = null;
  let wantedTension = 0;
  let beatAt = 0;

  function context(): AudioContext | null {
    if (!Ctx) return null;
    if (!ctx) {
      ctx = new Ctx();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      master.connect(ctx.destination);
    }
    return ctx;
  }

  function load(kind: "sound" | "music", name: string): Promise<AudioBuffer | null> {
    const key = `${kind}:${name}`;
    let p = buffers.get(key);
    if (!p) {
      const c = context();
      const made = c ? source.samples?.(kind, name) : undefined;
      const url = made ? undefined : source.url(kind, name);
      if (made && c) {
        const buffer = c.createBuffer(1, made.data.length, made.rate);
        buffer.copyToChannel(made.data as Float32Array<ArrayBuffer>, 0);
        p = Promise.resolve(buffer);
        buffers.set(key, p);
        return p;
      }
      p =
        url && c
          ? fetch(url)
              .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("missing"))))
              .then((data) => c.decodeAudioData(data))
              .catch(() => null)
          : Promise.resolve(null);
      buffers.set(key, p);
    }
    return p;
  }

  /** Starts the wanted song, the old one fading over about `fade` seconds. */
  function startMusic(fade = 0.2): void {
    const c = ctx;
    if (!c || !master || c.state !== "running") return;
    const name = wantedMusic;
    if (musicSource) {
      const old = musicSource;
      const oldGain = musicGain;
      musicSource = null;
      oldGain?.gain.setTargetAtTime(0, c.currentTime, fade);
      setTimeout(() => {
        try {
          old.stop();
        } catch {
          /* already stopped */
        }
      }, 900);
    }
    if (!name) return;
    void load("music", name).then((buffer) => {
      if (!buffer || wantedMusic !== name || !ctx || !master) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.4 * source.volume("music", name), ctx.currentTime, fade * 2);
      src.connect(gain).connect(master);
      // a song kept to a game's clock starts where the clock is (and `sync` corrects it)
      const at = wantedTime === null ? 0 : wantedTime % buffer.duration;
      src.start(0, at);
      startedAt = ctx.currentTime - at;
      musicSource = src;
      musicGain = gain;
    });
  }

  /** Builds the engine hum and the skid noise once the context is running. */
  function voices(): void {
    const c = ctx;
    if (!c || !master || c.state !== "running" || hum) return;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 520;
    const gain = c.createGain();
    gain.gain.value = 0;
    const oscs = [c.createOscillator(), c.createOscillator()];
    oscs[0]!.type = "sawtooth";
    oscs[1]!.type = "square";
    for (const o of oscs) {
      o.frequency.value = 60;
      o.connect(filter);
      o.start();
    }
    filter.connect(gain).connect(master);
    hum = { gain, oscs, filter };
    // skid: filtered noise
    const length = c.sampleRate;
    const noise = c.createBuffer(1, length, c.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1800;
    band.Q.value = 0.8;
    const sg = c.createGain();
    sg.gain.value = 0;
    src.connect(band).connect(sg).connect(master);
    src.start();
    skidVoice = { gain: sg };
    applyVoices();
  }

  function applyVoices(): void {
    const c = ctx;
    if (!c || !hum) return;
    const pitch = Math.max(0.2, wantedEngine.pitch);
    const base = 48 * pitch;
    hum.oscs[0]!.frequency.setTargetAtTime(base, c.currentTime, 0.05);
    hum.oscs[1]!.frequency.setTargetAtTime(base * 1.5, c.currentTime, 0.05);
    hum.filter.frequency.setTargetAtTime(380 + 520 * pitch, c.currentTime, 0.08);
    hum.gain.gain.setTargetAtTime(0.11 * wantedEngine.volume, c.currentTime, 0.08);
    skidVoice?.gain.gain.setTargetAtTime(wantedSkid ? 0.07 : 0, c.currentTime, 0.04);
  }

  return {
    unlock() {
      const c = context();
      if (!c) return;
      if (c.state === "suspended")
        void c.resume().then(() => {
          startMusic();
          voices();
        });
      else voices();
    },
    play(name) {
      const c = ctx;
      if (!c || c.state !== "running" || !master) {
        void load("sound", name); // warm the cache so the first play isn't late
        return;
      }
      // the same sound twice in a few milliseconds is one sound
      const now = c.currentTime;
      if (now - (lastPlayed.get(name) ?? -1) < 0.04) return;
      lastPlayed.set(name, now);
      void load("sound", name).then((buffer) => {
        if (!buffer || !ctx || !master) return;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = source.volume("sound", name);
        src.connect(gain).connect(master);
        src.start();
      });
    },
    music(name) {
      if (name === wantedMusic) return;
      wantedMusic = name;
      wantedTime = null;
      if (name) void load("music", name);
      startMusic();
    },
    engine(pitch, volume) {
      if (pitch === wantedEngine.pitch && volume === wantedEngine.volume) return;
      wantedEngine = { pitch, volume };
      applyVoices();
    },
    skid(on) {
      if (on === wantedSkid) return;
      wantedSkid = on;
      applyVoices();
    },
    sync(seconds) {
      wantedTime = seconds;
      if (!ctx || !musicSource?.buffer || ctx.state !== "running") return;
      const long = musicSource.buffer.duration;
      let off = (ctx.currentTime - startedAt - seconds) % long;
      if (off > long / 2) off -= long;
      if (off < -long / 2) off += long;
      // a couple of frames is not heard; more (a pause, a slow frame) is put right by a restart
      if (Math.abs(off) < 0.05 || ctx.currentTime < syncAgain) return;
      syncAgain = ctx.currentTime + 1;
      startMusic(0.02);
    },
    mute(m) {
      muted = m;
      if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
    },
    loops(list) {
      const c = ctx;
      if (!c || !master || c.state !== "running") return;
      const want = new Map(list.map((l) => [l.name, l]));
      for (const [name, v] of loopVoices) {
        const l = want.get(name);
        v.gain.gain.setTargetAtTime(
          l ? l.vol * 0.6 * source.volume("sound", name) : 0,
          c.currentTime,
          0.15,
        );
        if (l) v.pan.pan.setTargetAtTime(l.pan, c.currentTime, 0.1);
      }
      for (const [name, l] of want) {
        if (loopVoices.has(name)) continue;
        const gain = c.createGain();
        gain.gain.value = 0;
        const pan = c.createStereoPanner();
        pan.pan.value = l.pan;
        pan.connect(gain).connect(master);
        const voice = { gain, pan, src: null as AudioBufferSourceNode | null };
        loopVoices.set(name, voice);
        void load("sound", name).then((buffer) => {
          if (!buffer || !ctx) return;
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.loop = true;
          src.connect(pan);
          src.start();
          voice.src = src;
        });
      }
    },
    drone(tension) {
      const c = ctx;
      if (!c || !master || c.state !== "running") return;
      wantedTension = tension;
      if (!droneVoice) {
        const gain = c.createGain();
        gain.gain.value = 0;
        const filter = c.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 220;
        const osc = [c.createOscillator(), c.createOscillator()];
        osc[0]!.type = "sawtooth";
        osc[0]!.frequency.value = 41.2;
        osc[1]!.type = "sawtooth";
        osc[1]!.frequency.value = 43.65;
        for (const o of osc) {
          o.connect(filter);
          o.start();
        }
        filter.connect(gain).connect(master);
        const beat = c.createGain();
        beat.gain.value = 0;
        const thump = c.createOscillator();
        thump.frequency.value = 52;
        thump.connect(beat).connect(master);
        thump.start();
        osc.push(thump);
        droneVoice = { gain, beat, osc };
      }
      droneVoice.gain.gain.setTargetAtTime(0.05 * wantedTension, c.currentTime, 0.5);
      // a heartbeat once the tension is high: two soft thumps, quicker as it climbs
      const now = c.currentTime;
      if (wantedTension > 0.45 && now >= beatAt) {
        const period = 1.1 - wantedTension * 0.5;
        const v = 0.25 * wantedTension;
        const g = droneVoice.beat.gain;
        for (const off of [0, 0.22]) {
          g.setValueAtTime(0, now + off);
          g.linearRampToValueAtTime(v, now + off + 0.02);
          g.exponentialRampToValueAtTime(0.0001, now + off + 0.16);
        }
        beatAt = now + period;
      }
    },
    stop() {
      for (const v of loopVoices.values()) {
        try {
          v.src?.stop();
        } catch {
          /* already stopped */
        }
      }
      loopVoices.clear();
      for (const o of droneVoice?.osc ?? []) {
        try {
          o.stop();
        } catch {
          /* already stopped */
        }
      }
      droneVoice = null;
      wantedMusic = null;
      try {
        musicSource?.stop();
      } catch {
        /* already stopped */
      }
      musicSource = null;
      hum = null;
      skidVoice = null;
      void ctx?.close();
      ctx = null;
      master = null;
    },
  };
}

/** A player that does nothing (tests, and pages with no sound). */
export const NO_AUDIO3D: GameAudio3d = {
  unlock() {},
  play() {},
  music() {},
  engine() {},
  skid() {},
  mute() {},
  stop() {},
};
