/**
 * The variety check (session 14, "examples, not templates"): a made game must not be a near copy
 * of a reference game or of another made game. A fingerprint is hashes only (no words), so one can
 * travel between modes and be committed for the reference games. Sets are sampled by hash value
 * (a hash is kept when it falls in a fixed fraction), which keeps the share of overlap fair while
 * keeping fingerprints small.
 */
import { type Bundle, adventure } from "@forge/game-lib";

export interface Fingerprint {
  readonly id: string;
  readonly family: string;
  /** Hashed three-word shingles of every text value. */
  readonly text: readonly string[];
  /** Per level (by id): hashed 6 x 6 tile windows, or rounded track point runs. */
  readonly levels: Readonly<Record<string, readonly string[]>>;
  /** The level signatures in play order. */
  readonly signatures: readonly string[];
  /** Hashes of looks, themes, backgrounds and models with real detail. */
  readonly entries: readonly string[];
  /** A game of its own: hashed runs of its code (session 14b; older prints have none). */
  readonly code?: readonly string[];
}

export interface VarietyFinding {
  readonly against: string;
  readonly detail: string;
}

/** Thresholds (to be tuned on the measurement suite; recorded in docs/plans/session-14.md). */
export const VARIETY_LIMITS = {
  text: 0.3,
  level: 0.4,
  signatureRun: 3,
  code: 0.4,
  /** Fewest sampled hashes a set needs before its share counts (tiny sets prove nothing). */
  minSet: 12,
} as const;

const TEXT_SAMPLE = 2; // keep 1 in 2 text shingles
const CODE_SAMPLE = 4; // keep 1 in 4 code runs
const CODE_RUN = 8;
const TILE_SAMPLE = 4; // keep 1 in 4 tile windows

/** FNV-1a, 32 bits, as base-36. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const keep = (h: string, every: number) => parseInt(h, 36) % every === 0;

/** JSON with sorted keys, so the same entry always hashes the same. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

function textShingles(text: Readonly<Record<string, string>>): string[] {
  const out = new Set<string>();
  for (const value of Object.values(text)) {
    const words = value
      .toLowerCase()
      .replace(/\{[^}]*\}/g, " ")
      .split(/[^a-z0-9']+/)
      .filter(Boolean);
    for (let i = 0; i + 3 <= words.length; i++) {
      const h = hash(words.slice(i, i + 3).join(" "));
      if (keep(h, TEXT_SAMPLE)) out.add(h);
    }
  }
  return [...out].sort();
}

/** Hashed 6 x 6 windows of a tile grid, skipping plain ones (two kinds, or one kind over 60%). */
export function tileWindows(rows: readonly string[]): string[] {
  const out = new Set<string>();
  for (let y = 0; y + 6 <= rows.length; y++) {
    const width = Math.min(...rows.slice(y, y + 6).map((r) => r.length));
    for (let x = 0; x + 6 <= width; x++) {
      const win = rows.slice(y, y + 6).map((r) => r.slice(x, x + 6));
      const cells = win.join("");
      const counts = new Map<string, number>();
      for (const c of cells) counts.set(c, (counts.get(c) ?? 0) + 1);
      // plain floor and open air are in every game: only windows with real detail count
      if (counts.size <= 2 || Math.max(...counts.values()) > 0.6 * cells.length) continue;
      const h = hash(win.join("/"));
      if (keep(h, TILE_SAMPLE)) out.add(h);
    }
  }
  return [...out].sort();
}

/** Runs of four control points rounded to 5 m (a track's shape). */
function pointRuns(points: readonly (readonly number[])[]): string[] {
  const r = points.map((p) => p.map((v) => Math.round(v / 5) * 5).join(","));
  const out = new Set<string>();
  for (let i = 0; i < r.length; i++)
    out.add(hash([0, 1, 2, 3].map((k) => r[(i + k) % r.length]).join(";")));
  return [...out].sort();
}

/** Hashed runs of eight tokens of a game's code, with comments and numbers left out. */
function codeShingles(sources: Readonly<Record<string, string>>): string[] {
  const out = new Set<string>();
  for (const source of Object.values(sources)) {
    const tokens =
      source
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/\/\/.*$/gm, " ")
        .match(/[A-Za-z_$][\w$]*|[^\s\w]/g) ?? [];
    for (let i = 0; i + CODE_RUN <= tokens.length; i++) {
      const h = hash(tokens.slice(i, i + CODE_RUN).join(" "));
      if (keep(h, CODE_SAMPLE)) out.add(h);
    }
  }
  return [...out].sort();
}

interface LevelLike {
  readonly rows?: readonly string[];
  readonly layout?: unknown;
  readonly points?: readonly (readonly number[])[];
  readonly signature?: string;
  readonly chapter?: { readonly signature?: string; readonly order?: number };
}

