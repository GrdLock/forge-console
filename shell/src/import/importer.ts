/**
 * Getting games and ROMs onto the device (session 20): scans the microSD card or the home PC's
 * offered files, and brings the picked ones in. Everything is first written into `<roms>/.staging`
 * (inside the ROM folder, so the last step is a rename on one mount), checked there as a whole,
 * and only then given its name. Nothing is ever overwritten; a ROM id is taken off every child's
 * approved list before a file appears under it; any failure leaves no half file behind.
 */
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  chmod,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  unlink,
} from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { systemById } from "@forge/emulator";
import { MAX_PIECE_BYTES } from "@forge/home-link";
import { ShellError } from "../errors.ts";
import {
  BUNDLE_CAP,
  CUE_CAP,
  ROM_CAPS,
  ZIP_CAP,
  type Sniffed,
  extensionOf,
  sniff,
} from "./sniff.ts";
import { extractEntry, readZip, type ZipEntry, ZipError } from "./zip.ts";
import { isBundleName } from "../updates/sources.ts";
import type {
  ConsoleChoice,
  ImportDeps,
  ImportHost,
  ImportItem,
  ImportPick,
  ImportResult,
  ImportSource,
  ImportStatus,
  Offer,
  Offers,
} from "./types.ts";

export const SCAN_LIMITS = { depth: 5, entries: 3000, items: 500 } as const;
/** Room that must stay free on the device after a file is in. */
export const SPARE_BYTES = 200 * 1024 * 1024;
const STAGING = ".staging";
const RESUME_DAYS = 7;
const PIECE_TRIES = 3;
/** Names that look like a game, so a broken or odd one is shown with why instead of hidden. */
const GAME_NAMES = new Set(
  "nes sfc smc gb gbc gba md gen smd sms gg pce z64 n64 v64 chd pbp cso iso cdi cue zip json".split(
    " ",
  ),
);

const consoleOf = (id: string): ConsoleChoice => ({ id, name: systemById(id)?.name ?? id });

export interface ImporterOptions {
  readonly romsDir: string;
  /** The inserted card's folder, or nothing. */
  readonly card?: () => Promise<string | undefined>;
  /** Bytes free where the ROMs are (tests). */
  readonly freeBytes?: () => Promise<number>;
  /** Tests: told about each block copied from a card, and may throw as a pulled card would. */
  readonly onCopy?: (done: number) => void;
}

const WINDOWS_NAMES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** A file name that is safe on every file system here, with the extension the content proves. */
export function cleanName(name: string, ext: string): string {
  const dot = name.lastIndexOf(".");
  let stem = (dot > 0 ? name.slice(0, dot) : name)
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 100);
  if (WINDOWS_NAMES.test(stem)) stem += "_";
  return `${stem || "game"}.${ext}`;
}

const shown = (s: string) => s.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 80) || "a file";

const hashFile = async (file: string): Promise<string> => {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
};

const exists = async (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

async function reader<T>(
  file: string,
  use: (read: (at: number, n: number) => Promise<Uint8Array>) => Promise<T>,
) {
  const handle = await open(file, "r");
  try {
    return await use(async (at, n) => {
      const b = Buffer.alloc(n);
      const { bytesRead } = await handle.read(b, 0, n, at);
      return b.subarray(0, bytesRead);
    });
  } finally {
    await handle.close();
  }
}

const sniffFile = (name: string, file: string, size: number): Promise<Sniffed> =>
  reader(file, (read) => sniff(name, size, read));

/** The files a `.cue` names, or null when it names none or any of them is a path. */
export function cueTracks(text: string): string[] | null {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*FILE\s+(?:"([^"]+)"|(\S+))\s+\S+\s*$/i.exec(line);
    if (!m) continue;
    const name = m[1] ?? m[2]!;
    // a name that would change on the way in would break the cue, and a path goes nowhere
    if (cleanName(name, extensionOf(name)) !== name) return null;
    if (!["bin", "img", "wav"].includes(extensionOf(name))) return null;
    names.push(name);
  }
  return names.length > 0 && names.length <= 99 && new Set(names).size === names.length
    ? names
    : null;
}

interface CardEntry {
  readonly path: string;
  readonly rel: string;
  readonly name: string;
  readonly size: number;
}

interface Found {
  readonly item: ImportItem;
  /** Card: the file, and a disc set's tracks. */
  readonly file?: CardEntry;
  readonly tracks?: readonly CardEntry[];
  readonly offer?: Offer;
}

