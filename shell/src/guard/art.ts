/**
 * Which picture and model files a kid-made game may carry (session 15). After the art check passes
 * a set of files, the AI service leaves a stamp here: the hashes of exactly those files. A game
 * may carry files that are all in one stamp, plus any an adult let in by hand, one file at a time.
 *
 * The bundle never says so itself, and a session can only ask. Damaged records, a stamp from
 * another version of the check and a file nobody stamped all mean no.
 */
import type { KeyValueStore } from "@forge/platform";
import { ShellError, isRecord, parseJson } from "../errors.ts";

/**
 * The art check this device trusts. Raised whenever the check gets stricter in a way old stamps
 * can't stand for; `ART_CHECK` in the AI service must say the same (a test holds them together).
 */
export const ART_CHECK_VERSION = 1;

export interface ArtStamp {
  readonly checkVersion: number;
  /** SHA-256 of each file, as a package's manifest gives it. */
  readonly assets: readonly string[];
  /**
   * Files of a game these join. The guard adds them only when one stamp of its own already covers
   * them all, so nothing unchecked gets in this way.
   */
  readonly with?: readonly string[];
}

const STAMPS = "art/stamps";
const ALLOWED = "art/allowed";
/** More than a child makes in years; the oldest go first. */
const MAX_STAMPS = 4000;
const MAX_ASSETS = 300;
const HASH = /^[0-9a-f]{64}$/;
const isHash = (v: unknown): v is string => typeof v === "string" && HASH.test(v);

const hashList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.length <= MAX_ASSETS && v.every(isHash);

export interface ArtRecords {
  stamp(stamp: ArtStamp): Promise<void>;
  allow(hash: string, allowed: boolean): Promise<void>;
  covers(assets: readonly string[]): Promise<boolean>;
}

export function createArtRecords(store: KeyValueStore, now: () => number): ArtRecords {
  const list = async (key: string): Promise<unknown[]> => {
    const raw = parseJson(await store.get(key));
    return Array.isArray(raw) ? raw : [];
  };
  /** Whether one stamp covers all of these. */
  const stamped = async (files: readonly string[]): Promise<boolean> => {
    if (files.length === 0) return true;
    for (const s of await list(STAMPS)) {
      if (!isRecord(s) || s.v !== ART_CHECK_VERSION || !hashList(s.assets)) continue;
      const own = new Set(s.assets);
      if (files.every((h) => own.has(h))) return true;
    }
    return false;
  };
  return {
    async stamp(s) {
      if (!isRecord(s) || s.checkVersion !== ART_CHECK_VERSION || !hashList(s.assets))
        throw new ShellError("invalid", "That isn't an art-check stamp.");
      const joined: string[] = [];
      if (s.with !== undefined) {
        if (!hashList(s.with)) throw new ShellError("invalid", "That isn't an art-check stamp.");
        const byHand = new Set(await list(ALLOWED));
        // a file let in by hand stays that: it must not outlive the adult's yes in a stamp
        const rest = s.with.filter((h) => !byHand.has(h));
        if (!(await stamped(rest)))
          throw new ShellError("invalid", "That isn't an art-check stamp.");
        joined.push(...rest);
      }
      const assets = [...new Set([...s.assets, ...joined])].sort();
      if (!hashList(assets)) throw new ShellError("invalid", "That isn't an art-check stamp.");
      const same = JSON.stringify(assets);
      const others = (await list(STAMPS)).filter(
        (o) => !isRecord(o) || JSON.stringify(o.assets) !== same || o.v !== ART_CHECK_VERSION,
      );
      const next = [...others, { v: ART_CHECK_VERSION, at: now(), assets }].slice(-MAX_STAMPS);
      await store.set(STAMPS, JSON.stringify(next));
    },
    async allow(hash, allowed) {
      if (!isHash(hash)) throw new ShellError("invalid", "Not a valid request.");
      const was = (await list(ALLOWED)).filter((h) => isHash(h) && h !== hash);
      await store.set(ALLOWED, JSON.stringify(allowed ? [...was, hash] : was));
    },
    async covers(assets) {
      if (!hashList(assets)) return false;
      const byHand = new Set(await list(ALLOWED));
      const rest = assets.filter((h) => !byHand.has(h));
      return stamped(rest);
    },
  };
}
