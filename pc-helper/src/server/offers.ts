/**
 * The files an adult put on the PC for the handheld to fetch (session 20). The handheld only ever
 * names a file by its random id. A file is offered only while it is still the very file that was
 * added: a regular file at the same real path (no symlink or junction swapped in anywhere on the
 * way), with the same size and time. It is checked again as it is opened, every time.
 */
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  MAX_OFFERED_FILES,
  MAX_OFFERED_SIZE,
  MAX_PIECE_BYTES,
  type OfferedFile,
} from "@forge/home-link";
import type { Store } from "./store.ts";

export interface StoredOffer extends OfferedFile {
  /** Where the file really is, links resolved, as it was when it was added. */
  readonly path: string;
  readonly mtimeMs: number;
}

export type OfferState = "waiting" | "sending" | "received" | "refused" | "changed";

export interface OfferView {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly state: OfferState;
  /** Bytes a handheld has asked for so far. */
  readonly sent: number;
}

export type Piece =
  | { readonly ok: true; readonly data: Buffer }
  | { readonly ok: false; readonly why: "gone" | "changed" };

export interface Offers {
  /** Adds files; says how many were added and why the others weren't. */
  add(paths: readonly string[]): Promise<{ added: number; refused: string[] }>;
  remove(id: string): void;
  /** What a handheld may see now: only files that are still the very ones that were added. */
  list(): Promise<OfferedFile[]>;
  views(): OfferView[];
  piece(id: string, offset: number, length: number): Promise<Piece>;
  done(id: string, ok: boolean): boolean;
}

const label = (name: string) => name.replace(/[\p{Cc}]/gu, "").slice(0, 160) || "file";

/** The file as it is now, or null when it is not a plain file at its own real path. */
async function plain(path: string) {
  try {
    const info = await lstat(path);
    if (!info.isFile()) return null;
    // a junction or link anywhere above it would give another real path
    if ((await realpath(path)) !== path) return null;
    return info;
  } catch {
    return null;
  }
}

export function createOffers(store: Store, onChange: () => void = () => undefined): Offers {
  const progress = new Map<string, { state: OfferState; sent: number }>();
  const all = () => store.get().offers;
  const same = async (o: StoredOffer) => {
    const now = await plain(o.path);
    return now && now.size === o.size && now.mtimeMs === o.mtimeMs ? now : null;
  };
  const mark = (id: string, state: OfferState, sent?: number) => {
    const was = progress.get(id);
    if (was?.state === state && (sent === undefined || sent === was.sent)) return;
    progress.set(id, { state, sent: sent ?? was?.sent ?? 0 });
    onChange();
  };

  return {
    async add(paths) {
      let added = 0;
      const refused: string[] = [];
      for (const given of paths) {
        const name = label(basename(given));
        const no = (why: string) => refused.push(`${name}: ${why}`);
        try {
          if (all().length >= MAX_OFFERED_FILES) {
            no("the list is full");
            continue;
          }
          const info = await lstat(resolve(given));
          if (info.isSymbolicLink() || !info.isFile()) {
            no("only ordinary files can be sent");
            continue;
          }
          const path = await realpath(resolve(given));
          const real = await plain(path);
          if (!real) {
            no("only ordinary files can be sent");
            continue;
          }
          if (real.size <= 0 || real.size > MAX_OFFERED_SIZE) {
            no(real.size <= 0 ? "it is empty" : "it is too big");
            continue;
          }
          const hash = createHash("sha256");
          await pipeline(createReadStream(path), hash);
          const offer: StoredOffer = {
            id: randomBytes(16).toString("hex"),
            name,
            size: real.size,
            sha256: hash.digest("hex"),
            path,
            mtimeMs: real.mtimeMs,
          };
          store.update((d) => ({
            ...d,
            offers: [...d.offers.filter((o) => o.path !== path), offer],
          }));
          added++;
        } catch {
          no("it can't be read");
        }
      }
      onChange();
      return { added, refused };
    },
    remove(id) {
      store.update((d) => ({ ...d, offers: d.offers.filter((o) => o.id !== id) }));
      progress.delete(id);
      onChange();
    },
    async list() {
      const out: OfferedFile[] = [];
      for (const o of all()) {
        if (!(await same(o))) mark(o.id, "changed");
        else out.push({ id: o.id, name: o.name, size: o.size, sha256: o.sha256 });
      }
      return out;
    },
    views: () =>
      all().map(({ id, name, size }) => ({
        id,
        name,
        size,
        state: progress.get(id)?.state ?? "waiting",
        sent: progress.get(id)?.sent ?? 0,
      })),
    async piece(id, offset, length) {
      const offer = all().find((o) => o.id === id);
      if (!offer) return { ok: false, why: "gone" };
      const changed = (): Piece => {
        mark(id, "changed");
        return { ok: false, why: "changed" };
      };
      const before = await same(offer);
      if (!before) return changed();
      const handle = await open(offer.path, "r").catch(() => null);
      if (!handle) return changed();
      try {
        // what was opened is what was just looked at
        const opened = await handle.stat();
        if (opened.ino !== before.ino || opened.dev !== before.dev || opened.size !== offer.size)
          return changed();
        const want = Math.max(0, Math.min(length, MAX_PIECE_BYTES, offer.size - offset));
        const data = Buffer.alloc(want);
        const { bytesRead } = await handle.read(data, 0, want, offset);
        const sent = offset + bytesRead;
        mark(id, "sending", sent);
        return { ok: true, data: data.subarray(0, bytesRead) };
      } finally {
        await handle.close();
      }
    },
    done(id, ok) {
      if (!all().some((o) => o.id === id)) return false;
      mark(id, ok ? "received" : "refused");
      return true;
    },
  };
}
