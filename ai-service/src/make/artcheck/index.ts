/**
 * The art check for games made in kid mode (session 15, `docs/plans/session-15.md` section 7).
 * Every picture goes through code first and then past a judge that can see, and only files that
 * pass both may be in the game; the guard keeps their hashes, and the shell refuses any others.
 * No answer is never a yes: a judge that is missing, refuses, breaks off, skips a picture or
 * talks about one it wasn't shown passes nothing it was asked about.
 */
import { deflateSync } from "node:zlib";
import { encodePng } from "@forge/art-kit";
import type { Painted } from "../../art/core.ts";
import type { ToolDef } from "../../types.ts";
import { cleaned } from "./code.ts";
import { type ItemVerdict, CHECK_SYSTEM, checkPrompt, checkTools } from "./judge.ts";
import { type CheckSheet, type SheetItem, checkSheets } from "./sheets.ts";

/** What this check is worth; the guard trusts only its own number (`ART_CHECK_VERSION`). */
export const ART_CHECK = 1;

export interface ArtStamp {
  readonly checkVersion: number;
  readonly assets: readonly string[];
  /** Files of a finished game these join; the guard makes sure it passed them before. */
  readonly with?: readonly string[];
}
/** Keeps a stamp where a game can't reach it. Throws when it couldn't be kept. */
export type StampArt = (stamp: ArtStamp) => Promise<void>;

/** Runs the judge once. Throws, or calls no tool, when there is no answer. */
export type AskJudge = (request: {
  readonly system: string;
  readonly prompt: string;
  readonly images: readonly string[];
  readonly tools: ToolDef[];
}) => Promise<void>;

export interface Checked {
  /** Pictures that passed, written again from their pixels. */
  readonly passed: ReadonlyMap<string, Painted>;
  /** Why each of the others didn't. */
  readonly failed: ReadonlyMap<string, string>;
}

const AT_ONCE = 4;
const TRIES = 2;

export async function checkArt(
  pictures: readonly (readonly [string, Painted])[],
  look: AskJudge,
): Promise<Checked> {
  const passed = new Map<string, Painted>();
  const failed = new Map<string, string>();
  const items: SheetItem[] = [];
  for (const [key, p] of pictures) {
    const c = cleaned(p);
    if (typeof c === "string") failed.set(key, c);
    else items.push({ key, ...c });
  }
  const sheets = checkSheets(items);
  const answers = new Map<CheckSheet, ReadonlyMap<number, ItemVerdict>>();
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, sheets.length) }, async () => {
      while (next < sheets.length) {
        const s = sheets[next++]!;
        answers.set(s, await judge(s, look));
      }
    }),
  );
  for (const it of items) {
    const on = sheets.flatMap((s) =>
      [...s.items].filter(([, k]) => k === it.key).map(([n]) => answers.get(s)?.get(n)),
    );
    const bad = on.find((v) => v && v.faults.length);
    if (bad) failed.set(it.key, `${bad.faults.join(", ")}: ${bad.why ?? bad.sees}`);
    else if (on.length === 0 || on.some((v) => !v)) failed.set(it.key, NOT_LOOKED);
    else passed.set(it.key, it.painted);
  }
  return { passed, failed };
}

/** The reason of a picture nobody answered for: it may be asked about again. */
export const NOT_LOOKED = "nobody could look at it";

/** A whole answer for a sheet, or none at all. */
async function judge(s: CheckSheet, look: AskJudge): Promise<ReadonlyMap<number, ItemVerdict>> {
  const numbers = [...s.items.keys()];
  const image = Buffer.from(encodePng(s.picture, (d) => new Uint8Array(deflateSync(d)))).toString(
    "base64",
  );
  // a fault seen in a try that was otherwise no good still counts
  const faults = new Map<number, ItemVerdict>();
  for (let i = 0; i < TRIES; i++) {
    const state: { verdicts?: readonly ItemVerdict[] } = {};
    try {
      await look({
        system: CHECK_SYSTEM,
        prompt: checkPrompt(numbers),
        images: [image],
        tools: checkTools(state),
      });
    } catch {
      continue;
    }
    const got = new Map<number, ItemVerdict>();
    let sound = state.verdicts !== undefined;
    for (const v of state.verdicts ?? []) {
      if (!s.items.has(v.n)) sound = false;
      else if (v.faults.length) faults.set(v.n, v);
      if (!got.has(v.n)) got.set(v.n, v);
    }
    if (sound && numbers.every((n) => got.has(n)))
      return new Map(numbers.map((n) => [n, faults.get(n) ?? got.get(n)!]));
  }
  return faults;
}
