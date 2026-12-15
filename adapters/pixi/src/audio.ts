/**
 * Sound and music with Web Audio. Names come from the scene (already checked against the
 * built-in library and the package's own assets); this file turns a name into a URL, decodes it
 * once and plays it. Nothing plays until the page has had a key press or touch (browsers insist).
 */

export interface AudioSource {
  /** Where a built-in or package sound or track lives, or undefined if there is none. */
  url(kind: "sound" | "music", name: string): string | undefined;
  /** 0..1 volume from the manifest. */
  volume(kind: "sound" | "music", name: string): number;
}

export interface GameAudio {
  /** Call from a user gesture (key, touch, click). */
  unlock(): void;
  play(name: string): void;
  music(name: string | null): void;
  mute(muted: boolean): void;
  stop(): void;
  /** Keeps the playing song at this many seconds in (session 14b, a rhythm game's clock). */
  sync?(seconds: number): void;
}

export function createAudio(source: AudioSource): GameAudio {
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
  const lastPlayed = new Map<string, number>();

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
      const url = source.url(kind, name);
      const c = context();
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

  function startMusic(): void {
    const c = ctx;
    if (!c || !master || c.state !== "running") return;
    const name = wantedMusic;
    if (musicSource) {
      const old = musicSource;
      const oldGain = musicGain;
      musicSource = null;
      oldGain?.gain.setTargetAtTime(0, c.currentTime, 0.2);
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
      gain.gain.setTargetAtTime(0.4 * source.volume("music", name), ctx.currentTime, 0.4);
      src.connect(gain).connect(master);
      src.start();
      musicSource = src;
      musicGain = gain;
    });
  }

  return {
    unlock() {
      const c = context();
      if (!c) return;
      if (c.state === "suspended") void c.resume().then(startMusic);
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
      if (name) void load("music", name);
      startMusic();
    },
    mute(m) {
      muted = m;
      if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
    },
    stop() {
      wantedMusic = null;
      try {
        musicSource?.stop();
      } catch {
        /* already stopped */
      }
      musicSource = null;
      void ctx?.close();
      ctx = null;
      master = null;
    },
  };
}
