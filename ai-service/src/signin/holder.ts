/**
 * The sign-in while it is in use. Claude Code wants it as a file, so it is written to a private
 * folder (in memory on the device) for as long as a run needs it and deleted after the last one.
 * Parallel runs share the folder, so the program's own lock orders refreshes.
 *
 * A refresh replaces the tokens, and the old ones stop working. Whatever the program leaves in
 * the file is reported to `changed` with the hash of what was stored, so the store can take it
 * only if it still holds that one: a sign-out or a new sign-in is never undone.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CREDENTIALS_FILE, credentialHash, credentialState } from "./credentials.ts";

/** One run's use of the sign-in. */
export interface ClaudeLease {
  readonly configDir: string;
  /** `ended`: Anthropic refused this sign-in during the run. */
  release(ended?: boolean): Promise<void>;
}

/** A sign-in as a key source hands it out. `open` gives null when nobody is signed in. */
export interface ClaudeLogin {
  open(): Promise<ClaudeLease | null>;
}

/** `was` is the hash of the stored credential; `next` replaces it, or null when it has ended. */
export type SignInChanged = (was: string, next: string | null) => Promise<void>;

export interface SignInHolder {
  login(credentials: string | undefined, changed: SignInChanged): ClaudeLogin;
}

interface Folder {
  readonly dir: string;
  /** The latest credential seen in this folder. */
  latest: string;
  /** Hash of what the store holds, as far as we know. */
  stored: string;
  ended: boolean;
  users: number;
  /** Every credential hash this folder has stood for. */
  readonly hashes: Set<string>;
  changed: SignInChanged;
}

export interface HolderOptions {
  /** Where the folders go. Made if missing. */
  readonly baseDir: string;
  /** How often a folder in use is looked at (a long build may outlive a token). */
  readonly everyMs?: number;
}

export function createSignInHolder(options: HolderOptions): SignInHolder {
  const folders = new Set<Folder>();
  /** Old hash -> the credential that replaced it, so a stale copy is never used again. */
  const replaced = new Map<string, string>();
  const gone = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const locked = <T>(run: () => Promise<T>): Promise<T> => {
    const out = queue.then(run, run);
    queue = out.catch(() => undefined);
    return out;
  };

  async function sync(folder: Folder, ended = false): Promise<void> {
    if (folder.ended) return;
    const text = await readFile(join(folder.dir, CREDENTIALS_FILE), "utf8").catch(() => undefined);
    const state = text === undefined ? "invalid" : credentialState(text);
    if (ended || state === "ended") {
      folder.ended = true;
      for (const h of folder.hashes) gone.add(h);
      await folder.changed(folder.stored, null).catch(() => undefined);
      return;
    }
    // a half-written file is read again next time
    if (state !== "ok" || text === undefined) return;
    folder.latest = text;
    const hash = credentialHash(text);
    if (hash === folder.stored) return;
    for (const h of folder.hashes) replaced.set(h, text);
    folder.hashes.add(hash);
    try {
      await folder.changed(folder.stored, text);
      folder.stored = hash;
    } catch {
      /* not kept: tried again at the next look */
    }
  }

  function watch(): void {
    if (timer || folders.size === 0) return;
    timer = setInterval(() => {
      void locked(async () => {
        for (const f of folders) await sync(f);
      });
    }, options.everyMs ?? 30_000);
    timer.unref?.();
  }

  async function open(credentials: string, changed: SignInChanged): Promise<ClaudeLease | null> {
    const asked = credentialHash(credentials);
    if (gone.has(asked) || credentialState(credentials) !== "ok") return null;
    let folder = [...folders].find((f) => !f.ended && f.hashes.has(asked));
    if (!folder) {
      const latest = replaced.get(asked) ?? credentials;
      await mkdir(options.baseDir, { recursive: true, mode: 0o700 });
      const dir = await mkdtemp(join(options.baseDir, "c-"));
      await writeFile(join(dir, CREDENTIALS_FILE), latest, { mode: 0o600 });
      folder = {
        dir,
        latest,
        stored: asked,
        ended: false,
        users: 0,
        hashes: new Set([asked, credentialHash(latest)]),
        changed,
      };
      folders.add(folder);
    }
    const held = folder;
    held.changed = changed;
    held.users++;
    // the store may still hold an older copy (an earlier write-back failed)
    if (asked !== credentialHash(held.latest)) held.stored = asked;
    await sync(held);
    watch();
    let released = false;
    return {
      configDir: held.dir,
      release: (ended = false) =>
        locked(async () => {
          if (released) return;
          released = true;
          await sync(held, ended);
          if (--held.users > 0) return;
          folders.delete(held);
          await rm(held.dir, { recursive: true, force: true }).catch(() => undefined);
          if (folders.size === 0 && timer) {
            clearInterval(timer);
            timer = undefined;
          }
        }),
    };
  }

  return {
    login: (credentials, changed) => ({
      open: () =>
        locked(async () => (credentials === undefined ? null : open(credentials, changed))),
    }),
  };
}
