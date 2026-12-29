/**
 * The adult's side of updating: look, fetch into the adult's own folder, and ask the guard to
 * install and restart. Nothing here runs by itself, nothing is trusted (root verifies the file),
 * and a download waits while a game runs or the battery is low.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import { join } from "node:path";
import { MAX_PIECE_BYTES } from "@forge/home-link";
import type { KeyValueStore } from "@forge/platform";
import { ShellError } from "../errors.ts";
import type { Refusal, UpdateControl, UpdateStatus } from "./record.ts";
import type { UpdateOffer, UpdateSource, UpdateView } from "./types.ts";

/** Under this, not on the charger: a download waits. */
export const DOWNLOAD_BATTERY_PERCENT = 20;
/** Under this, not on the charger: no install and no restart. */
export const INSTALL_BATTERY_PERCENT = 50;

/** The downloaded bundle, whole. The root helper reads exactly this name. */
export const BUNDLE_FILE = "bundle.raucb";
const PIECE_TRIES = 3;
const SPARE_BYTES = 200 * 1024 * 1024;
const SEEN = "update.seen";
const PLAYING = "Finish your game first.";

const REASONS: Readonly<Record<Refusal, string>> = {
  unsigned: "It isn't signed by Forge, or it is damaged.",
  "wrong-device": "It is for a different kind of console.",
  older: "It isn't newer than the version on this console.",
  "no-room": "There isn't enough room to install it.",
  failed: "It couldn't be installed.",
  interrupted: "Installing was cut off.",
};

export interface UpdatesOptions {
  readonly dir: string;
  readonly control: UpdateControl;
  readonly sources: readonly UpdateSource[];
  /** The adult store: which result was OK'd. */
  readonly store: KeyValueStore;
  /** A game or a retro game is running. */
  readonly playing: () => boolean;
  /** The battery, or undefined on a machine without one. */
  readonly battery: () => { percent: number; charging: boolean } | undefined;
  readonly building: () => Promise<boolean>;
  /** Waits while paused (tests). */
  readonly wait?: () => Promise<void>;
}

export interface Updates {
  view(): Promise<UpdateView>;
  check(): Promise<UpdateView>;
  download(key: string): Promise<UpdateView>;
  cancel(): Promise<void>;
  install(): Promise<UpdateView>;
  restart(): Promise<UpdateView>;
  /** The adult has read the result. */
  seen(id: string): Promise<UpdateView>;
  /** An install or restart is under way: no game may start. */
  busy(): Promise<boolean>;
  /** Resolves once no download is running (tests). */
  idle(): Promise<void>;
}

const low = (b: { percent: number; charging: boolean } | undefined, under: number) =>
  b !== undefined && !b.charging && b.percent < under;

