/**
 * The place behind a game that stays on one screen (session 15): a shop behind a candy board, a
 * library behind a card table. An artist may paint it whole. It is handled like a look, so a
 * drawing of it is kept, checked and thrown away by the same code as a hero's.
 */
import type { BackgroundsFile, Look, LooksFile } from "@forge/game-lib";

/** The screen in tiles, and the painting's size in drawing units. */
const [W, H] = [16, 9];
export const PLACE_UNITS = [384, 216] as const;
const MARK = -990;
const PREFIX = "place.";

export const placeId = (background: string): string => `${PREFIX}${background}`;
export const isPlace = (look: Look): boolean =>
  look.parts.length === 1 && look.parts[0]!.z === MARK;

const placeLook = (bg: BackgroundsFile[string]): Look =>
  ({
    parts: [
      { z: MARK, shapes: [{ t: "rect", x: -W / 2, y: -H, w: W, h: H, fill: bg.sky[0] }] },
      // what else the background says, so that a changed one is painted again
    ],
    ...{ was: bg.layers.map((l) => `${l.kind} ${l.color}`).join() },
  }) as unknown as Look;

/** A game of its own whose camera doesn't move over the world. */
export function onOneScreen(family: string, sources: Readonly<Record<string, string>>): boolean {
  if (family !== "custom") return false;
  const code = Object.values(sources).join("\n");
  return /\bview:\s*"flat"/.test(code) && !/\.follow\(/.test(code);
}

/** The places of a game as looks, in the order its levels show them. */
export function placesOf(
  family: string,
  sources: Readonly<Record<string, string>>,
  files: readonly { readonly schema: string; readonly value: unknown }[],
): LooksFile {
  if (!onOneScreen(family, sources)) return {};
  const all = Object.assign(
    {},
    ...files.filter((f) => f.schema === "backgrounds").map((f) => f.value),
  ) as BackgroundsFile;
  const levels = JSON.stringify(
    files.filter((f) => f.schema.endsWith(".level")).map((f) => f.value),
  );
  const first = (id: string) => {
    const at = levels.indexOf(`"${id}"`);
    return at < 0 ? Infinity : at;
  };
  return Object.fromEntries(
    Object.entries(all)
      .filter(([, bg]) => Array.isArray(bg?.layers) && Array.isArray(bg?.sky))
      .sort(([a], [b]) => (first(a) === first(b) ? 0 : first(a) - first(b)))
      .map(([id, bg]) => [placeId(id), placeLook(bg)]),
  );
}
