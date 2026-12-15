/**
 * The shooter's build-time check: a stage is refused, with the reason, unless it can be flown
 * (a gap of at least 3 tiles every row, movers at their worst), starts safe, its forks are both
 * passable, every name it uses exists, its checkpoints and set pieces are real, its boss tests
 * its signature and its feather can be found. The bot then proves it can be won.
 */
import { BUILTIN_MUSIC, BUILTIN_SOUNDS } from "../audio/library.ts";
import type { RuntimeContext } from "../core/runtime.ts";
import type { Signature } from "./data.ts";
import { HAZARD_LOOKS } from "./hazards.ts";
import { type Catalog, type Stage, loadCatalog } from "./parse.ts";
import { moverAt } from "./terrain.ts";
import { AERIAL, isWall } from "./tiles.ts";

/** Text every shooter needs for its screens. */
export const REQUIRED_UI = [
  "ui.back",
  "ui.back-hint",
  "ui.back-title",
  "ui.best",
  "ui.best-score",
  "ui.bombs",
  "ui.callsign-hint",
  "ui.chain",
  "ui.confirm-new",
  "ui.continue-game",
  "ui.controls",
  "ui.feather",
  "ui.hangar",
  "ui.hangar-hint",
  "ui.hangar-title",
  "ui.helper-off",
  "ui.helper-offer",
  "ui.helper-offer-sub",
  "ui.helper-on",
  "ui.helper-tag",
  "ui.high-scores",
  "ui.keep-flying",
  "ui.keep-going",
  "ui.keep-going-sub",
  "ui.leave",
  "ui.lives",
  "ui.locked",
  "ui.menu-hint",
  "ui.mult",
  "ui.new-best",
  "ui.new-game",
  "ui.new-high",
  "ui.next",
  "ui.no",
  "ui.number",
  "ui.pause-hint",
  "ui.paused",
  "ui.power",
  "ui.r-beaten",
  "ui.r-chain",
  "ui.r-continues",
  "ui.r-feather",
  "ui.r-nohit",
  "ui.r-score",
  "ui.rank-a",
  "ui.rank-b",
  "ui.rank-c",
  "ui.rank-s",
  "ui.restart-cp",
  "ui.results",
  "ui.results-hint",
  "ui.score",
  "ui.scores-empty",
  "ui.scores-title",
  "ui.select-hint",
  "ui.select-title",
  "ui.skip",
  "ui.stage-n",
  "ui.stage-select",
  "ui.the-end",
  "ui.title-hint",
  "ui.unlock-bonus",
  "ui.unlock-rank",
  "ui.warning",
  "ui.yes",
] as const;

/** Looks every shooter needs (its HUD, items, the craft's extras and the boss's bar). */
export const REQUIRED_LOOKS = [
  "side-panel",
  "menu-panel",
  "menu-wide",
  "menu-small",
  "story-box",
  "cursor",
  "logo-wings",
  "sparkle-ring",
  "rank-s",
  "nana",
  "hud-life",
  "hud-pip",
  "hud-pip-empty",
  "hud-bomb",
  "hud-power",
  "hud-seg",
  "hud-seg-off",
  "hud-prog",
  "hud-prog-on",
  "hud-check",
  "hud-feather",
  "hud-feather-empty",
  "hud-spread",
  "hud-lance",
  "hud-bees",
  "marker",
  "marker-done",
  "marker-lock",
  "cap-spread",
  "cap-lance",
  "cap-bees",
  "pchip",
  "bomb-item",
  "pip-item",
  "mate-item",
  "star",
  "feather",
  "wingmate",
  "hitbox",
  "roll-ring",
  "bomb-spark",
  "glint",
  "hole",
  "boss-bar",
  "boss-seg",
  "lance-warn",
  "lance-beam",
] as const;

export interface CheckInput {
  readonly definition: unknown;
  readonly data: Readonly<Record<string, unknown>>;
  readonly schemas: Readonly<Record<string, string>>;
  readonly text: Readonly<Record<string, string>>;
  /** The package's own music names (the manifest's), besides the built-in ones. */
  readonly music?: readonly string[];
  /** The package's own sound names, besides the built-in ones. */
  readonly sounds?: readonly string[];
}