const LEVEL_SCHEMAS = new Set([
  "platformer.level",
  "racing.track",
  "adventure.area",
  "shooter.stage",
  "custom.level",
]);
const ENTRY_SCHEMAS = new Set(["looks", "tiles", "backgrounds", "models", "environments"]);

export function fingerprint(bundle: Bundle): Fingerprint {
  const levels: Record<string, string[]> = {};
  const signatures: { order: number; sig: string }[] = [];
  const entries = new Set<string>();
  const paths = Object.keys(bundle.manifest.data).sort();
  paths.forEach((path, index) => {
    const schema = bundle.manifest.data[path]!.schema;
    const value = bundle.data[path];
    if (LEVEL_SCHEMAS.has(schema)) {
      const level = value as LevelLike;
      const id = path.replace(/^.*\//, "").replace(/\.json$/, "");
      levels[id] =
        schema === "custom.level"
          ? Array.isArray(level.rows) && level.rows.every((r) => typeof r === "string")
            ? tileWindows(level.rows)
            : []
          : level.rows || level.layout
            ? tileWindows(adventure.areaRows(level as Parameters<typeof adventure.areaRows>[0]))
            : level.points
              ? pointRuns(level.points)
              : [];
      const sig = level.signature ?? level.chapter?.signature;
      if (sig) signatures.push({ order: level.chapter?.order ?? index, sig });
    } else if (schema === "horror.building") {
      // a horror game's layout is its building: each floor's rows
      const floors = (value as { floors?: { id: string; rows: string[] }[] }).floors ?? [];
      for (const f of floors) levels[`floor-${f.id}`] = tileWindows(f.rows);
    } else if (schema === "horror.night") {
      const sig = (value as LevelLike).signature;
      if (sig) signatures.push({ order: index, sig });
    } else if (ENTRY_SCHEMAS.has(schema) && value && typeof value === "object") {
      for (const entry of Object.values(value as Record<string, unknown>)) {
        const c = canonical(entry);
        if (c.length >= 200) entries.add(hash(c)); // only entries with real detail
      }
    }
    // style.json (style2d) is a handful of enumerated choices (outline, eye, pixel scale): two pixel
    // games share it by design, so it is no sign of a copy and is not fingerprinted (session 16).
  });
  return {
    id: bundle.manifest.id,
    family: bundle.manifest.family,
    text: textShingles(bundle.text),
    levels,
    signatures: signatures.sort((a, b) => a.order - b.order).map((s) => s.sig),
    entries: [...entries].sort(),
    ...(bundle.manifest.family === "custom" ? { code: codeShingles(bundle.sources) } : {}),
  };
}

function share(a: readonly string[], b: ReadonlySet<string>): number | null {
  if (a.length < VARIETY_LIMITS.minSet) return null;
  let n = 0;
  for (const h of a) if (b.has(h)) n++;
  return n / a.length;
}

export function longestCommonRun(a: readonly string[], b: readonly string[]): number {
  let best = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      let k = 0;
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
      best = Math.max(best, k);
    }
  return best;
}

/** Near copies of `game` in `others` (findings name the other game, never its words). */
export function varietyFindings(
  game: Fingerprint,
  others: readonly Fingerprint[],
): VarietyFinding[] {
  const out: VarietyFinding[] = [];
  for (const other of others) {
    if (other.id === game.id) continue;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const text = share(game.text, new Set(other.text));
    if (text !== null && text > VARIETY_LIMITS.text)
      out.push({
        against: other.id,
        detail: `${pct(text)} of the game's phrases are also in ${other.id}; write your own words`,
      });
    const theirs = Object.values(other.levels).map((l) => new Set(l));
    for (const [id, windows] of Object.entries(game.levels)) {
      const worst = Math.max(0, ...theirs.map((t) => share(windows, t) ?? 0));
      if (worst > VARIETY_LIMITS.level)
        out.push({
          against: other.id,
          detail: `level ${id} repeats ${pct(worst)} of a level layout of ${other.id}; make it your own`,
        });
    }
    if (game.family === other.family) {
      const run = longestCommonRun(game.signatures, other.signatures);
      if (run >= VARIETY_LIMITS.signatureRun)
        out.push({
          against: other.id,
          detail: `${run} levels in a row have the same signatures in the same order as ${other.id}; change the arc`,
        });
    }
    const code = share(game.code ?? [], new Set(other.code ?? []));
    if (code !== null && code > VARIETY_LIMITS.code)
      out.push({
        against: other.id,
        detail: `${pct(code)} of the game's code is also in ${other.id}; write your own rules`,
      });
    const theirEntries = new Set(other.entries);
    const same = game.entries.filter((e) => theirEntries.has(e)).length;
    if (same > 0)
      out.push({
        against: other.id,
        detail: `${same} look, theme, model or style entr${same === 1 ? "y is" : "ies are"} identical to ${other.id}'s; draw your own`,
      });
  }
  return out;
}
