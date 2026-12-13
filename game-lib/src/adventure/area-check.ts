/**
 * Cross-checks an adventure's data files against each other: every id that points somewhere
 * points at something, every text key is in `text.json`, every look is in `looks.json`. The
 * schemas check one file at a time; this checks the whole game. Used by the build and by tests.
 */
import type { RuntimeContext } from "../core/runtime.ts";
import { type Catalog, loadCatalog } from "./catalog.ts";
import type { Cond, Effect } from "./data.ts";
import { T, isBlocking } from "./tiles.ts";

/** The words the adventure's own screens use; a game's `text.json` must have each. */
export const REQUIRED_UI = [
  "game.title",
  "game.description",
  "ui.new",
  "ui.continue-game",
  "ui.leave",
  "ui.skip",
  "ui.continue",
  "ui.paused",
  "ui.resume",
  "ui.items",
  "ui.helper-on",
  "ui.helper-off",
  "ui.helper-offer",
  "ui.back-title",
  "ui.back",
  "ui.back-item",
  "ui.count",
  "ui.price",
  "ui.owned",
  "ui.equipped",
  "ui.got-item",
  "ui.got-key",
  "ui.got-petal",
  "ui.got-corner",
  "ui.locked",
  "ui.saved",
  "ui.tide-warn",
  "ui.challenge",
  "ui.cleared",
  "ui.quest-done",
  "ui.tool-hint",
  "ui.petals",
  "ui.corners",
  "ui.the-end",
  "ui.end-stats",
] as const;

/** The looks the library draws by name; the hero also needs `<hero>-up` and `<hero>-side`. */
export const REQUIRED_LOOKS = [
  "panel",
  "panel-hi",
  "heart",
  "heart-half",
  "heart-empty",
  "boss-heart",
  "berry",
  "key",
  "petal",
  "corner",
  "chest",
  "chest-open",
  "plate",
  "plate-down",
  "switch",
  "switch-on",
  "crystal-a",
  "crystal-b",
  "bell",
  "pinwheel",
  "pinwheel-on",
  "sprout",
  "post",
  "torch",
  "waystone",
  "waystone-lit",
  "sign",
  "block",
  "scrap",
  "roller",
  "talk-mark",
  "shot-seed",
  "shot-puff",
  "shot-gust",
  "pod",
  "swing",
  "hint-star",
  "helper-icon",
  "heart-pickup",
] as const;

export interface CheckInput {
  readonly definition: unknown;
  readonly data: Readonly<Record<string, unknown>>;
  readonly schemas: Readonly<Record<string, string>>;
  readonly text: Readonly<Record<string, string>>;
}

