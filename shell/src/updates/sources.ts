/** The two places updates come from today: the card, and the paired home PC. */
import { createHash } from "node:crypto";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { MAX_PIECE_BYTES, type OfferedFile } from "@forge/home-link";
import type { UpdateOffer, UpdateSource } from "./types.ts";

export const isBundleName = (name: string) => name.toLowerCase().endsWith(".raucb");

/** The most a bundle may be. A system slot is far smaller. */
export const MAX_BUNDLE_BYTES = 1536 * 1024 * 1024;

const keyOf = (parts: readonly (string | number)[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);

/** `*.raucb` in the card's top folder. Links are not followed. */
export function cardSource(card: () => Promise<string | undefined>): UpdateSource {
  return {
    id: "card",
    async find() {
      const root = await card().catch(() => undefined);
      if (root === undefined) return [];
      const out: UpdateOffer[] = [];
      for (const name of (await readdir(root).catch(() => [])).filter(isBundleName).sort()) {
        const s = await lstat(join(root, name)).catch(() => undefined);
        if (!s?.isFile() || s.size <= 0 || s.size > MAX_BUNDLE_BYTES) continue;
        out.push({
          key: keyOf(["card", name, s.size, Math.round(s.mtimeMs)]),
          ref: name,
          name,
          size: s.size,
        });
      }
      return out;
    },
    async read(offer, at, length) {
      const root = await card();
      if (root === undefined) throw new Error("the card is gone");
      const file = await open(join(root, offer.ref), "r");
      try {
        const piece = Buffer.alloc(Math.min(length, MAX_PIECE_BYTES));
        const { bytesRead } = await file.read(piece, 0, piece.length, at);
        return piece.subarray(0, bytesRead);
      } finally {
        await file.close();
      }
    },
  };
}

export interface HomeOffers {
  list(): Promise<readonly OfferedFile[]>;
  piece(id: string, offset: number, length: number): Promise<Uint8Array>;
  done(id: string, ok: boolean): Promise<void>;
}

/** The `.raucb` files on Forge Home's Send page, over the pinned channel. */
export function homeSource(home: () => Promise<HomeOffers | null>): UpdateSource {
  const need = async () => {
    const offers = await home();
    if (!offers) throw new Error("no home PC is paired");
    return offers;
  };
  return {
    id: "home",
    async find() {
      const offers = await home().catch(() => null);
      if (!offers) return [];
      return (await offers.list().catch(() => []))
        .filter((f) => isBundleName(f.name) && f.size <= MAX_BUNDLE_BYTES)
        .map((f) => ({
          key: keyOf(["home", f.sha256, f.size]),
          ref: f.id,
          name: f.name,
          size: f.size,
          sha256: f.sha256,
        }));
    },
    read: async (offer, at, length) => (await need()).piece(offer.ref, at, length),
    done: async (offer, ok) => (await need()).done(offer.ref, ok),
  };
}
