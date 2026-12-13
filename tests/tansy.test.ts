/**
 * Tansy and the Windborne Map: the adventure package is checked as a whole (cross-references),
 * every chapter is finished by the pilot with the assist and meets its band, and the whole game
 * is finished from a fresh save, the game-wide curve holds, and a "collect everything" run per area
 * picks up every chest, petal, corner, key and item in it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  BUTTON_TOKEN,
  type Bundle,
  type GameInstance,
  type GameUnderTest,
  type HintButton,
  KEYBOARD_KEYS,
  NO_BUTTONS,
  type PadState,
  type StepOutput,
  isHintButton,
  type RuntimeContext,
  adventure,
  checkFrameScene,
  createAdventureRuntime,
  defineAdventure,
  playWithDepth,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

async function tansy(): Promise<Bundle> {
  const r = await buildBundle(readGameFolder(resolve("games/tansy")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  return r.bundle;
}

function ctxFor(bundle: Bundle, assist: boolean): RuntimeContext {
  return {
    definition: defineAdventure({ hero: "tansy", intro: "intro", ending: "ending" }),
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    textLengths: Object.fromEntries(Object.entries(bundle.text).map(([k, v]) => [k, v.length])),
    save: null,
    seed: 1,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
  };
}
const gameFor = (bundle: Bundle, assist: boolean): GameUnderTest =>
  createAdventureRuntime(ctxFor(bundle, assist)).test;

describe("Tansy and the Windborne Map", () => {
  it("builds and its data agrees with itself", async () => {
    const bundle = await tansy();
    const problems = adventure.checkAdventure({
      definition: ctxFor(bundle, true).definition,
      data: bundle.data,
      schemas: ctxFor(bundle, true).schemas,
      text: bundle.text,
    });
    expect(problems).toEqual([]);
  });

  it("plays only sounds it has (the scene check samples frames, so a one-frame sound could slip by)", async () => {
    const vocab = vocabularyFor(await tansy()) as unknown as { sounds: ReadonlySet<string> };
    const dir = resolve("game-lib/src/adventure");
    const played = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts")))
      for (const m of readFileSync(resolve(dir, f), "utf8").matchAll(/sound\("([a-z0-9-]+)"\)/g))
        played.add(m[1]!);
    expect([...played].filter((id) => !vocab.sounds.has(id))).toEqual([]);
  });

  it("has the chapters it declares", async () => {
    const levels = gameFor(await tansy(), true).levels();
    expect(levels.length).toBeGreaterThan(1);
  });

  const only = process.env.TANSY_ONLY?.split(",");
  const measured = new Map<string, Record<string, unknown>>();
  const chapters = [
    "thimblewick",
    "burrow",
    "mossmere",
    "quarry",
    "saltreed",
    "kelpglass",
    "highwhistle",
    "edge",
    "margin",
    "game",
  ];
  for (const id of chapters) {
    if (only && !only.includes(id)) continue;
    it(`the pilot finishes ${id}, and every scene passes the scene check`, async () => {
      const bundle = await tansy();
      const game = gameFor(bundle, true);
      const vocab = vocabularyFor(bundle);
      let faults = 0;
      let frames = 0;
      const result = playWithDepth(game, id, {
        maxSeconds: id === "game" ? 2400 : 400,
        stuckSeconds: id === "game" ? 120 : 60,
        onFrame: (g) => {
          if (frames++ % 20) return;
          const scene = g.scene();
          if (scene.type === "frame") {
            const f = checkFrameScene(scene, vocab).faults;
            faults += f.length;
            if (f.length && faults < 6) console.log(JSON.stringify(f.slice(0, 3)));
          }
        },
      });
      console.log(id, JSON.stringify(result.depth?.measures ?? {}));
      if (result.depth) measured.set(id, { ...result.depth.measures, seconds: result.seconds });
      expect(result.findings, JSON.stringify(result)).toEqual([]);
      expect(result.won).toBe(true);
      expect(faults).toBe(0);
    }, 600000);
  }

  it("the curve holds: never easier, something new each chapter, four tools at the end", () => {
    const order = chapters.filter((c) => c !== "game" && c !== "margin");
    if (!order.every((c) => measured.has(c)) || !measured.has("game")) return;
    const curve = order.map((id) => {
      const m = measured.get(id)!;
      return {
        id,
        challenge: m.challenge as number,
        kinds: m.kinds as string[],
        tools: m.tools as string[],
      };
    });
    const problems = adventure.adventureCurve(curve, measured.get("game")!.seconds as number);
    console.log(
      "curve",
      curve.map((c) => `${c.id} ${c.challenge}`).join(" > "),
      "game",
      Math.round(measured.get("game")!.seconds as number),
      "s",
    );
    expect(problems).toEqual([]);
  });

  const areas = [
    "thimblewick",
    "hall",
    "burrow",
    "mossmere",
    "mill-in",
    "quarry",
    "saltreed",
    "kelpglass",
    "highwhistle",
    "edge",
    "margin",
  ];
  const collectOnly = process.env.TANSY_COLLECT?.split(",");
  for (const id of areas) {
    if (only && !collectOnly) continue;
    if (collectOnly && !collectOnly.includes(id)) continue;
    it(`every chest, petal and corner in ${id} can be collected`, async () => {
      const game = gameFor(await tansy(), true);
      const result = playWithDepth(game, `collect:${id}`, { maxSeconds: 900, stuckSeconds: 90 });
      const left = (result.depth?.measures as { left?: string[] } | undefined)?.left ?? [];
      console.log(`collect ${id}`, Math.round(result.seconds), "s, left:", JSON.stringify(left));
      expect(left).toEqual([]);
      expect(result.won).toBe(true);
    }, 600000);
  }
});

describe("Tansy's screens", () => {
  const press = (inst: GameInstance, button: keyof PadState): StepOutput => {
    const out = inst.step({ ...NO_BUTTONS, [button]: true });
    inst.step(NO_BUTTONS);
    return out;
  };
  const wait = (inst: GameInstance, n = 30) => {
    for (let i = 0; i < n; i++) inst.step(NO_BUTTONS);
  };
  const screen = (inst: GameInstance) => String(inst.test.facts().screen);
  /** Every hint on every frame names a real button; `hinted` says which screens showed one, `keys` every text drawn. */
  const start = async (save: unknown) => {
    const bundle = await tansy();
    const inst = createAdventureRuntime({ ...ctxFor(bundle, true), save });
    const vocab = vocabularyFor(bundle);
    const hinted = new Map<string, boolean>();
    const keys = new Set<string>();
    const step = inst.step.bind(inst);
    const checked: GameInstance = {
      test: inst.test,
      step(p) {
        const out = step(p);
        const s = screen(inst);
        for (const scene of out.scenes) {
          if (scene.type === "frame") {
            expect(checkFrameScene(scene, vocab).faults, s).toEqual([]);
            for (const t of scene.texts) {
              keys.add(t.key);
              for (const m of (bundle.text[t.key] ?? "").matchAll(BUTTON_TOKEN)) {
                expect(isHintButton(m[1]), `${t.key}: {btn:${m[1]}}`).toBe(true);
                const bound = m[1] === "back" ? "b" : (m[1] as HintButton);
                expect(KEYBOARD_KEYS[bound].length, `{btn:${m[1]}}`).toBeGreaterThan(0);
                hinted.set(s, true);
              }
            }
          }
        }
        return out;
      },
    };
    return { inst: checked, hinted, keys };
  };
  // a game already under way: two areas visited and the map quest open
  const saved = {
    v: 1,
    items: ["roll", "can"],
    keys: {},
    flags: ["met-hollis"],
    ctr: {},
    berries: 12,
    petals: 0,
    corners: 0,
    op: {},
    boss: [],
    vis: ["thimblewick", "burrow"],
    q: { map: 1, ducklings: 2 },
    seen: { thimblewick: [3], burrow: [1] },
    area: "thimblewick",
    entry: "home",
    hp: 6,
    helper: false,
    col: "",
    hat: "",
    own: [],
    end: false,
    dz: {},
    secs: 0,
  };

  it("leaves the game from the title with B", async () => {
    const { inst } = await start(null);
    wait(inst);
    expect(screen(inst)).toBe("title");
    expect(press(inst, "b").exit).toBe(true);
  });

  it("every screen can be left with B, and each shows a button hint", async () => {
    const { inst, hinted } = await start(null);
    wait(inst);
    press(inst, "a"); // New game: no save yet, so no question
    wait(inst);
    expect(screen(inst)).toBe("story");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("play");
    press(inst, "y");
    wait(inst);
    expect(screen(inst)).toBe("map");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("play");
    press(inst, "start");
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "down");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("map");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "down"); // back on the map item: down is the journal
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("journal");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "down");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("items");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("play");
    for (const s of ["title", "story", "map", "pause", "journal", "items"])
      expect(hinted.get(s), `a hint on ${s}`).toBe(true);
  }, 60000);

  it("the journal's Back item and the pause menu's Back to the title", async () => {
    const { inst } = await start(saved);
    wait(inst);
    press(inst, "a"); // Continue
    wait(inst);
    expect(screen(inst)).toBe("play");
    press(inst, "start");
    press(inst, "down");
    press(inst, "down");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("journal");
    press(inst, "a"); // the cursor is on Back
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "up");
    press(inst, "up");
    press(inst, "up"); // wraps from the journal item to the last: Back to the title
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("title");
  }, 60000);

  it("the journal lists open and finished quests, the open one with its step", async () => {
    const { inst, keys } = await start(saved);
    wait(inst);
    press(inst, "a");
    wait(inst);
    press(inst, "start");
    press(inst, "down");
    press(inst, "down");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("journal");
    for (const k of ["quest.map", "quest.map.1", "quest.ducklings", "ui.quest-finished"])
      expect(keys.has(k), k).toBe(true);
  }, 60000);

  it("the map shows the places visited; L and R change place and B goes back to play", async () => {
    const { inst, keys } = await start(saved);
    wait(inst);
    press(inst, "a");
    wait(inst);
    press(inst, "y");
    wait(inst);
    expect(screen(inst)).toBe("map");
    expect(inst.test.facts().map).toBe("thimblewick");
    expect(keys.has("ui.map-hint")).toBe(true);
    press(inst, "r");
    expect(inst.test.facts().map).toBe("burrow");
    press(inst, "r");
    expect(inst.test.facts().map).toBe("thimblewick");
    press(inst, "l");
    expect(inst.test.facts().map).toBe("burrow");
    const frame = inst.test.scene();
    if (frame.type !== "frame") throw new Error("no frame");
    // the burrow: one room seen, no map page yet, so one room is drawn
    expect(frame.sprites.filter((sp) => sp.look === "map-room").length).toBe(1);
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("play");
  }, 60000);

  it("a map page shows a dungeon's whole layout", async () => {
    const { inst } = await start({ ...saved, flags: ["met-hollis", "map-burrow"] });
    wait(inst);
    press(inst, "a");
    wait(inst);
    press(inst, "y");
    press(inst, "r");
    const bundle = await tansy();
    const path = Object.keys(bundle.data).find((k) => k.endsWith("areas/burrow.json"))!;
    const rooms = adventure.parseArea("burrow", bundle.data[path] as adventure.AreaData).rooms
      .length;
    const frame = inst.test.scene();
    if (frame.type !== "frame") throw new Error("no frame");
    expect(frame.sprites.filter((sp) => sp.look === "map-room").length).toBe(rooms);
  }, 60000);

  it("shows the next step in the HUD when it changes", async () => {
    const { inst, keys } = await start(saved);
    wait(inst);
    press(inst, "a");
    wait(inst, 60 * 4); // after the area name
    expect(keys.has("quest.map.1")).toBe(true);
  }, 60000);

  it("New game over a saved game asks first, and No keeps the save", async () => {
    const { inst, keys } = await start(saved);
    wait(inst);
    expect(keys.has("ui.continue-game")).toBe(true);
    press(inst, "down");
    press(inst, "a"); // New game
    wait(inst);
    expect(keys.has("ui.new-sure")).toBe(true);
    expect(screen(inst)).toBe("title");
    press(inst, "b"); // B is No
    wait(inst);
    expect(screen(inst)).toBe("title");
    press(inst, "a"); // the cursor stayed on New game
    wait(inst);
    press(inst, "a"); // No is first
    wait(inst);
    expect(screen(inst)).toBe("title");
    press(inst, "a");
    press(inst, "up"); // Yes
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("story");
  }, 60000);
});
