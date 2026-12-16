/**
 * A picture a player drew by hand (session 15, M8): a square of numbered colours, written as
 * runs. It is not an image file, so there is nothing in it but the pixels: no name, no date, no
 * place. The launcher draws it, the shell keeps it, and the AI service makes a game's hero of it.
 */
export const DRAWING_SIDE = 512;
export const DRAWING_COLOURS = 24;
/** The longest a drawing may be as text. A busy one is about a tenth of this. */
export const DRAWING_CHARS = 600_000;

export interface Drawing {
  readonly v: 1;
  /** Colours by number, from 1; 0 is paper (clear). */
  readonly colours: readonly string[];
  /** Runs along the rows: a colour's letter (`A` is clear), then how many pixels, in base 36. */
  readonly runs: string;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const HEX = /^#[0-9a-fA-F]{6}$/;
const PIXELS = DRAWING_SIDE * DRAWING_SIDE;

/** The numbered pixels written as runs. */
export function packDrawing(pixels: Uint8Array, colours: readonly string[]): Drawing {
  let runs = "";
  for (let i = 0; i < pixels.length;) {
    let n = i + 1;
    while (n < pixels.length && pixels[n] === pixels[i]) n++;
    runs += LETTERS[pixels[i]!]! + (n - i).toString(36);
    i = n;
  }
  return { v: 1, colours: [...colours], runs };
}

/** The numbered pixels, or undefined for anything that isn't exactly a drawing. */
export function unpackDrawing(raw: unknown): Uint8Array | undefined {
  const d = readDrawing(raw);
  if (!d) return undefined;
  const out = new Uint8Array(PIXELS);
  let at = 0;
  for (const m of d.runs.matchAll(/([A-Z])([0-9a-z]{1,4})/g)) {
    const n = parseInt(m[2]!, 36);
    const c = LETTERS.indexOf(m[1]!);
    if (n < 1 || at + n > PIXELS || c > d.colours.length) return undefined;
    out.fill(c, at, at + n);
    at += n;
  }
  return at === PIXELS ? out : undefined;
}

/** A drawing with nothing else on it, or undefined. (Its runs are counted by `unpackDrawing`.) */
export function readDrawing(raw: unknown): Drawing | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { v, colours, runs } = raw as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(colours) || colours.length > DRAWING_COLOURS) return undefined;
  if (!colours.every((c): c is string => typeof c === "string" && HEX.test(c))) return undefined;
  if (typeof runs !== "string" || runs.length > DRAWING_CHARS) return undefined;
  if (!/^([A-Z][0-9a-z]{1,4})*$/.test(runs)) return undefined;
  return { v: 1, colours, runs };
}

/** A drawing that can be used: whole, and with something on it. */
export function checkDrawing(raw: unknown): Drawing | undefined {
  const pixels = unpackDrawing(raw);
  if (!pixels) return undefined;
  let drawn = 0;
  for (const p of pixels) if (p) drawn++;
  return drawn >= 400 ? readDrawing(raw) : undefined;
}