const MIN_GAP = 3;
const START_SECONDS = 6;

/** The widest run of open cells in a world row (walls, the sides and solid movers block). */
function rowRuns(
  stage: Stage,
  wy: number,
  blocks: readonly [number, number][],
): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let x = 0; x <= stage.width; x++) {
    let open = x < stage.width && !isWall(stage.tiles[wy * stage.width + x]!);
    if (open) for (const [a, b] of blocks) if (x + 1 > a && x < b) open = false;
    if (open && start < 0) start = x;
    if (!open && start >= 0) {
      out.push([start, x]);
      start = -1;
    }
  }
  return out;
}

/** Solid movers' x-spans over a row, at each sampled moment. */
function moverBlocks(stage: Stage, wy: number, samples: number): [number, number][][] {
  const solid = stage.spec.movers.filter((m) => m.solid);
  if (!solid.length) return [[]];
  const out: [number, number][][] = [];
  for (let k = 0; k < samples; k++) {
    const blocks: [number, number][] = [];
    for (const m of solid) {
      const [mx, my] = moverAt(m, (k / samples) * m.period);
      if (Math.abs(wy + 0.5 - my) < m.rect[1] / 2)
        blocks.push([mx - m.rect[0] / 2, mx + m.rect[0] / 2]);
    }
    out.push(blocks);
  }
  return out;
}

/** Can the craft get from the bottom to the top? Returns the first row with no way on. */
export function wayThrough(stage: Stage): number | null {
  let reach: [number, number][] | null = null;
  for (let wy = stage.height - 1; wy >= 0; wy--) {
    // the worst moment of the movers: the sample that leaves the least room
    let worst: [number, number][] | null = null;
    let worstRoom = Infinity;
    for (const blocks of moverBlocks(stage, wy, 12)) {
      const runs = rowRuns(stage, wy, blocks).filter(([a, b]) => b - a >= MIN_GAP);
      const room = runs.reduce((s, [a, b]) => s + b - a, 0);
      if (room < worstRoom) {
        worstRoom = room;
        worst = runs;
      }
    }
    const runs = worst ?? [];
    const next: [number, number][] =
      reach === null
        ? runs
        : runs.filter(([a, b]) => reach!.some(([c, d]) => Math.min(b, d) - Math.max(a, c) >= 1));
    if (!next.length) return wy;
    reach = next;
  }
  return null;
}

/** Does a stage's data really hold its signature? */
function hasSignature(cat: Catalog, stage: Stage, sig: Signature): boolean {
  const spec = stage.spec;
  const patterns = new Set<string>();
  const fires = [
    ...spec.waves.flatMap((w) => [...(w.fire ?? []), ...(cat.enemies[w.enemy]?.fire ?? [])]),
    ...stage.parts.flatMap((p) => [...(p.fire ?? []), ...(cat.enemies[p.enemy]?.fire ?? [])]),
  ];
  for (const f of fires) if (cat.patterns[f]) patterns.add(cat.patterns[f]!.kind);
  const boss = cat.bosses[spec.boss];
  switch (sig) {
    case "formation":
      return spec.waves.filter((w) => w.count >= 3).length >= 4;
    case "walls": {
      let rows = 0;
      for (let y = 0; y < stage.height; y++)
        for (let x = 0; x < stage.width; x++)
          if (isWall(stage.tiles[y * stage.width + x]!)) {
            rows++;
            break;
          }
      return rows >= 40;
    }
    case "bomb":
      return (
        Object.values(cat.enemies).some((e) => e.armour === "shell") ||
        spec.medal?.reveal === "bomb"
      );
    case "floes":
      return spec.movers.filter((m) => m.solid).length >= 3;
    case "roll":
      return (
        spec.hazards.some((h) => h.kind === "beam") ||
        patterns.has("lance") ||
        !!boss?.phases.some((p) => p.mode === "spin")
      );
    case "remix":
      return new Set((boss?.phases ?? []).map((p) => p.tests).filter(Boolean)).size >= 4;
    case "ground":
      return stage.parts.length >= 8;
    case "fog":
      return spec.hazards.some((h) => h.kind === "fog");
    case "homing":
      return (
        spec.waves.some((w) => w.move.kind === "turn") ||
        fires.some((f) => (cat.patterns[f]?.turn ?? 0) !== 0)
      );
    case "lance":
      return patterns.has("lance") || spec.start.weapon === "lance";
    case "wingmates":
      return Object.values(cat.enemies).some((e) => e.drops.some((d) => d.item === "mates"));
    case "chain":
      return spec.waves.filter((w) => w.count >= 5).length >= 6;
    case "pattern":
      return patterns.size >= 5;
    default:
      return false;
  }
}