/** A file on this device, checked and waiting for its name. */
interface Staged {
  readonly path: string;
  readonly name: string;
  readonly size: number;
}

class Stopped extends Error {}
/** A reason to tell the adult; anything else is "could not be copied". */
class Refused extends Error {}

export function createImporter(options: ImporterOptions, deps: ImportDeps): ReturnType<ImportHost> {
  const { romsDir } = options;
  const staging = join(romsDir, STAGING);
  const found = new Map<ImportSource, Map<string, Found>>();
  let offering: Offers | undefined;
  let status: ImportStatus = { running: false, finished: 0, total: 0, results: [] };
  let job: Promise<void> | undefined;
  let abort = new AbortController();

  const freeBytes =
    options.freeBytes ??
    (async () => {
      await mkdir(romsDir, { recursive: true });
      const s = await statfs(romsDir);
      return s.bavail * s.bsize;
    });

  /** What a crash or a power cut left: card copies always, downloads once they are old. */
  const sweep = async () => {
    for (const name of await readdir(staging).catch(() => [] as string[])) {
      const path = join(staging, name);
      const age = Date.now() - ((await stat(path).catch(() => undefined))?.mtimeMs ?? 0);
      if (!name.startsWith("home-") || age > RESUME_DAYS * 86_400_000)
        await rm(path, { recursive: true, force: true });
    }
  };
  const swept = sweep().catch(() => undefined);

  const temp = () => join(staging, `tmp-${randomUUID()}.part`);
  const stopping = () => {
    if (abort.signal.aborted || !deps.adult()) throw new Stopped();
  };
  const needRoom = async (bytes: number) => {
    if ((await freeBytes()) < bytes + SPARE_BYTES)
      throw new Refused("There isn't enough room on the device.");
  };

  // ---- looking ----

  async function walk(root: string): Promise<CardEntry[]> {
    const out: CardEntry[] = [];
    let seen = 0;
    const visit = async (dir: string, rel: string, depth: number): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const e of entries) {
        if (++seen > SCAN_LIMITS.entries) return;
        if (
          e.name.startsWith(".") ||
          e.name.startsWith("$") ||
          e.name === "System Volume Information"
        )
          continue;
        const path = join(dir, e.name);
        const r = rel ? `${rel}/${e.name}` : e.name;
        // links (and junctions) are neither: they are never followed
        if (e.isDirectory()) {
          if (depth < SCAN_LIMITS.depth) await visit(path, r, depth + 1);
        } else if (e.isFile()) {
          const info = await lstat(path).catch(() => undefined);
          if (info?.isFile()) out.push({ path, rel: r, name: e.name, size: info.size });
        }
      }
    };
    await visit(root, "", 0);
    return out;
  }

  /** The destination folder of a console, using the one already there whatever its case. */
  async function folderOf(system: string): Promise<string> {
    const names = await readdir(romsDir).catch(() => [] as string[]);
    return names.find((n) => n.toLowerCase() === system) ?? system;
  }

  /** The name in `dir` that matches, whatever its case. */
  const inDir = async (dir: string, name: string): Promise<string | undefined> =>
    (await readdir(dir).catch(() => [] as string[])).find(
      (n) => n.toLowerCase() === name.toLowerCase(),
    );

  async function sameAs(a: string, b: string): Promise<boolean> {
    const [x, y] = await Promise.all([stat(a), stat(b)]);
    return (
      x.isFile() && y.isFile() && x.size === y.size && (await hashFile(a)) === (await hashFile(b))
    );
  }

  async function itemFor(file: CardEntry, what: Sniffed): Promise<ImportItem | null> {
    const base = { key: file.rel, name: shown(file.name), size: file.size };
    const no = (kind: ImportItem["kind"], note: string): ImportItem => ({
      ...base,
      kind,
      state: "no",
      note,
    });
    if (what.kind === "unknown")
      return GAME_NAMES.has(extensionOf(file.name)) ? no("file", "Not a game file.") : null;
    if (what.kind === "zip")
      return file.size > ZIP_CAP ? no("zip", "Too big.") : { ...base, kind: "zip", state: "new" };
    if (what.kind === "bundle") {
      if (file.size > BUNDLE_CAP) return no("game", "Too big.");
      try {
        const raw = JSON.parse(await readFile(file.path, "utf8")) as Record<string, unknown>;
        if (raw.format !== "forge-bundle/1") return null;
        const title = (raw.text as Record<string, unknown> | undefined)?.["game.title"];
        return {
          ...base,
          name: typeof title === "string" ? shown(title) : base.name,
          kind: "game",
          state: "new",
        };
      } catch {
        return extensionOf(file.name) === "json" ? no("game", "It is damaged.") : null;
      }
    }
    if (what.kind === "cue") return null;
    const systems = what.kind === "rom" ? [what.system] : what.systems;
    if (file.size > Math.max(...systems.map((s) => ROM_CAPS[s] ?? 0)))
      return no("rom", "Too big for that console.");
    if (what.kind === "ambiguous")
      return { ...base, kind: "rom", state: "choose", choose: systems.map(consoleOf) };
    const dir = join(romsDir, await folderOf(what.system));
    const there = await inDir(dir, cleanName(file.name, what.ext));
    const here =
      there !== undefined && (await sameAs(file.path, join(dir, there)).catch(() => false));
    return { ...base, kind: "rom", system: consoleOf(what.system), state: here ? "here" : "new" };
  }

  async function scanCard(): Promise<Found[]> {
    const root = await options.card?.();
    if (!root) throw new ShellError("unavailable", "There's no card in the device.");
    // updates are the Updates screen's, not games
    const files = (await walk(root)).filter((f) => !isBundleName(f.name));
    const byRel = new Map(files.map((f) => [f.rel.toLowerCase(), f]));
    const out: Found[] = [];
    const taken = new Set<string>();
    // disc sets first, so their tracks aren't listed on their own
    for (const file of files) {
      if (extensionOf(file.name) !== "cue" || file.size > CUE_CAP) continue;
      const names = cueTracks(await readFile(file.path, "utf8").catch(() => ""));
      const folder = file.rel.slice(0, file.rel.length - file.name.length);
      const tracks = names?.map((n) => byRel.get(`${folder}${n}`.toLowerCase()));
      const base = { key: file.rel, name: shown(file.name), kind: "set" as const };
      taken.add(file.rel);
      if (!tracks || tracks.some((t) => !t)) {
        out.push({
          item: { ...base, size: file.size, state: "no", note: "Its track files aren't all here." },
          file,
        });
        continue;
      }
      const all = tracks as CardEntry[];
      for (const t of all) taken.add(t.rel);
      const size = all.reduce((n, t) => n + t.size, file.size);
      out.push({
        item:
          size > ROM_CAPS.psx!
            ? { ...base, size, state: "no", note: "Too big for that console." }
            : { ...base, size, system: consoleOf("psx"), state: "new" },
        file,
        tracks: all,
      });
    }
    for (const file of files) {
      if (out.length >= SCAN_LIMITS.items) break;
      if (taken.has(file.rel)) continue;
      const what = await sniffFile(file.name, file.path, file.size).catch((): Sniffed => ({
        kind: "unknown",
      }));
      const item = await itemFor(file, what);
      if (item) out.push({ item, file });
    }
    return out.slice(0, SCAN_LIMITS.items);
  }

  async function scanHome(): Promise<Found[]> {
    const home = await deps.offers();
    if (!home) throw new ShellError("unavailable", "Pair a home PC first.");
    let list: readonly Offer[];
    try {
      list = await home.offers.list();
    } catch (e) {
      throw new ShellError(
        "unavailable",
        e instanceof Error ? e.message : "That PC didn't answer.",
      );
    }
    offering = home.offers;
    const games = list.filter((o) => !isBundleName(o.name));
    return games.slice(0, SCAN_LIMITS.items).map((offer) => ({
      offer,
      item: {
        key: offer.id,
        name: shown(offer.name),
        size: offer.size,
        kind: "file",
        state: offer.size > ZIP_CAP ? "no" : "new",
        ...(offer.size > ZIP_CAP ? { note: "Too big." } : {}),
      },
    }));
  }

  // ---- bringing in ----

  const progress = (name: string, done: number, total: number) => {
    status = { ...status, current: { name, done, total } };
  };

  async function copyFrom(
    entry: CardEntry,
    target: string,
    cap: number,
    base: number,
    total: number,
    name: string,
  ) {
    let done = 0;
    const count = new Transform({
      transform(chunk: Buffer, _enc, next) {
        done += chunk.length;
        if (done > cap) return next(new Refused("It is bigger than it said."));
        try {
          options.onCopy?.(base + done);
        } catch (e) {
          return next(e as Error);
        }
        progress(name, base + done, total);
        next(null, chunk);
      },
    });
    await pipeline(
      createReadStream(entry.path),
      count,
      createWriteStream(target, { flags: "wx", mode: 0o600, flush: true }),
      { signal: abort.signal },
    );
    if (done !== entry.size) throw new Refused("The file changed while it was copied.");
    return done;
  }

  /** Fetches one offered file into staging, carrying on from what is already there. */
  async function fetchOffer(offer: Offer, offers: Offers): Promise<string> {
    const part = join(staging, `home-${offer.sha256}.part`);
    let have = (await stat(part).catch(() => undefined))?.size ?? 0;
    if (have > offer.size) {
      await rm(part, { force: true });
      have = 0;
    }
    await needRoom(offer.size - have);
    const handle = await open(part, "a", 0o600);
    try {
      while (have < offer.size) {
        stopping();
        const want = Math.min(MAX_PIECE_BYTES, offer.size - have);
        let piece: Uint8Array | undefined;
        for (let attempt = 1; !piece; attempt++) {
          try {
            const got = await offers.piece(offer.id, have, want);
            if (got.length === 0 || got.length > want) throw new Error("a short answer");
            piece = got;
          } catch (e) {
            if (attempt >= PIECE_TRIES) {
              const why = e instanceof Error ? e.message : "";
              throw new Refused(
                /changed/i.test(why)
                  ? "That file changed on the PC. Add it again there."
                  : "The connection to the PC broke. Try again to carry on.",
              );
            }
          }
        }
        stopping();
        await handle.write(piece);
        have += piece.length;
        progress(shown(offer.name), have, offer.size);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    if ((await hashFile(part)) !== offer.sha256) {
      await rm(part, { force: true });
      throw new Refused("It didn't arrive whole. Try again.");
    }
    return part;
  }

  /** Gives a staged file its name. A link fails if the name is taken, so nothing is overwritten. */
  async function put(from: string, to: string): Promise<void> {
    await chmod(from, 0o600);
    try {
      await link(from, to);
      await unlink(from);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST" || (await exists(to))) throw e;
      await rename(from, to); // a file system without links
    }
  }

  const added = (system: string): string | undefined =>
    ["n64", "dreamcast", "psp"].includes(system)
      ? "Can't be played on this device yet."
      : undefined;

  async function placeRom(
    staged: Staged,
    system: string,
    ext: string,
  ): Promise<Omit<ImportResult, "key">> {
    const name = shown(staged.name);
    if (staged.size > (ROM_CAPS[system] ?? 0))
      return { name, state: "failed", note: "Too big for that console." };
    const folder = await folderOf(system);
    const dir = join(romsDir, folder);
    await mkdir(dir, { recursive: true });
    const first = cleanName(staged.name, ext);
    const stem = first.slice(0, -(ext.length + 1));
    let target = first;
    for (let n = 2; ; n++) {
      const there = await inDir(dir, target);
      if (there === undefined) break;
      if (await sameAs(staged.path, join(dir, there)).catch(() => false))
        return { name, state: "here", note: "Already here." };
      if (n > 99) return { name, state: "failed", note: "Too many files with that name." };
      target = `${stem} (${n}).${ext}`;
    }
    // Before the file appears: an approval left behind by an older file must not fall on this one.
    await deps.forgetRom(`${system}/${target}`);
    stopping();
    await put(staged.path, join(dir, target));
    const note = added(system);
    return { name, state: "added", ...(note ? { note } : {}) };
  }

  /** A disc set: its own folder, built in staging and renamed there in one step. */
  async function placeSet(
    cue: Staged,
    tracks: readonly Staged[],
  ): Promise<Omit<ImportResult, "key">> {
    const name = shown(cue.name);
    const cueName = cleanName(cue.name, "cue");
    const stem = cueName.slice(0, -4);
    const folder = await folderOf("psx");
    const dir = join(romsDir, folder);
    await mkdir(dir, { recursive: true });
    const files = [{ ...cue, name: cueName }, ...tracks];
    let target = stem;
    for (let n = 2; ; n++) {
      const there = await inDir(dir, target);
      if (there === undefined) break;
      let same = true;
      for (const f of files)
        same &&= await sameAs(f.path, join(dir, there, f.name)).catch(() => false);
      if (same) return { name, state: "here", note: "Already here." };
      if (n > 99) return { name, state: "failed", note: "Too many files with that name." };
      target = `${stem} (${n})`;
    }
    const built = join(staging, `tmp-${randomUUID()}`);
    await mkdir(built, { mode: 0o700 });
    try {
      for (const f of files) await put(f.path, join(built, f.name));
      await deps.forgetRom(`psx/${target}/${cueName}`);
      stopping();
      await rename(built, join(dir, target));
    } finally {
      await rm(built, { recursive: true, force: true });
    }
    return { name, state: "added" };
  }

  async function addBundle(staged: Staged): Promise<Omit<ImportResult, "key">> {
    const name = shown(staged.name);
    if (staged.size > BUNDLE_CAP) return { name, state: "failed", note: "Too big." };
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(staged.path, "utf8"));
    } catch {
      return { name, state: "failed", note: "It is damaged." };
    }
    stopping();
    const out = await deps.addGame(raw);
    return {
      name: shown(out.title),
      state: out.state,
      ...(out.state === "here" ? { note: "Already here." } : {}),
    };
  }

  /** A whole, staged file that isn't a zip or part of a set. */
  async function landOne(
    staged: Staged,
    system: string | undefined,
  ): Promise<Omit<ImportResult, "key">> {
    const name = shown(staged.name);
    const what = await sniffFile(staged.name, staged.path, staged.size);
    if (what.kind === "rom") return placeRom(staged, what.system, what.ext);
    if (what.kind === "bundle") return addBundle(staged);
    if (what.kind === "ambiguous") {
      if (system !== undefined && what.systems.includes(system))
        return placeRom(staged, system, what.ext);
      return {
        name,
        state: "choose",
        note: "Which console is it for?",
        choose: what.systems.map(consoleOf),
      };
    }
    if (what.kind === "cue")
      return { name, state: "failed", note: "Put the cue and its tracks in one zip." };
    return { name, state: "failed", note: "Not a game file." };
  }

  async function landZip(
    zip: string,
    key: string,
    system: string | undefined,
  ): Promise<ImportResult[]> {
    const entries = (await readZip(zip)).filter(
      (e) => !e.name.startsWith(".") && !e.path.startsWith("__MACOSX/"),
    );
    const results: ImportResult[] = [];
    const out = async (e: ZipEntry): Promise<Staged> => {
      await needRoom(e.size);
      const path = temp();
      await extractEntry(zip, e, path, abort.signal);
      return { path, name: e.name, size: e.size };
    };
    const byPath = new Map(entries.map((e) => [e.path.toLowerCase(), e]));
    const taken = new Set<ZipEntry>();
    const one = async (
      label: string,
      path: string,
      run: () => Promise<Omit<ImportResult, "key">>,
    ) => {
      stopping();
      try {
        results.push({ key: `${key}!${path}`, ...(await run()) });
      } catch (e) {
        if (e instanceof Stopped || abort.signal.aborted) throw new Stopped();
        results.push({ key: `${key}!${path}`, name: shown(label), state: "failed", note: why(e) });
      }
    };
    for (const e of entries.filter((x) => extensionOf(x.name) === "cue" && x.size <= CUE_CAP)) {
      taken.add(e);
      await one(e.name, e.path, async () => {
        const made: Staged[] = [];
        try {
          const cue = await out(e);
          made.push(cue);
          const names = cueTracks(await readFile(cue.path, "utf8"));
          const folder = e.path.slice(0, e.path.length - e.name.length);
          const tracks = names?.map((n) => byPath.get(`${folder}${n}`.toLowerCase()));
          if (!tracks || tracks.some((t) => !t))
            throw new Refused("Its track files aren't all here.");
          if ((tracks as ZipEntry[]).reduce((n, t) => n + t.size, e.size) > ROM_CAPS.psx!)
            throw new Refused("Too big for that console.");
          for (const t of tracks as ZipEntry[]) {
            taken.add(t);
            made.push(await out(t));
          }
          return await placeSet(cue, made.slice(1));
        } finally {
          for (const s of made) await rm(s.path, { force: true });
        }
      });
    }
    for (const e of entries) {
      if (taken.has(e)) continue;
      // a zip inside a zip is not opened
      if (extensionOf(e.name) === "zip" || !GAME_NAMES.has(extensionOf(e.name))) continue;
      await one(e.name, e.path, async () => {
        const staged = await out(e);
        try {
          return await landOne(staged, system);
        } finally {
          await rm(staged.path, { force: true });
        }
      });
    }
    if (results.length === 0)
      results.push({ key, name: "zip", state: "failed", note: "There are no game files in it." });
    return results;
  }

  const why = (e: unknown): string => {
    if (e instanceof Refused || e instanceof ShellError) return e.message;
    if (e instanceof ZipError) return `The zip can't be opened: ${e.message}.`;
    const code = (e as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOSPC") return "There isn't enough room on the device.";
    return "It couldn't be copied. Is the card still in?";
  };

  async function one(
    source: ImportSource,
    f: Found,
    system: string | undefined,
  ): Promise<ImportResult[]> {
    const key = f.item.key;
    const made: string[] = [];
    try {
      await mkdir(staging, { recursive: true, mode: 0o700 });
      let staged: Staged;
      if (source === "home") {
        const offer = f.offer!;
        const part = await fetchOffer(offer, offering!);
        staged = { path: part, name: offer.name, size: offer.size };
      } else {
        const entries = [f.file!, ...(f.tracks ?? [])];
        const total = entries.reduce((n, e) => n + e.size, 0);
        await needRoom(total);
        const copies: Staged[] = [];
        let done = 0;
        for (const e of entries) {
          const path = temp();
          made.push(path);
          done += await copyFrom(e, path, e.size, done, total, f.item.name);
          copies.push({ path, name: e.name, size: e.size });
        }
        if (f.item.kind === "set")
          return [{ key, ...(await placeSet(copies[0]!, copies.slice(1))) }];
        staged = copies[0]!;
      }
      stopping();
      const what = await sniffFile(staged.name, staged.path, staged.size);
      const results =
        what.kind === "zip"
          ? await landZip(staged.path, key, system)
          : [{ key, ...(await landOne(staged, system)) }];
      // a download waiting for the adult to name its console is kept, so it isn't fetched twice
      if (source === "home" && !results.some((r) => r.state === "choose")) made.push(staged.path);
      if (source === "home")
        await offering!
          .done(
            f.offer!.id,
            results.every((r) => r.state !== "failed"),
          )
          .catch(() => undefined);
      return results;
    } catch (e) {
      if (e instanceof Stopped || abort.signal.aborted) {
        if (source === "home") made.push(join(staging, `home-${f.offer!.sha256}.part`));
        return [{ key, name: f.item.name, state: "stopped" }];
      }
      return [{ key, name: f.item.name, state: "failed", note: why(e) }];
    } finally {
      for (const path of made) await rm(path, { force: true }).catch(() => undefined);
    }
  }

  return {
    async sources() {
      const [card, home] = await Promise.all([
        options.card?.().catch(() => undefined),
        deps.offers().catch(() => null),
      ]);
      const reachable = home
        ? await home.offers.list().then(
            () => true,
            () => false,
          )
        : false;
      return {
        card: { present: card !== undefined },
        home: { paired: home !== null, reachable, ...(home ? { name: home.name } : {}) },
      };
    },

    async scan(source) {
      if (status.running) throw new ShellError("invalid", "An import is still running.");
      await swept;
      const list = source === "card" ? await scanCard() : await scanHome();
      found.set(source, new Map(list.map((f) => [f.item.key, f])));
      return list.map((f) => f.item);
    },

    async start(source, picks) {
      if (status.running) throw new ShellError("invalid", "An import is still running.");
      const known = found.get(source);
      const chosen: [Found, string | undefined][] = picks.map((p: ImportPick) => {
        const f = known?.get(p.key);
        if (!f || f.item.state === "no")
          throw new ShellError("not-found", "Look again: that file isn't in the list.");
        return [f, p.system];
      });
      abort = new AbortController();
      status = { running: true, finished: 0, total: chosen.length, results: [] };
      job = (async () => {
        await swept;
        for (const [f, system] of chosen) {
          if (abort.signal.aborted) break;
          const results = await one(source, f, system);
          status = {
            ...status,
            finished: status.finished + 1,
            results: [...status.results, ...results],
          };
        }
        const { current: _gone, ...rest } = status;
        void _gone;
        status = { ...rest, running: false };
      })();
      return status;
    },

    status: () => status,

    async cancel() {
      abort.abort();
      await job;
    },
  };
}

/** For a host: `createShell({ imports: importHost({ romsDir, card }) })`. */
export const importHost =
  (options: ImporterOptions): ImportHost =>
  (deps) =>
    createImporter(options, deps);