export function createUpdates(options: UpdatesOptions): Updates {
  const { dir, control } = options;
  const wait = options.wait ?? (() => new Promise<void>((r) => setTimeout(r, 500)));
  const bundle = join(dir, BUNDLE_FILE);
  let offers: { source: UpdateSource; offer: UpdateOffer }[] = [];
  let checked = false;
  let running: { done: number; total: number } | undefined;
  let problem: string | undefined;
  let stop = false;
  let job: Promise<void> = Promise.resolve();

  const holdDownload = (): string | undefined =>
    options.playing()
      ? "Waiting until your game ends."
      : low(options.battery(), DOWNLOAD_BATTERY_PERCENT)
        ? "The battery is low. Plug in to carry on."
        : undefined;

  const blocked = (): string | undefined =>
    options.playing()
      ? PLAYING
      : low(options.battery(), INSTALL_BATTERY_PERCENT)
        ? "Plug in first: the battery is under half."
        : undefined;

  const notPlaying = () => {
    if (options.playing()) throw new ShellError("unavailable", PLAYING);
  };

  const exists = (path: string) =>
    stat(path).then(
      (s) => s.size,
      () => undefined,
    );

  async function hashOf(path: string): Promise<string> {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    return hash.digest("hex");
  }

  async function fetchBundle(source: UpdateSource, offer: UpdateOffer): Promise<void> {
    const part = join(dir, `${offer.key}.part`);
    let have = (await exists(part)) ?? 0;
    if (have > offer.size) {
      await rm(part, { force: true });
      have = 0;
    }
    const room = await statfs(dir);
    if (room.bavail * room.bsize < offer.size - have + SPARE_BYTES)
      throw new ShellError("unavailable", "There isn't enough room on the console for it.");
    running = { done: have, total: offer.size };
    const file = await open(part, "a", 0o600);
    try {
      let tries = 0;
      while (have < offer.size) {
        if (stop) return;
        if (holdDownload()) {
          await wait();
          continue;
        }
        const want = Math.min(MAX_PIECE_BYTES, offer.size - have);
        try {
          const piece = await source.read(offer, have, want);
          if (piece.length === 0 || piece.length > want) throw new Error("a short answer");
          await file.write(piece);
          have += piece.length;
          running = { done: have, total: offer.size };
          tries = 0;
        } catch {
          if (++tries >= PIECE_TRIES)
            throw new ShellError(
              "unavailable",
              source.id === "home"
                ? "The connection to the PC broke. Get it again to carry on."
                : "The card couldn't be read. Put it in again to carry on.",
            );
        }
      }
      await file.sync();
    } finally {
      await file.close();
    }
    const whole = !offer.sha256 || (await hashOf(part)) === offer.sha256;
    await source.done?.(offer, whole).catch(() => undefined);
    if (!whole) {
      await rm(part, { force: true });
      throw new ShellError("unavailable", "It didn't arrive whole. Get it again.");
    }
    await rm(bundle, { force: true });
    await rename(part, bundle);
  }

  /** Only one download's leftovers are kept. */
  async function sweep(keep?: string): Promise<void> {
    for (const name of await readdir(dir).catch(() => []))
      if (name !== keep && name.endsWith(".part"))
        await rm(join(dir, name), { force: true }).catch(() => undefined);
  }

  const status = (): Promise<UpdateStatus> => control.status();

  async function view(): Promise<UpdateView> {
    const s = await status();
    const seen = (await options.store.get(SEEN)) === s.id;
    const held = blocked();
    const list = offers.map(({ source, offer }) => ({
      key: offer.key,
      name: offer.name,
      size: offer.size,
      source: source.id,
    }));
    const base = {
      current: s.running,
      offers: list,
      ...(checked && list.length === 0 ? { nothing: true } : {}),
      ...(problem ? { problem } : {}),
    };
    const about = {
      ...(s.id === undefined ? {} : { id: s.id }),
      ...(s.to === undefined ? {} : { to: s.to }),
      ...(s.notes ? { notes: s.notes } : {}),
    };
    const ready = {
      ...(held ? { blocked: held } : {}),
      ...((await options.building()) ? { building: true } : {}),
    };
    if (s.phase === "installing")
      return {
        ...base,
        ...about,
        stage: "installing",
        progress: { done: s.progress ?? 0, total: 100 },
      };
    if (s.phase === "restarting") return { ...base, ...about, stage: "restarting" };
    if (running) {
      const paused = holdDownload();
      return { ...base, stage: "downloading", progress: running, ...(paused ? { paused } : {}) };
    }
    const result = s.phase === "updated" || s.phase === "rolled-back" || s.phase === "refused";
    if (result && !seen)
      return {
        ...base,
        ...about,
        stage: s.phase as "updated" | "rolled-back" | "refused",
        ...(s.reason ? { reason: REASONS[s.reason] } : {}),
      };
    const size = await exists(bundle);
    if (size !== undefined)
      return { ...base, ...ready, stage: "downloaded", progress: { done: size, total: size } };
    if (s.phase === "ready") return { ...base, ...about, ...ready, stage: "ready" };
    return { ...base, stage: list.length ? "found" : "idle" };
  }

  async function cancel(): Promise<void> {
    stop = true;
    await job;
    stop = false;
  }

  return {
    view,
    async check() {
      notPlaying();
      if (!running) {
        const found = await Promise.all(
          options.sources.map(async (source) =>
            (await source.find()).map((offer) => ({ source, offer })),
          ),
        );
        offers = found.flat();
        checked = true;
        problem = undefined;
      }
      return view();
    },
    async download(key) {
      notPlaying();
      const found = offers.find((o) => o.offer.key === key);
      if (!found) throw new ShellError("not-found", "Check again: that update isn't there.");
      if (running) return view();
      const phase = (await status()).phase;
      if (phase === "installing" || phase === "restarting")
        throw new ShellError("unavailable", "An update is already going in.");
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await rm(bundle, { force: true });
      await sweep(`${key}.part`);
      problem = undefined;
      stop = false;
      running = { done: 0, total: found.offer.size };
      job = fetchBundle(found.source, found.offer)
        .catch((e: unknown) => {
          problem = e instanceof ShellError ? e.message : "It couldn't be fetched.";
        })
        .finally(() => {
          running = undefined;
        });
      return view();
    },
    cancel,
    async install() {
      notPlaying();
      const held = blocked();
      if (held) throw new ShellError("unavailable", held);
      if (running || (await exists(bundle)) === undefined)
        throw new ShellError("unavailable", "Get the update first.");
      await control.install();
      return view();
    },
    async restart() {
      notPlaying();
      const held = blocked();
      if (held) throw new ShellError("unavailable", held);
      await control.restart();
      return view();
    },
    async seen(id) {
      await options.store.set(SEEN, id);
      return view();
    },
    async busy() {
      const { phase } = await status();
      return phase === "installing" || phase === "restarting";
    },
    idle: () => job,
  };
}