/** The set piece is really there. */
function setpieceReal(
  cat: Catalog,
  stage: Stage,
  kind: string,
  row: number,
  until: number,
): string | null {
  const spec = stage.spec;
  const inRange = (y: number) => y <= row && y >= until;
  switch (kind) {
    case "big-ship": {
      const carried = spec.movers.some(
        (m) => m.carries.length >= 6 && m.path.some(([, y]) => inRange(y)),
      );
      const parts = stage.parts.filter((p) => inRange(p.y)).length;
      return carried || parts >= 6
        ? null
        : "a big ship needs a mover carrying 6 or 6 ground parts in its rows";
    }
    case "canyon": {
      let run = 0;
      let best = 0;
      for (let y = row; y >= until; y--) {
        const open = rowRuns(stage, y, []).reduce((s, [a, b]) => s + b - a, 0);
        run = open <= 12 ? run + 1 : 0;
        best = Math.max(best, run);
      }
      return best >= 40 ? null : `a canyon needs at most 12 open tiles for 40 rows (has ${best})`;
    }
    case "floes": {
      const n = spec.movers.filter(
        (m) => m.solid && m.carries.length > 0 && m.path.some(([, y]) => inRange(y)),
      ).length;
      return n >= 3 ? null : `floes need 3 solid movers carrying enemies (has ${n})`;
    }
    case "convoy": {
      const wave = spec.waves.some(
        (w) => w.move.kind === "ground" && w.count >= 6 && w.row !== undefined && inRange(w.row),
      );
      const parts = stage.parts.filter((p) => inRange(p.y)).length;
      return wave || parts >= 6 ? null : "a convoy needs a ground column of 6";
    }
    case "climb": {
      let rows = 0;
      for (let y = until; y <= row; y++)
        for (let x = 0; x < stage.width; x++)
          if (stage.tiles[y * stage.width + x] === AERIAL.GIRDER) {
            rows++;
            break;
          }
      return rows >= 20 ? null : `a climb needs girders for 20 rows (has ${rows})`;
    }
    case "gauntlet": {
      const ws = spec.waves.filter(
        (w) => (w.row !== undefined && inRange(w.row)) || (w.after !== undefined && w.wait <= 1),
      );
      return ws.length >= 3 ? null : "a gauntlet needs 3 waves back to back";
    }
    default:
      void cat;
      return null;
  }
}