export function checkAdventure(input: CheckInput): string[] {
  const out: string[] = [];
  const err = (m: string) => {
    if (out.length < 60) out.push(m);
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
    return [e instanceof Error ? e.message : "could not load the adventure"];
  }
  const hero = (input.definition as { hero?: string } | null)?.hero ?? "";
  const looksPath = Object.entries(input.schemas).find(([, s]) => s === "looks")?.[0];
  const looks = new Set(
    Object.keys(
      (looksPath ? (input.data[looksPath] as Record<string, unknown> | undefined) : undefined) ??
        {},
    ),
  );
  const needLook = (look: string | undefined, where: string) => {
    if (look && !looks.has(look)) err(`${where}: no look "${look}" in looks.json`);
  };
  const needText = (key: string | undefined, where: string) => {
    if (key && !textKeys.has(key)) err(`${where}: no text "${key}" in text.json`);
  };
  for (const k of REQUIRED_UI) needText(k, "the adventure's screens");
  for (const l of REQUIRED_LOOKS) needLook(l, "the adventure's world");
  for (const l of [hero, `${hero}-up`, `${hero}-side`]) needLook(l, "the hero");
  const themesPath = Object.entries(input.schemas).find(([, s]) => s === "tiles")?.[0];
  const bgPath = Object.entries(input.schemas).find(([, s]) => s === "backgrounds")?.[0];
  const themes =
    (themesPath ? (input.data[themesPath] as Record<string, unknown> | undefined) : undefined) ??
    {};
  const backgrounds =
    (bgPath ? (input.data[bgPath] as Record<string, unknown> | undefined) : undefined) ?? {};

  const condIds = (c: Cond | undefined, where: string) => {
    if (!c) return;
    if ("has" in c && !cat.items[c.has] && c.has !== "big-key") err(`${where}: no item "${c.has}"`);
    if ("quest" in c && !cat.quests[c.quest[0]]) err(`${where}: no quest "${c.quest[0]}"`);
    if ("visited" in c && !cat.areas.has(c.visited)) err(`${where}: no area "${c.visited}"`);
    if ("all" in c) c.all.forEach((x) => condIds(x, where));
    if ("any" in c) c.any.forEach((x) => condIds(x, where));
    if ("not" in c) condIds(c.not, where);
  };
  const effectIds = (list: readonly Effect[] | undefined, where: string, area?: string) => {
    for (const e of list ?? []) {
      if ("give" in e && e.give !== "small-key" && !cat.items[e.give])
        err(`${where}: no item "${e.give}"`);
      if ("take" in e && !cat.items[e.take]) err(`${where}: no item "${e.take}"`);
      if ("quest" in e && !cat.quests[e.quest]) err(`${where}: no quest "${e.quest}"`);
      if ("shop" in e && !cat.shop[e.shop]) err(`${where}: no shop "${e.shop}"`);
      if ("story" in e && !cat.story.sequences[e.story]) err(`${where}: no story "${e.story}"`);
      if ("open" in e && area && !cat.areas.get(area)?.partById.has(e.open))
        err(`${where}: no part "${e.open}"`);
      if ("goto" in e && !cat.areas.get(e.goto[0])?.data.entries[e.goto[1]])
        err(`${where}: no entry "${e.goto.join("/")}"`);
    }
  };

  if (!cat.areas.has(cat.world.start.area)) err("world: the start area does not exist");
  else if (!cat.areas.get(cat.world.start.area)!.data.entries[cat.world.start.entry])
    err("world: the start entry does not exist");
  cat.world.chapters.forEach((id) => {
    const a = cat.areas.get(id);
    if (!a) err(`world: chapter area "${id}" does not exist`);
    else if (!a.data.chapter) err(`area ${id}: listed as a chapter but has no chapter block`);
  });
  if (cat.world.bonus && !cat.areas.has(cat.world.bonus))
    err("world: the bonus area does not exist");
  needText(cat.world.goal, "world");

  for (const [id, it] of Object.entries(cat.items)) {
    needText(it.name, `item ${id}`);
    needText(it.desc, `item ${id}`);
    needLook(it.look, `item ${id}`);
  }
  for (const [id, e] of Object.entries(cat.enemies)) needLook(e.look, `enemy ${id}`);
  for (const [id, n] of Object.entries(cat.npcs)) {
    needLook(n.look, `npc ${id}`);
    needLook(n.portrait, `npc ${id}`);
    needText(n.name, `npc ${id}`);
    for (const t of n.talk) {
      if (!cat.dialogue[t.start]) err(`npc ${id}: no conversation "${t.start}"`);
      condIds(t.if, `npc ${id}`);
    }
  }
  for (const [cid, c] of Object.entries(cat.dialogue)) {
    if (!c.nodes[c.start]) err(`dialogue ${cid}: no start node "${c.start}"`);
    for (const [nid, n] of Object.entries(c.nodes)) {
      const w = `dialogue ${cid}/${nid}`;
      needText(n.say, w);
      if (n.speaker && n.speaker !== "hero" && !cat.npcs[n.speaker])
        err(`${w}: no speaker "${n.speaker}"`);
      if (n.next && !c.nodes[n.next]) err(`${w}: no node "${n.next}"`);
      effectIds(n.do, w);
      for (const ch of n.choices ?? []) {
        needText(ch.text, w);
        if (ch.go && !c.nodes[ch.go]) err(`${w}: no node "${ch.go}"`);
        effectIds(ch.do, w);
        condIds(ch.if, w);
      }
    }
  }
  for (const [qid, q] of Object.entries(cat.quests)) {
    needText(q.title, `quest ${qid}`);
    for (const s of q.steps) {
      needText(s.text, `quest ${qid}`);
      condIds(s.done, `quest ${qid}`);
    }
    effectIds(q.reward, `quest ${qid}`);
  }
  for (const [sid, sh] of Object.entries(cat.shop)) {
    needText(sh.name, `shop ${sid}`);
    needLook(sh.keeper, `shop ${sid}`);
    for (const it of sh.items) {
      needText(it.name, `shop ${sid}`);
      needLook(it.look, `shop ${sid}`);
    }
  }
  for (const [sq, panels] of Object.entries(cat.story.sequences))
    for (const p of panels) {
      needText(p.text, `story ${sq}`);
      needLook(p.look, `story ${sq}`);
    }

  for (const a of cat.areas.values()) {
    const w = `area ${a.id}`;
    for (const p of a.problems) err(`${w}: ${p}`);
    needText(a.data.title, w);
    if (!themes[a.data.theme]) err(`${w}: no tile theme "${a.data.theme}" in tiles.json`);
    if (!backgrounds[a.data.background]) err(`${w}: no background "${a.data.background}"`);
    if (a.rooms.length === 0) err(`${w}: no rooms`);
    for (const t of a.tiles) if (t > 63) err(`${w}: a tile code is over 63`);
    for (const [name, [x, y]] of Object.entries(a.data.entries)) {
      const c = a.tiles[y * a.width + x];
      if (c === undefined || isBlocking(c) || c === T.PIT)
        err(`${w}: entry "${name}" is not on a floor`);
    }
    // a thing to pick up or open must stand on open ground (scenery scattered over it hides it)
    for (const q of a.parts) {
      if (!["petal", "corner", "berries", "key", "item", "chest"].includes(q.def.kind)) continue;
      const c = a.tiles[q.y * a.width + q.x];
      if (c === undefined || isBlocking(c) || c === T.PIT)
        err(`${w}: the ${q.def.kind} at ${q.x},${q.y} is not on open ground`);
    }
    const seen = new Set<string>();
    for (const p of a.parts) {
      const d = p.def;
      const pw = `${w} part ${p.id}`;
      if (seen.has(p.id)) err(`${pw}: id used twice`);
      seen.add(p.id);
      condIds(d.when, pw);
      if (p.x >= a.width || p.y >= a.height) err(`${pw}: outside the area`);
      const opens = "opens" in d ? (d.opens ?? []) : [];
      for (const o of opens) {
        const t = a.partById.get(o);
        if (!t || t.def.kind !== "gate")
          err(`${pw}: opens "${o}", which is not a gate in this area`);
      }
      if ("give" in d) effectIds(d.give, pw, a.id);
      if (d.kind === "sign" && !cat.dialogue[d.dialogue])
        err(`${pw}: no conversation "${d.dialogue}"`);
      if (d.kind === "npc" && !cat.npcs[d.npc]) err(`${pw}: no npc "${d.npc}"`);
      if (d.kind === "enemy" && !cat.enemies[d.enemy]) err(`${pw}: no enemy "${d.enemy}"`);
      if (d.kind === "challenge")
        for (const e of d.enemies) if (!cat.enemies[e.enemy]) err(`${pw}: no enemy "${e.enemy}"`);
      if (d.kind === "scrap") needLook(d.look, pw);
      if (d.kind === "item") needLook(d.look, pw);
    }
    for (const ex of a.data.exits ?? []) {
      const to = cat.areas.get(ex.to[0]);
      if (!to) err(`${w}: an exit goes to "${ex.to[0]}", which does not exist`);
      else if (!to.data.entries[ex.to[1]])
        err(`${w}: an exit goes to entry "${ex.to.join("/")}", which does not exist`);
      if (ex.x + ex.w > a.width || ex.y + ex.h > a.height) err(`${w}: an exit is outside the area`);
      condIds(ex.when, w);
    }
    const ch = a.data.chapter;
    if (ch) {
      const sa = cat.areas.get(ch.start.area);
      if (!sa || !sa.data.entries[ch.start.entry]) err(`${w}: the chapter start does not exist`);
      for (const it of ch.start.items ?? [])
        if (!cat.items[it]) err(`${w}: chapter start item "${it}" does not exist`);
      condIds(ch.goal, w);
    }
    const b = a.data.boss;
    if (b) {
      needText(b.name, w);
      needLook(b.look, w);
      effectIds(b.reward, `${w} boss`, a.id);
      if (b.door) {
        const t = a.partById.get(b.door);
        if (!t || t.def.kind !== "gate" || t.def.style !== "shutter")
          err(`${w}: the boss door "${b.door}" is not a shutter gate`);
      }
      if (b.arena[0] + b.arena[2] > a.width || b.arena[1] + b.arena[3] > a.height)
        err(`${w}: the boss arena is outside the area`);
    }
  }
  return out;
}