export function checkShooter(input: CheckInput): string[] {
  const out: string[] = [];
  const err = (m: string) => {
    if (out.length < 80) out.push(m);
  };
  const textKeys = new Set(Object.keys(input.text));
  const ctx: RuntimeContext = {
    definition: input.definition,
    data: input.data,
    schemas: input.schemas,
    textKeys,
    save: null,
    seed: 1,
    assist: { invulnerable: false },
    maxSaveBytes: 4096,
  };
  let cat: Catalog;
  try {
    cat = loadCatalog(ctx);
  } catch (e) {
    return [e instanceof Error ? e.message : "could not load the shooter"];
  }
  const file = (schema: string) => {
    const p = Object.entries(input.schemas).find(([, s]) => s === schema)?.[0];
    return ((p ? input.data[p] : undefined) ?? {}) as Record<string, unknown>;
  };
  const looks = new Set(Object.keys(file("looks")));
  const themes = file("tiles");
  const backgrounds = file("backgrounds");
  const music = new Set<string>([...BUILTIN_MUSIC, ...(input.music ?? [])]);
  const needLook = (l: string | undefined, where: string) => {
    if (l && !looks.has(l)) err(`${where}: no look "${l}" in looks.json`);
  };
  const needText = (k: string | undefined, where: string) => {
    if (k && !textKeys.has(k)) err(`${where}: no text "${k}" in text.json`);
  };
  const craft = (input.definition as { craft?: string } | null)?.craft ?? "";
  needLook(craft, "the craft");
  for (const k of REQUIRED_UI) needText(k, "the shooter's screens");
  for (const l of REQUIRED_LOOKS) needLook(l, "the shooter's screens");
  const w = cat.world;
  needText(w.title, "world");
  for (const k of [...w.callsigns, ...w.credits]) needText(k, "world");
  for (const s of [w.titleScene.stage, w.mapScene.stage])
    if (!cat.stages.has(s)) err(`world: no stage "${s}" for a menu scene`);
  for (const s of [...w.stages, ...(w.bonus ? [w.bonus] : [])])
    if (!w.map[s]) err(`world: stage ${s} has no place on the map`);
  for (const [name, seq] of Object.entries(cat.story.sequences))
    for (const p of seq) {
      needText(p.text, `story ${name}`);
      needLook(p.speaker, `story ${name}`);
      for (const s of p.sprites) needLook(s.look, `story ${name}`);
      if (!cat.stages.has(p.stage)) err(`story ${name}: no stage "${p.stage}"`);
    }
  const def = input.definition as { intro?: string; ending?: string } | null;
  for (const s of [def?.intro, def?.ending])
    if (s && !cat.story.sequences[s]) err(`no story sequence "${s}"`);
  for (const c of cat.hangar.colours) {
    needLook(c.look, `hangar ${c.id}`);
    needText(c.name, `hangar ${c.id}`);
    if ("stage" in c.unlock && !cat.stages.has(c.unlock.stage))
      err(`hangar ${c.id}: no stage "${c.unlock.stage}"`);
  }
  if (!cat.hangar.colours.some((c) => "start" in c.unlock))
    err("hangar: no colour owned from the start");
  if (cat.tuning.flyover) needLook(cat.tuning.flyover.look, "the strike's flyover");
  if (cat.tuning.muzzle) needLook(cat.tuning.muzzle, "the guns' muzzle flash");
  if (cat.world.titleArt) needLook(cat.world.titleArt, "the title picture");
  if (
    cat.tuning.clear &&
    !(BUILTIN_SOUNDS as readonly string[]).includes(cat.tuning.clear) &&
    !(input.sounds ?? []).includes(cat.tuning.clear)
  )
    err(`tuning: no sound "${cat.tuning.clear}" for the stage-clear jingle`);
  for (const [id, e] of Object.entries(cat.enemies)) {
    needLook(e.look, `enemy ${id}`);
    for (const f of e.fire) if (!cat.patterns[f]) err(`enemy ${id}: no pattern "${f}"`);
  }
  for (const [id, p] of Object.entries(cat.patterns)) needLook(p.look, `pattern ${id}`);
  for (const k of ["spread", "lance", "bees", "mate"] as const)
    needLook(cat.weapons[k].look, `weapon ${k}`);
  for (const [id, b] of Object.entries(cat.bosses)) {
    needLook(b.look, `boss ${id}`);
    needLook(b.crew?.look ?? b.pilot, `boss ${id}`);
    needText(b.name, `boss ${id}`);
    if (!b.parts.some((p) => p.role === "core")) err(`boss ${id}: no core part`);
    for (const p of b.parts) {
      needLook(p.look, `boss ${id} part ${p.id}`);
      for (const f of p.fire)
        if (!cat.patterns[f]) err(`boss ${id} part ${p.id}: no pattern "${f}"`);
    }
    for (const ph of b.phases) {
      if (ph.mode === "burrow") needLook(ph.wall, `boss ${id}`);
      if (ph.mode === "floe") needLook(ph.piece, `boss ${id}`);
      if (ph.squeeze > (24 - MIN_GAP) / 2)
        err(`boss ${id}: its walls close to less than ${MIN_GAP} tiles`);
      for (const wv of ph.launch)
        if (!cat.enemies[wv.enemy]) err(`boss ${id}: launches unknown enemy "${wv.enemy}"`);
    }
  }
  const story = w.stages;
  for (const [sid, st] of cat.stages) {
    const s = st.spec;
    const at = `stage ${sid}`;
    if (st.width > 28 || st.height > 400 || st.width * st.height > 20000)
      err(`${at}: too big (${st.width} x ${st.height})`);
    for (const k of [s.title, s.goal, s.radio]) needText(k, at);
    if (!themes[s.theme]) err(`${at}: no tile theme "${s.theme}"`);
    if (!backgrounds[s.background]) err(`${at}: no background "${s.background}"`);
    for (const m of [s.music, s.bossMusic]) if (!music.has(m)) err(`${at}: no music "${m}"`);
    if (s.after && !cat.story.sequences[s.after]) err(`${at}: no story sequence "${s.after}"`);
    if (st.unknown.length) err(`${at}: unknown map characters ${st.unknown.join(" ")}`);
    // a way through
    const stuck = wayThrough(st);
    if (stuck !== null)
      err(`${at}: no way through at row ${stuck} (a gap of ${MIN_GAP} tiles is needed)`);
    // the start
    const bottom = st.height - 18;
    const startRows = Math.ceil(START_SECONDS * cat.tuning.scroll);
    const offX = (st.width - 24) / 2;
    for (let dy = -4; dy <= 2; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const wx = Math.floor(offX + 12 + dx);
        const wy = bottom + 15 + dy;
        if (wy < st.height && isWall(st.tiles[wy * st.width + wx] ?? AERIAL.CLIFF)) {
          err(`${at}: a wall within 4 tiles of the start (${wx}, ${wy})`);
          dy = 9;
          break;
        }
      }
    for (const wv of s.waves) {
      const fires = ((wv.fire ?? cat.enemies[wv.enemy]?.fire)?.length ?? 0) > 0;
      if (wv.row !== undefined && wv.row > bottom - startRows && fires)
        err(`${at}: wave at row ${wv.row} fires in the first ${START_SECONDS} s`);
      if (wv.row !== undefined && (wv.row < 0 || wv.row > st.height))
        err(`${at}: wave at row ${wv.row} is outside the stage`);
      for (const e of [wv.enemy, wv.leader])
        if (e && !cat.enemies[e]) err(`${at}: wave names unknown enemy "${e}"`);
      for (const f of wv.fire ?? [])
        if (!cat.patterns[f]) err(`${at}: wave names unknown pattern "${f}"`);
      if (wv.after !== undefined && !s.waves.some((o) => o.id === wv.after))
        err(`${at}: a wave comes after "${wv.after}", which isn't a wave`);
    }
    for (const p of st.parts) {
      if (!cat.enemies[p.enemy]) err(`${at}: ground part names unknown enemy "${p.enemy}"`);
      const fires = ((p.fire ?? cat.enemies[p.enemy]?.fire)?.length ?? 0) > 0;
      if (fires && p.y > bottom - startRows)
        err(`${at}: a ${p.enemy} at row ${p.y} fires in the first ${START_SECONDS} s`);
    }
    for (const m of s.movers) {
      needLook(m.look, `${at} mover ${m.id}`);
      for (const c of m.carries)
        if (!cat.enemies[c.enemy]) err(`${at} mover ${m.id}: carries unknown enemy "${c.enemy}"`);
    }
    for (const h of s.hazards)
      for (const l of HAZARD_LOOKS[h.kind]) needLook(l, `${at} hazard ${h.kind}`);
    // forks
    s.forks.forEach((f, fi) => {
      f.sides.forEach((side, si) => {
        for (let y = f.row; y >= f.until; y--) {
          const runs = rowRuns(st, y, []);
          const ok = runs.some(([a, b]) => Math.min(b, side.x1) - Math.max(a, side.x0) >= MIN_GAP);
          if (!ok) {
            err(`${at}: fork ${fi + 1} side ${si + 1} can't be passed at row ${y}`);
            break;
          }
        }
      });
    });
    // checkpoints: in flight order (rows falling), none in a set piece
    if (s.checkpoints.length < 2)
      err(`${at}: wants at least 2 checkpoints (has ${s.checkpoints.length})`);
    for (let i = 1; i < s.checkpoints.length; i++)
      if (s.checkpoints[i]! >= s.checkpoints[i - 1]!)
        err(`${at}: checkpoints must come in flight order (rows falling)`);
    for (const c of s.checkpoints)
      for (const sp of s.setpieces)
        if (c <= sp.row && c >= sp.until)
          err(`${at}: checkpoint at row ${c} is inside the ${sp.kind}`);
    for (const sp of s.setpieces) {
      const why = setpieceReal(cat, st, sp.kind, sp.row, sp.until);
      if (why) err(`${at}: set piece ${sp.kind}: ${why}`);
    }
    // the boss
    const boss = cat.bosses[s.boss];
    if (!boss) err(`${at}: no boss "${s.boss}"`);
    else {
      if (boss.tests !== s.signature)
        err(`${at}: its boss tests ${boss.tests}, not the signature ${s.signature}`);
      const why = bossCannotUse(boss, s.signature);
      if (why) err(`${at}: ${why}`);
      if (story.length > 4 && sid === story[story.length - 1]) {
        const earlier = new Set(story.slice(0, -1).map((x) => cat.stages.get(x)?.spec.signature));
        const named = new Set(boss.phases.map((p) => p.tests).filter((t) => t && earlier.has(t)));
        if (named.size < 4)
          err(
            `${at}: the finale's boss asks for ${named.size} earlier signatures (wants at least 4)`,
          );
      }
    }
    // the feather
    const m = s.medal;
    if (m) {
      if (m.reveal === "shoot" && !st.parts.some((p) => p.feather))
        err(`${at}: the feather is shot out of something, but nothing carries it`);
      if (
        m.reveal === "fork" &&
        !s.forks.some((f) =>
          f.sides.some((sd) => sd.reason === "medal" && m.at[0] >= sd.x0 && m.at[0] <= sd.x1),
        )
      )
        err(`${at}: the feather is down a fork, but no fork side with reason medal holds it`);
      if (m.at[0] >= st.width || m.at[1] >= st.height)
        err(`${at}: the feather is outside the stage`);
    }
    if (!hasSignature(cat, st, s.signature))
      err(`${at}: its signature "${s.signature}" isn't in its data`);
  }
  return out;
}

/**
 * What a boss fight needs before the pilot's use of the signature can count against it (the
 * depth report's "never used the signature against the boss"), or null when it can. Only some
 * signatures can be used on a boss at all; a remix finale counts the earlier ones it asks for.
 */
export function bossCannotUse(
  boss: {
    readonly parts: readonly { readonly role: string }[];
    readonly phases: readonly { readonly mode: string; readonly launch?: readonly unknown[] }[];
  },
  signature: string,
): string | null {
  const mode = (m: string) => boss.phases.some((p) => p.mode === m);
  const part = (r: string) => boss.parts.some((p) => p.role === r);
  switch (signature) {
    case "remix":
    case "roll":
    case "chain":
      return null;
    case "formation":
      return boss.phases.some((p) => p.mode === "launch" && (p.launch?.length ?? 0) > 0) &&
        part("armour")
        ? null
        : "a formation boss needs a launch phase that sends formations and an armour part (a wiped formation knocks off a plate)";
    case "walls":
      return mode("burrow") ? null : "a walls boss needs a burrow phase";
    case "bomb":
      return mode("shell") || part("shell")
        ? null
        : "a bomb boss needs a shell phase or a shell part";
    case "floes":
      return mode("floe") ? null : "a floes boss needs a floe phase";
    default:
      return `a boss fight can't use the signature ${signature}: give a stage with a boss one of formation, walls, bomb, floes, roll or chain (or remix for the finale)`;
  }
}
