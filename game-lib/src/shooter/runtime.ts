/**
 * The shooter family: the screens (title, story, stage intro, play, pause, keep going, the
 * helper offer, results, callsign, stage select, high scores, hangar, ending and credits), the
 * side-panel HUD, the save and the bot test interface. A stage in motion is `stage.ts`; the
 * bot's autopilot is `pilot.ts`.
 *
 * Every screen has a visible way back (B, and a Back item in lists) and a hint naming it.
 * Text is only ever shown by key; callsigns are keys from the world's list, never typed.
 */
import type { GameStatus, GameUnderTest, LevelDepth, StartOptions } from "../bot/interface.ts";
import { type PadState, NO_BUTTONS, createPadReader } from "../core/input.ts";
import type { GameInstance, RuntimeContext, RuntimeFactory, StepOutput } from "../core/runtime.ts";
import {
  EFFECT_NAMES,
  type BulletGroup,
  type EffectName,
  type FrameScene,
  type HudIcon,
  type LevelScene,
  type SceneEffect,
  type SceneSprite,
  type SceneText,
} from "../scene/protocol.ts";
import type { TextRole } from "../looks/style.ts";
import type { TextArg } from "../text/table.ts";
import type { ItemKind, Rank, StoryFile, Weapon } from "./data.ts";
import { type CurveStage, type DepthInput, shooterCurve, shooterDepth } from "./depth.ts";
import { type Catalog, loadCatalog, stageOrder } from "./parse.ts";
import { createPilot, intentToPad, type Pilot } from "./pilot.ts";
import { MATE_SPOTS, type Intent } from "./player.ts";
import { type ShooterSave, cleanSave, saveBytes } from "./save.ts";
import { HIGH_ROWS, betterRank, insertHigh, makesTable, rankFor } from "./score.ts";
import { StageSim, WRECK_TIME } from "./stage.ts";
import { LANCE_WARN } from "./patterns.ts";

export interface ShooterDefinition {
  readonly family: "shooter";
  /** The look id of the craft; the hangar's colours are looks of their own. */
  readonly craft: string;
  readonly intro?: string;
  readonly ending?: string;
}

type Screen =
  | "title"
  | "confirm"
  | "story"
  | "intro"
  | "play"
  | "pause"
  | "keep"
  | "offer"
  | "results"
  | "callsign"
  | "select"
  | "scores"
  | "hangar"
  | "credits";

const isEffectName = (n: string): n is EffectName =>
  (EFFECT_NAMES as readonly string[]).includes(n);
const ITEM_LOOK: Readonly<Record<ItemKind, string>> = {
  "cap-spread": "cap-spread",
  "cap-lance": "cap-lance",
  "cap-bees": "cap-bees",
  pchip: "pchip",
  bomb: "bomb-item",
  pip: "pip-item",
  mates: "mate-item",
  star: "star",
  feather: "feather",
};
/** Small pickups go in the bullets list; big ones are sprites. */
const SMALL_ITEMS: ReadonlySet<ItemKind> = new Set(["star", "pchip"]);
const WEAPON_HUD: Readonly<Record<Weapon, string>> = {
  spread: "hud-spread",
  lance: "hud-lance",
  bees: "hud-bees",
};
const RANK_KEY: Readonly<Record<Rank, string>> = {
  s: "ui.rank-s",
  a: "ui.rank-a",
  b: "ui.rank-b",
  c: "ui.rank-c",
};

/** A run of stages: the story, one stage from the select screen, the bonus, or the bot. */
interface Run {
  readonly kind: "story" | "single" | "bonus" | "bot" | "game";
  /** Index in the stage order. */
  stage: number;
  score: number;
  lives: number;
  power: number;
  weapon: Weapon;
  bombs: number;
  /** Continues in this run, and in this stage. */
  cont: number;
  stageCont: number;
  /** Where a continue starts. */
  checkpoint: number | undefined;
  /** A stage's declared start power above what was carried in (the `game` run's check). */
  readonly lies: string[];
}

interface Results {
  stage: string;
  score: number;
  beaten: number;
  chain: number;
  feather: boolean;
  noHit: boolean;
  cont: number;
  rank: Rank;
  newBest: boolean;
  t: number;
}

export const createShooterRuntime: RuntimeFactory = (ctx: RuntimeContext): GameInstance => {
  const def = ctx.definition as ShooterDefinition;
  if (!def || def.family !== "shooter" || typeof def.craft !== "string")
    throw new Error("not a shooter game");
  const cat: Catalog = loadCatalog(ctx);
  const tune = cat.tuning;
  const story = cat.world.stages;
  const order = stageOrder(cat);
  const colours = cat.hangar.colours;
  const startColour = colours.find((c) => "start" in c.unlock)?.id ?? colours[0]!.id;
  const save: ShooterSave = cleanSave(ctx.save, {
    startColour,
    stages: story.length,
    callsigns: cat.world.callsigns.length,
    colours: colours.length,
    maxBytes: Math.min(ctx.maxSaveBytes, 4096),
  });
  if (!colours.some((c) => c.id === save.col)) save.col = startColour;
  let saveDirty = false;
  const changed = () => {
    saveDirty = true;
  };
  const has = (k: string) => ctx.textKeys.has(k);

  // ---- state ---------------------------------------------------------------------------------
  const pad = createPadReader();
  let screen: Screen = "title";
  let cursor = 0;
  let tick = 0;
  let fade = 0.6;
  let sim: StageSim | null = null;
  let run: Run | null = null;
  let results: Results | null = null;
  let pendingLevel: LevelScene | null = null;
  let levelKey = "";
  let sounds: string[] = [];
  let leave = false;
  let shake = 0;
  let introT = 0;
  let bannerKey = "";
  let bannerT = 0;
  let storyPanels: StoryFile["sequences"][string] = [];
  let storyIndex = 0;
  let storyT = 0;
  let storyNext: () => void = () => {};
  let menuStage = cat.world.titleScene.stage;
  let menuRow = cat.world.titleScene.row;
  let menuT = 0;
  let selectFrom = 0;
  let creditsT = 0;
  let callsignFor = 0;
  let afterCallsign: () => void = () => {};
  let pauseFrom: Screen = "play";
  // the bot
  let bot = false;
  let botLevel = "";
  let botAssist = true;
  let botSeed = ctx.seed;
  let botRoute: number | undefined;
  let pilot: Pilot | null = null;
  let lastFrame: FrameScene | null = null;
  let won = false;
  let lost = false;
  let gameHurt = 0;
  let gameTime = 0;
  let gameStages: CurveStage[] = [];
  let seedCounter = ctx.seed;

  const sound = (n: string) => {
    if (!sounds.includes(n) && sounds.length < 12) sounds.push(n);
  };
  const banner = (key: string, secs = 2.6) => {
    if (has(key)) {
      bannerKey = key;
      bannerT = secs;
    }
  };
  const craftLook = (): string => colours.find((c) => c.id === save.col)?.look ?? def.craft;
  const stageSpec = (id: string) => cat.stages.get(id)!;

  // ---- levels ----------------------------------------------------------------------------------
  function showStage(id: string, boss = false): void {
    const st = stageSpec(id);
    const music = boss ? st.spec.bossMusic : st.spec.music;
    const key = `${id}:${music}`;
    if (key === levelKey) return;
    levelKey = key;
    pendingLevel = {
      type: "level",
      view: "aerial",
      width: st.width,
      height: st.height,
      tiles: Array.from(st.tiles),
      theme: st.spec.theme,
      background: st.spec.background,
      music,
      dark: false,
    };
  }
  function menuScene(stage: string, row: number): void {
    menuStage = stage;
    menuRow = row;
    menuT = 0;
    showStage(stage);
  }

  // ---- runs and stages -------------------------------------------------------------------------
  function newRun(kind: Run["kind"], stage: number): Run {
    const st = stageSpec(order[stage]!).spec;
    const fresh = kind === "story" || kind === "game";
    return {
      kind,
      stage,
      score: 0,
      lives: tune.lives,
      power: fresh ? 1 : st.start.power,
      weapon: fresh ? "spread" : st.start.weapon,
      bombs: fresh ? 3 : st.start.bombs,
      cont: 0,
      stageCont: 0,
      checkpoint: undefined,
      lies: [],
    };
  }

  function startStage(): void {
    const r = run!;
    bannerT = 0; // no word from the last stage carries over
    const id = order[r.stage]!;
    const st = stageSpec(id);
    if (r.kind === "game" && st.spec.start.power > r.power)
      r.lies.push(`${id} declares start power ${st.spec.start.power}, the run carried ${r.power}`);
    sim = new StageSim(cat, st, {
      seed: bot
        ? botSeed + r.stage * 101
        : (seedCounter = (seedCounter * 1103515245 + 12345) >>> 0),
      invulnerable: bot ? botAssist : false,
      helper: bot ? false : save.helper,
      carry: { power: r.power, weapon: r.weapon, bombs: r.bombs, lives: r.lives, score: r.score },
      checkpoint: r.checkpoint,
    });
    levelKey = "";
    showStage(id);
    pilot = bot || r.kind === "game" ? createPilot(sim, botRoute) : null;
    if (bot) {
      screen = "play";
      return;
    }
    screen = "intro";
    introT = 0;
    fade = 0.8;
  }

  function saveRun(): void {
    const r = run;
    if (!r || r.kind !== "story") return;
    save.run = {
      stage: r.stage,
      cp: r.checkpoint ?? -1,
      score: r.score,
      lives: r.lives,
      power: r.power,
      weapon: r.weapon,
      bombs: r.bombs,
      cont: r.cont,
    };
    changed();
  }

  /** The stage was cleared: bests, unlocks, results. */
  function clearStage(): void {
    const s = sim!;
    const r = run!;
    s.finish();
    const id = order[r.stage]!;
    const spec = stageSpec(id).spec;
    const stageScore = s.score.score - s.startScore;
    const noHit = s.log.hits === 0 && r.stageCont === 0;
    if (noHit) s.score.add(tune.noHitBonus);
    const rank = rankFor(s.score.score - s.startScore, spec.ranks);
    const best = save.best[id] ?? { s: 0, r: "", f: false };
    const newBest = stageScore > best.s;
    if (!bot) {
      save.best[id] = {
        s: Math.max(best.s, stageScore),
        r: betterRank(best.r, rank) ? rank : best.r,
        f: best.f || s.feather,
      };
      if (!save.open.includes(id)) save.open.push(id);
      for (const c of colours)
        if (
          "rank" in c.unlock &&
          c.unlock.stage === id &&
          (rank === "s" || (rank === "a" && c.unlock.rank === "a"))
        )
          if (!save.own.includes(c.id)) save.own.push(c.id);
      if (story.every((sid) => save.best[sid]?.f))
        save.bonusOpen = save.bonusOpen || !!cat.world.bonus;
      if (id === cat.world.bonus) {
        save.bonusDone = true;
        for (const c of colours)
          if ("bonus" in c.unlock && !save.own.includes(c.id)) save.own.push(c.id);
      }
      changed();
    }
    results = {
      stage: id,
      score: s.score.score - s.startScore,
      beaten: Math.round(s.beatenShare() * 100),
      chain: s.score.bestChain,
      feather: s.feather,
      noHit,
      cont: r.stageCont,
      rank,
      newBest,
      t: 0,
    };
    // carry the craft into the next stage
    r.score = s.score.score;
    r.lives = s.craft.lives;
    r.power = s.craft.power;
    r.weapon = s.craft.weapon;
    r.bombs = s.craft.bombs;
    r.checkpoint = undefined;
    r.stageCont = 0;
    if (bot) return;
    screen = "results";
    cursor = 0;
    bannerT = 0;
    sound("medal");
  }

  /** After the results: the story goes on, or back to where the run came from. */
  function afterResults(): void {
    const r = run!;
    const id = order[r.stage]!;
    const spec = stageSpec(id).spec;
    if (r.kind === "story") {
      const last = r.stage >= story.length - 1;
      const next = () => {
        if (last) {
          save.run = null;
          save.ending = true;
          changed();
          endRun(() => playStory(def.ending, () => toCredits()));
          return;
        }
        r.stage++;
        saveRun();
        startStage();
      };
      if (!last) {
        save.run = {
          stage: r.stage + 1,
          cp: -1,
          score: r.score,
          lives: r.lives,
          power: r.power,
          weapon: r.weapon,
          bombs: r.bombs,
          cont: r.cont,
        };
        changed();
      }
      if (spec.after && !last) playStory(spec.after, next);
      else if (spec.after && last) {
        save.run = null;
        save.ending = true;
        changed();
        playStory(spec.after, () => endRun(() => playStory(def.ending, () => toCredits())));
      } else next();
      return;
    }
    endRun(() => (r.kind === "bonus" ? toCredits() : toSelect()));
  }

  /** A run ends: a high score asks for a callsign first. */
  function endRun(then: () => void): void {
    const r = run;
    if (r && makesTable(save.high, r.score)) {
      callsignFor = r.score;
      afterCallsign = then;
      screen = "callsign";
      cursor = 0;
      return;
    }
    run = null;
    sim = null;
    then();
  }

  function toTitle(): void {
    sim = null;
    run = null;
    screen = "title";
    cursor = 0;
    fade = 0.6;
    menuScene(cat.world.titleScene.stage, cat.world.titleScene.row);
  }
  function toSelect(): void {
    sim = null;
    run = null;
    screen = "select";
    cursor = selectFrom;
    fade = 0.6;
    menuScene(cat.world.mapScene.stage, cat.world.mapScene.row);
  }
  function toCredits(): void {
    sim = null;
    run = null;
    screen = "credits";
    creditsT = 0;
    menuScene(story[story.length - 1] ?? cat.world.titleScene.stage, 0);
  }

  function playStory(name: string | undefined, then: () => void): void {
    const seq = name ? cat.story.sequences[name] : undefined;
    if (!seq || !seq.length) {
      then();
      return;
    }
    storyPanels = seq;
    storyIndex = 0;
    storyT = 0;
    storyNext = then;
    screen = "story";
    fade = 0.7;
    const p = seq[0]!;
    menuScene(p.stage, p.row);
  }

  function continueStage(): void {
    const r = run!;
    r.cont++;
    r.stageCont++;
    r.lives = tune.lives;
    r.score = sim!.score.score;
    r.power = Math.max(1, sim!.craft.power);
    r.weapon = sim!.craft.weapon;
    r.bombs = Math.max(3, sim!.craft.bombs);
    r.checkpoint =
      sim!.checkpoint < stageSpec(order[r.stage]!).height - 18 ? sim!.checkpoint : undefined;
    saveRun();
    if (r.stageCont === 3 && !save.helper && !save.offered) {
      save.offered = true;
      changed();
      screen = "offer";
      cursor = 0;
      return;
    }
    startStage();
  }

  // ---- input per screen --------------------------------------------------------------------------
  const titleItems = () => [
    ...(save.run ? [{ id: "continue", key: "ui.continue-game" }] : []),
    { id: "new", key: "ui.new-game" },
    { id: "select", key: "ui.stage-select" },
    { id: "scores", key: "ui.high-scores" },
    { id: "hangar", key: "ui.hangar" },
    { id: "leave", key: "ui.leave" },
  ];
  const pauseItems = () => [
    { id: "resume", key: "ui.keep-flying" },
    { id: "helper", key: save.helper ? "ui.helper-on" : "ui.helper-off" },
    { id: "restart", key: "ui.restart-cp" },
    { id: "title", key: "ui.back-title" },
  ];
  /** Stages on the select screen: those cleared, the next one, and the bonus when open. */
  const selectList = (): { id: string; open: boolean }[] => {
    const out = story.map((id, i) => ({
      id,
      open: i === 0 || save.open.includes(id) || save.open.includes(story[i - 1]!),
    }));
    if (cat.world.bonus) out.push({ id: cat.world.bonus, open: save.bonusOpen });
    return out;
  };
  const moveCursor = (n: number) => {
    if (pad.pressed("up")) {
      cursor = (cursor + n - 1) % n;
      sound("graze");
    }
    if (pad.pressed("down")) {
      cursor = (cursor + 1) % n;
      sound("graze");
    }
  };

  function stepMenus(): void {
    switch (screen) {
      case "title": {
        const items = titleItems();
        cursor = Math.min(cursor, items.length - 1);
        moveCursor(items.length);
        if (pad.pressed("b")) {
          // B on the title goes to Leave (one more press leaves)
          cursor = items.length - 1;
          return;
        }
        if (!pad.pressed("a") && !pad.pressed("start")) return;
        sound("powerup");
        const id = items[cursor]!.id;
        if (id === "continue" && save.run) {
          const sr = save.run;
          run = {
            ...newRun("story", sr.stage),
            score: sr.score,
            lives: sr.lives,
            power: sr.power,
            weapon: sr.weapon,
            bombs: sr.bombs,
            cont: sr.cont,
            checkpoint: sr.cp >= 0 ? sr.cp : undefined,
          };
          startStage();
        } else if (id === "new") {
          if (save.run) {
            screen = "confirm";
            cursor = 1;
          } else beginStory();
        } else if (id === "select") {
          selectFrom = 0;
          toSelect();
        } else if (id === "scores") {
          screen = "scores";
          cursor = 0;
        } else if (id === "hangar") {
          screen = "hangar";
          cursor = Math.max(
            0,
            colours.findIndex((c) => c.id === save.col),
          );
        } else if (id === "leave") leave = true;
        return;
      }
      case "confirm":
        moveCursor(2);
        if (pad.pressed("b")) {
          screen = "title";
          cursor = 1;
          return;
        }
        if (pad.pressed("a")) {
          if (cursor === 0) beginStory();
          else {
            screen = "title";
            cursor = 1;
          }
        }
        return;
      case "story": {
        storyT += 1 / 60;
        if (pad.pressed("b")) {
          // skip the whole sequence
          const then = storyNext;
          storyNext = () => {};
          then();
          return;
        }
        if (pad.pressed("a") || pad.pressed("start")) {
          const len = Math.max(10, (ctx.textLengths?.[storyPanels[storyIndex]!.text] ?? 40) / 1.4);
          if (storyT * 60 < len) {
            storyT = 99;
            return;
          }
          storyIndex++;
          storyT = 0;
          if (storyIndex >= storyPanels.length) {
            const then = storyNext;
            storyNext = () => {};
            then();
          } else {
            const p = storyPanels[storyIndex]!;
            if (p.stage !== menuStage || Math.abs(p.row - menuRow) > 4) menuScene(p.stage, p.row);
            sound("graze");
          }
        }
        return;
      }
      case "intro":
        introT += 1 / 60;
        if (introT > 0.4 && (pad.pressed("a") || pad.pressed("start") || introT > 3.2)) {
          screen = "play";
          fade = 0;
        }
        if (pad.pressed("b")) toTitleKeepingRun();
        return;
      case "pause": {
        const items = pauseItems();
        moveCursor(items.length);
        if (pad.pressed("b") || pad.pressed("start")) {
          screen = pauseFrom;
          return;
        }
        if (!pad.pressed("a")) return;
        const id = items[cursor]!.id;
        if (id === "resume") screen = pauseFrom;
        else if (id === "helper") {
          save.helper = !save.helper;
          changed();
        } else if (id === "restart") {
          const r = run!;
          r.checkpoint =
            sim!.checkpoint < stageSpec(order[r.stage]!).height - 18 ? sim!.checkpoint : undefined;
          r.score = sim!.startScore;
          startStage();
        } else if (id === "title") toTitleKeepingRun();
        return;
      }
      case "keep":
        moveCursor(2);
        if (pad.pressed("a")) {
          if (cursor === 0) continueStage();
          else {
            const r = run!;
            r.score = sim!.score.score;
            saveRun();
            endRun(() => toTitle());
          }
        }
        if (pad.pressed("b")) cursor = 1;
        return;
      case "offer":
        moveCursor(2);
        if (pad.pressed("a") || pad.pressed("b")) {
          if (pad.pressed("a") && cursor === 0) {
            save.helper = true;
            changed();
          }
          startStage();
        }
        return;
      case "results": {
        const res = results!;
        res.t += 1 / 60;
        if (pad.pressed("a") || pad.pressed("b") || pad.pressed("start")) {
          if (res.t < 3.4) res.t = 3.4;
          else afterResults();
        }
        return;
      }
      case "callsign": {
        const n = cat.world.callsigns.length;
        const cols = 4;
        if (pad.pressed("left")) cursor = (cursor + n - 1) % n;
        if (pad.pressed("right")) cursor = (cursor + 1) % n;
        if (pad.pressed("up")) cursor = (cursor + n - cols) % n;
        if (pad.pressed("down")) cursor = (cursor + cols) % n;
        if (pad.pressed("a") || pad.pressed("b")) {
          // B takes the callsign under the cursor too: a high score is never lost by backing out
          const r = run;
          insertHigh(save.high, {
            score: callsignFor,
            callsign: cursor,
            stage: r ? Math.min(story.length, r.stage) : 0,
            colour: Math.max(
              0,
              colours.findIndex((c) => c.id === save.col),
            ),
          });
          changed();
          sound("medal");
          run = null;
          sim = null;
          const then = afterCallsign;
          afterCallsign = () => {};
          then();
        }
        return;
      }
      case "select": {
        const list = selectList();
        const n = list.length + 1;
        if (pad.pressed("left") || pad.pressed("up")) cursor = (cursor + n - 1) % n;
        if (pad.pressed("right") || pad.pressed("down")) cursor = (cursor + 1) % n;
        if (pad.pressed("b")) {
          toTitle();
          return;
        }
        if (!pad.pressed("a")) return;
        if (cursor === list.length) {
          toTitle();
          return;
        }
        const it = list[cursor]!;
        if (!it.open) {
          sound("warn");
          return;
        }
        selectFrom = cursor;
        const idx = order.indexOf(it.id);
        run = newRun(it.id === cat.world.bonus ? "bonus" : "single", idx);
        startStage();
        return;
      }
      case "scores":
        if (pad.pressed("a") || pad.pressed("b")) toTitle();
        return;
      case "hangar": {
        const n = colours.length + 1;
        if (pad.pressed("left") || pad.pressed("up")) cursor = (cursor + n - 1) % n;
        if (pad.pressed("right") || pad.pressed("down")) cursor = (cursor + 1) % n;
        if (pad.pressed("b") || (pad.pressed("a") && cursor === colours.length)) {
          toTitle();
          return;
        }
        if (pad.pressed("a")) {
          const c = colours[cursor]!;
          if (save.own.includes(c.id)) {
            save.col = c.id;
            changed();
            sound("powerup");
          } else sound("warn");
        }
        return;
      }
      case "credits":
        creditsT += 1 / 60;
        if (
          pad.pressed("b") ||
          (creditsT > 2 && (pad.pressed("a") || pad.pressed("start"))) ||
          creditsT > 40
        )
          toTitle();
        return;
      default:
        return;
    }
  }

  function beginStory(): void {
    run = newRun("story", 0);
    save.run = null;
    changed();
    playStory(def.intro, () => {
      saveRun();
      startStage();
    });
  }
  function toTitleKeepingRun(): void {
    if (run?.kind === "story" && sim) {
      run.score = sim.startScore;
      saveRun();
    }
    toTitle();
  }

  // ---- play ----------------------------------------------------------------------------------------
  function intentFromPad(p: typeof pad): Intent {
    return {
      mx: (p.held("right") ? 1 : 0) - (p.held("left") ? 1 : 0),
      my: (p.held("down") ? 1 : 0) - (p.held("up") ? 1 : 0),
      fire: p.held("a"),
      focus: p.held("l"),
      bomb: p.pressed("b"),
      roll: p.pressed("x"),
      formation: p.pressed("r"),
    };
  }

  function stepPlay(): void {
    const s = sim!;
    if (!bot && pad.pressed("start")) {
      pauseFrom = "play";
      screen = "pause";
      cursor = 0;
      sound("graze");
      return;
    }
    const intent = intentFromPad(pad);
    const wasBoss = s.phase === "boss";
    s.step(intent);
    for (const n of s.sounds) sound(n);
    for (const e of s.effects)
      if (e.name === "boom-big" || e.name === "shock")
        shake = Math.max(shake, e.name === "shock" ? 0.5 : 0.8);
    if (!wasBoss && s.phase === "boss" && s.boss) {
      showStage(order[run!.stage]!, true);
      banner("ui.warning", 2.4);
    }
    if (s.boss && s.boss.state === "fight" && s.boss.fightT < 1 / 59) banner(s.boss.spec.name, 2.6);
    if (s.craftOut) {
      if (bot) {
        lost = true;
        return;
      }
      screen = "keep";
      cursor = 0;
      sound("warn");
      return;
    }
    if (s.phase === "clear" && s.clearT > 2.2) {
      clearStage();
      if (bot) {
        const r = run!;
        if (r.kind === "game")
          gameStages.push({
            id: order[r.stage]!,
            challenge: stageSpec(order[r.stage]!).spec.challenge,
            peak: s.log.peak,
            seconds: s.t,
          });
        if (r.kind === "game" && r.stage < story.length - 1) {
          gameHurt += s.log.hits;
          r.stage++;
          startStage();
        } else won = true;
      }
    }
  }

  // ---- drawing ---------------------------------------------------------------------------------------
  interface Canvas {
    sprites: SceneSprite[];
    texts: SceneText[];
    hud: HudIcon[];
    bullets: BulletGroup[];
    effects: SceneEffect[];
  }
  /**
   * Text roles (session 13d): only a game with a style file gets them, so its `style.json` says how
   * the title, headings, menus, the HUD and the story look; without one the scenes are as before.
   */
  const useRoles = Object.values(ctx.schemas).includes("style2d");
  let hudText = false;
  const roleOf = (key: string, size: number, extra?: { chars?: number }): TextRole => {
    if (hudText) return "hud";
    if (extra?.chars !== undefined) return "story";
    if (key === cat.world.title || size >= 52) return "title";
    if (size >= 38) return "heading";
    if (size >= 28) return "menu";
    if (size <= 22) return "small";
    return "body";
  };
  const text = (
    c: Canvas,
    key: string,
    x: number,
    y: number,
    size: number,
    anchor: "l" | "c" | "r" = "c",
    args?: TextArg[],
    color?: string,
    alpha?: number,
    extra?: { chars?: number; wrap?: number },
  ) => {
    if (!has(key) || c.texts.length >= 60) return;
    const role = useRoles ? roleOf(key, size, extra) : undefined;
    c.texts.push({
      key,
      x,
      y,
      space: "screen",
      anchor,
      size,
      ...(args ? { args } : {}),
      ...(color ? { color } : {}),
      ...(alpha !== undefined ? { alpha } : {}),
      ...(extra?.chars !== undefined
        ? { chars: Math.min(2000, Math.max(0, Math.floor(extra.chars))) }
        : {}),
      ...(extra?.wrap !== undefined ? { wrap: extra.wrap } : {}),
      ...(role ? { role } : {}),
    });
  };
  const num = (
    c: Canvas,
    n: number,
    x: number,
    y: number,
    size: number,
    anchor: "l" | "c" | "r" = "c",
    color?: string,
  ) => text(c, "ui.number", x, y, size, anchor, [Math.round(n)], color);
  const icon = (c: Canvas, look: string, x: number, y: number, scale = 1, alpha = 1) => {
    if (c.hud.length < 32)
      c.hud.push({
        look,
        x,
        y,
        ...(scale !== 1 ? { scale } : {}),
        ...(alpha !== 1 ? { alpha } : {}),
      });
  };
  const hint = (c: Canvas, key: string, y = 700) =>
    text(c, key, 640, y, 22, "c", undefined, "#f2ead8", 0.92);

  /** The view: the playfield's left edge sits at screen pixel 160. */
  let cam = { x: 0, y: 0 };
  const W = (fx: number) => cam.x + 4 + fx;
  const Hy = (fy: number) => cam.y + fy;

  function menuCanvas(): void {
    const st = stageSpec(menuStage);
    menuT += 1 / 60;
    // the ground drifts up slowly behind every menu, so no screen is ever still
    const top = Math.max(0, menuRow - menuT * 0.35);
    cam = { x: (st.width - 24) / 2 - 4, y: top };
  }

  function sidePanels(c: Canvas): void {
    icon(c, "side-panel", 80, 360);
    icon(c, "side-panel", 1200, 360);
  }

  function playCanvas(c: Canvas): void {
    const s = sim!;
    const tr = s.terrain;
    cam = { x: tr.offX + tr.swing - 4, y: tr.top };
    const id = (k: string) => k;
    // ground and air enemies
    for (const e of s.enemies) {
      if (e.gone || e.y < -3 || e.y > 21) continue;
      const fog =
        e.anchor !== "air" &&
        s.hazards.fogAt(tr.wy(e.y), tr) &&
        Math.hypot(e.x - s.craft.x, e.y - s.craft.y) > 6;
      const lift = e.anchor === "air" ? (e.spec.lift ?? 3) : (e.spec.lift ?? 0);
      c.sprites.push({
        id: id(`e${e.uid}`),
        look:
          e.spec.armour === "shell" && e.cracked && has(`${e.spec.look}-open`)
            ? `${e.spec.look}-open`
            : e.spec.look,
        x: W(e.x),
        y: Hy(e.y) + 0.5,
        z: e.anchor === "air" ? 1 : -1,
        state: "run",
        t: e.t + e.uid * 0.37,
        ...(e.rot ? { rot: e.rot } : {}),
        ...(lift > 0 ? { lift } : {}),
        ...(e.flash > 0 ? { flash: 0.85 } : {}),
        ...(fog ? { alpha: 0.35 } : {}),
      });
      // a glint on a fogged turret, so nothing is ever invisible
      if (fog && (tick + e.uid * 7) % 50 < 8)
        c.sprites.push({ id: `fg${e.uid}`, look: "glint", x: W(e.x), y: Hy(e.y), z: 3 });
    }
    // planes falling away and boats going down
    for (const w of s.wrecks) {
      const k = w.t / WRECK_TIME[w.kind];
      const shrink = w.kind === "wreck" ? 1 - 0.55 * k : 1 - 0.25 * k;
      c.sprites.push({
        id: id(`w${w.uid}`),
        look: w.look,
        x: W(w.x),
        y: Hy(w.y) + 0.5,
        z: w.kind === "wreck" ? 0.9 : -1.1,
        state: "hurt",
        t: w.t,
        sx: shrink,
        sy: shrink,
        tint: "#6a6660",
        alpha: w.kind === "wreck" ? 1 - 0.3 * k : 1 - k,
        ...(w.rot ? { rot: w.rot } : {}),
        ...(w.lift > 0 ? { lift: w.lift * (1 - k) } : {}),
      });
    }
    // the squadron strike sweeping up over the playfield
    const fly = cat.tuning.flyover;
    if (fly && s.strikeT >= 0) {
      const k = s.strikeT / fly.time;
      c.sprites.push({
        id: "strike",
        look: fly.look,
        x: W(12),
        y: Hy(20 - 26 * k),
        z: 6.5,
        lift: 5,
        state: "run",
        t: s.strikeT,
      });
    }
    // the boss
    const b = s.boss;
    if (b && b.state !== "gone") {
      const sunk = b.state === "down" ? Math.min(1, b.downT / 3) : 0;
      if (!(b.mode === "burrow" && !b.up && b.state === "fight")) {
        for (const pc of b.pieces)
          c.sprites.push({
            id: `bp${b.pieces.indexOf(pc)}`,
            look: b.spec.phases[b.phase]!.piece,
            x: W(pc.x),
            y: Hy(pc.y) + pc.h / 2,
            sx: pc.w / 4,
            sy: pc.h / 2.2,
            z: -0.5,
          });
        c.sprites.push({
          id: "boss",
          look: b.spec.look,
          x: W(b.x),
          y: Hy(b.y) + 1.5,
          z: 0.4,
          lift: 2,
          state: b.gulping ? "attack" : b.state === "down" ? "hurt" : "run",
          t: b.t,
          alpha: 1 - sunk * 0.6,
        });
        for (const p of b.parts) {
          if (!b.live(p) && !(p.broken && b.state === "down")) continue;
          if (p.broken) continue;
          const shellOpen = p.spec.role === "shell" && p.hp <= 0;
          c.sprites.push({
            id: `bpt${p.index}`,
            look:
              shellOpen && has(`${p.spec.look}-cracked`) ? `${p.spec.look}-cracked` : p.spec.look,
            x: W(p.x),
            y: Hy(p.y) + p.spec.size * 0.5,
            z: 0.6 + p.index * 0.01,
            lift: 2,
            state: p.spec.role === "core" && b.guarded() ? "idle" : "run",
            t: b.t + p.index,
            ...(p.flash > 0 ? { flash: 0.9 } : {}),
            ...(shellOpen ? { alpha: 0.55 } : {}),
          });
        }
      } else {
        // a burrower underground: a rumble where it will come up next
        c.sprites.push({ id: "boss-hole", look: "hole", x: W(b.x), y: Hy(b.y) + 0.6, z: -0.8 });
      }
      for (const bm of b.beams())
        c.sprites.push({
          id: `bb${b.beams().indexOf(bm)}`,
          look: "searchbeam",
          x: W(bm.ax),
          y: Hy(bm.ay),
          rot: Math.atan2(bm.by - bm.ay, bm.bx - bm.ax) - Math.PI / 2,
          sy: 6,
          alpha: bm.hot ? 0.9 : 0.25,
          z: 4,
        });
      if (b.squeezeNow > 0) {
        const wl = b.spec.phases[b.phase]!.wall;
        for (let k = 0; k < 5; k++) {
          c.sprites.push({
            id: `sql${k}`,
            look: wl,
            x: W(b.squeezeNow - 1.2),
            y: Hy(k * 4 + 3.5),
            sx: 1.4,
            sy: 1.1,
            z: 2.5,
          });
          c.sprites.push({
            id: `sqr${k}`,
            look: wl,
            x: W(24 - b.squeezeNow + 1.2),
            y: Hy(k * 4 + 3.5),
            sx: 1.4,
            sy: 1.1,
            z: 2.5,
            flip: true,
          });
        }
      }
      const crew = b.spec.crew ?? (b.spec.pilot ? { look: b.spec.pilot, leave: "float" } : null);
      if (crew && b.state === "down" && b.downT > 1.2) {
        const u = b.downT - 1.2;
        if (crew.leave === "float")
          c.sprites.push({
            id: "bolt-pilot",
            look: crew.look,
            x: W(b.x + Math.sin(b.downT * 2) * 0.8),
            y: Hy(b.y - u * 2.4),
            z: 6,
            lift: 4,
            state: "happy",
            t: b.downT,
          });
        else if (crew.leave === "chute")
          // three parachutes drifting down and away behind the falling plane
          for (let k = 0; k < 3; k++)
            c.sprites.push({
              id: `crew${k}`,
              look: crew.look,
              x: W(b.x + (k - 1) * 2.2 + Math.sin(b.downT * 1.5 + k) * 0.4),
              y: Hy(b.y + 1 + u * (0.9 + 0.2 * k)),
              z: 6,
              lift: Math.max(0, 3 - u),
              state: "run",
              t: b.downT + k,
            });
        else
          // the crew's boat rowing away from the side of the ship
          c.sprites.push({
            id: "crew-boat",
            look: crew.look,
            x: W(b.x + 3 + u * 1.4),
            y: Hy(b.y + 2 + u * 0.4),
            z: 0.5,
            state: "run",
            t: b.downT,
            rot: 0.5,
          });
      }
      // the boss's bar at the top of the playfield
      if (b.state === "fight" || b.state === "enter") {
        c.sprites.push({ id: "bossbar", look: "boss-bar", x: W(12), y: Hy(0.75), z: 7 });
        const segs = 20;
        const on = Math.ceil(b.share * segs);
        for (let k = 0; k < on; k++)
          c.sprites.push({
            id: `bs${k}`,
            look: "boss-seg",
            x: W(12 - 4.75 + k * 0.5),
            y: Hy(0.7),
            z: 7.1,
          });
      }
    }
    // hazards
    const hz: import("./hazards.ts").HazardSprite[] = [];
    for (const n of s.hazards.draw(tr, hz)) sound(n);
    hz.forEach((h, i) =>
      c.sprites.push({
        id: `hz${i}`,
        look: h.look,
        x: W(h.x),
        y: Hy(h.y),
        z: h.z,
        ...(h.rot !== undefined ? { rot: h.rot } : {}),
        ...(h.sx !== undefined ? { sx: h.sx } : {}),
        ...(h.sy !== undefined ? { sy: h.sy } : {}),
        ...(h.alpha !== undefined ? { alpha: h.alpha } : {}),
      }),
    );
    // movers
    for (const m of tr.movers) {
      if (!m.active) continue;
      const fy = tr.fy(m.y);
      if (fy < -m.spec.rect[1] - 2 || fy > 20 + m.spec.rect[1]) continue;
      c.sprites.push({
        id: `mv${m.spec.id}`,
        look: m.spec.look,
        x: W(tr.fx(m.x)),
        y: Hy(fy) + m.spec.rect[1] / 2,
        z: -1.5,
        state: "run",
        t: m.t,
      });
    }
    // the medal's hint: a glint now and then where the feather hides
    const medal = s.stage.spec.medal;
    if (medal && !s.feather && medal.reveal === "bomb" && tick % 90 < 10) {
      const fy = tr.fy(medal.at[1]);
      if (fy > -1 && fy < 19)
        c.sprites.push({
          id: "medal-hint",
          look: "glint",
          x: W(tr.fx(medal.at[0])),
          y: Hy(fy),
          z: 3,
        });
    }
    // items
    const small = new Map<string, number[]>();
    s.items.forEach((it, i) => {
      if (it.y < -1 || it.y > 19) return;
      const look = ITEM_LOOK[it.kind];
      if (SMALL_ITEMS.has(it.kind)) {
        const list = small.get(look) ?? [];
        list.push(W(it.x), Hy(it.y));
        small.set(look, list);
      } else
        c.sprites.push({
          id: `it${i}`,
          look,
          x: W(it.x),
          y: Hy(it.y) + 0.35,
          z: 2,
          state: "idle",
          t: it.t,
          lift: 1,
        });
    });
    // lances: a thin warning line, then the beam
    s.lances.forEach((l, i) => {
      const warn = l.t < LANCE_WARN;
      c.sprites.push({
        id: `ln${i}`,
        look: warn ? "lance-warn" : "lance-beam",
        x: W(l.x),
        y: Hy(l.y),
        rot: l.angle - Math.PI / 2,
        sy: 7,
        alpha: warn ? 0.4 + 0.5 * (l.t / LANCE_WARN) : 1,
        z: 4,
      });
    });
    for (const g of s.glints.slice(0, 12))
      c.effects.push({ name: "sparkle", x: W(g.x), y: Hy(g.y) });
    // the craft
    const cr = s.craft;
    if (s.phase !== "out") {
      const blinkHide = cr.blink > 0 && tick % 6 < 3;
      const rollK = cr.rollT > 0 ? Math.cos((1 - cr.rollT / tune.roll) * Math.PI * 2) : 1;
      c.sprites.push({
        id: "craft",
        look: craftLook(),
        x: W(cr.x),
        y: Hy(cr.y) + 0.55,
        z: 3,
        lift: 3,
        state: cr.rollT > 0 ? "jump" : cr.blink > 0 ? "hurt" : "run",
        t: tick / 60,
        rot: cr.bank * 0.12,
        sx: rollK,
        ...(blinkHide ? { alpha: 0.35 } : {}),
      });
      // the guns' flash: two steps on each shot
      if (tune.muzzle && cr.sinceFire < 2 && s.phase !== "clear")
        c.sprites.push({
          id: "muzzle",
          look: tune.muzzle,
          x: W(cr.x),
          y: Hy(cr.y) - 0.15,
          z: 3.1,
          alpha: cr.sinceFire === 0 ? 0.95 : 0.6,
          rot: cr.bank * 0.12,
          t: tick / 60,
        });
      if (cr.mates > 0) {
        const spot = MATE_SPOTS[cr.mateMode]!;
        for (const k of [0, 1])
          c.sprites.push({
            id: `mate${k}`,
            look: "wingmate",
            x: W(cr.x + spot[k * 2]!),
            y: Hy(cr.y + spot[k * 2 + 1]!) + 0.3,
            z: 2.9,
            lift: 3,
            state: "run",
            t: tick / 60 + k,
            ...(cr.mates < 3 && tick % 8 < 4 ? { alpha: 0.4 } : {}),
          });
      }
      if (cr.focus || save.helper)
        c.sprites.push({ id: "hitbox", look: "hitbox", x: W(cr.x), y: Hy(cr.y) + 0.15, z: 6 });
      if (cr.rollCd > 0 && cr.rollT <= 0)
        c.sprites.push({
          id: "roll-ring",
          look: "roll-ring",
          x: W(cr.x),
          y: Hy(cr.y) + 0.8,
          z: 2.8,
          alpha: 0.35 + 0.4 * (1 - cr.rollCd / tune.rollCooldown),
        });
      if (cr.shield > 0)
        c.sprites.push({
          id: "shield",
          look: "bomb-spark",
          x: W(cr.x),
          y: Hy(cr.y) + 0.9,
          z: 3.1,
          alpha: Math.min(1, cr.shield),
          t: tick / 60,
        });
    }
    // bullets: shots, then the enemies' (above), grouped by look
    const groups = new Map<string, { xy: number[]; ang: number[] }>();
    const put = (look: string, x: number, y: number, a: number) => {
      // only what can be seen: a bullet just past the edges is still flying, but isn't drawn
      const fx = x - cam.x - 4;
      const fy = y - cam.y;
      if (fx < -1 || fx > 25 || fy < -1 || fy > 19) return;
      let g = groups.get(look);
      if (!g) {
        g = { xy: [], ang: [] };
        groups.set(look, g);
      }
      g.xy.push(x, y);
      g.ang.push(a);
    };
    const wLook = cat.weapons[cr.weapon].look;
    for (let i = 0; i < s.shots.n; i++)
      put(
        s.shots.kind[i] === 1 ? cat.weapons.mate.look : wLook,
        W(s.shots.x[i]!),
        Hy(s.shots.y[i]!),
        Math.atan2(s.shots.vy[i]!, s.shots.vx[i]!) + Math.PI / 2,
      );
    for (const [look, list] of small) c.bullets.push({ look, xy: list });
    for (let i = 0; i < s.bullets.n; i++)
      put(
        s.lookNames[s.bullets.look[i]!]!,
        W(s.bullets.x[i]!),
        Hy(s.bullets.y[i]!),
        Math.atan2(s.bullets.vy[i]!, s.bullets.vx[i]!) + Math.PI / 2,
      );
    for (const [look, g] of groups)
      if (c.bullets.length < 16) c.bullets.push({ look, xy: g.xy, ang: g.ang });
    for (const e of s.effects)
      if (isEffectName(e.name) && c.effects.length < 30)
        c.effects.push({ name: e.name, x: W(e.x), y: Hy(e.y) });
    hudPlay(c);
  }

  function hudPlay(c: Canvas): void {
    hudText = true;
    try {
      hudLines(c);
    } finally {
      hudText = false;
    }
  }
  function hudLines(c: Canvas): void {
    const s = sim!;
    const cr = s.craft;
    sidePanels(c);
    // left: score, best, chain, progress
    text(c, "ui.score", 80, 40, 22, "c", undefined, "#ffd98a");
    num(c, s.score.score, 80, 70, 30);
    text(c, "ui.best", 80, 112, 20, "c", undefined, "#ffd98a");
    num(c, Math.max(save.high[0]?.score ?? 0, s.score.score), 80, 138, 24, "c", "#e8dcc8");
    text(c, "ui.chain", 80, 190, 22, "c", undefined, "#ffd98a");
    num(c, s.score.chain, 80, 222, 34, "c", s.score.chain >= 8 ? "#ffe27a" : "#ffffff");
    text(c, "ui.mult", 80, 258, 24, "c", [s.score.mult], "#8fe3ff");
    const segs = Math.ceil(s.score.chainShare() * 5);
    for (let k = 0; k < 5; k++) icon(c, k < segs ? "hud-seg" : "hud-seg-off", 44 + k * 18, 290);
    // the stage's progress: a bar with its checkpoints and where the craft is
    const bottom = s.stage.height - 18;
    icon(c, "hud-prog", 80, 500);
    for (const cp of s.stage.spec.checkpoints.slice(0, 3))
      icon(c, "hud-check", 80, 640 - (1 - cp / Math.max(1, bottom)) * 280);
    icon(c, "hud-prog-on", 80, 640 - (1 - s.terrain.top / Math.max(1, bottom)) * 280);
    // right: lives, pips, bombs, weapon, power, feather
    text(c, "ui.lives", 1200, 40, 22, "c", undefined, "#ffd98a");
    icon(c, "hud-life", 1170, 76);
    text(c, "ui.mult", 1222, 74, 26, "c", [cr.lives]);
    for (let k = 0; k < Math.min(5, cr.maxPips); k++)
      icon(
        c,
        k < cr.pips ? "hud-pip" : "hud-pip-empty",
        1200 - ((Math.min(5, cr.maxPips) - 1) * 24) / 2 + k * 24,
        118,
      );
    text(c, "ui.bombs", 1200, 160, 22, "c", undefined, "#ffd98a");
    for (let k = 0; k < Math.min(5, cr.bombs); k++)
      icon(c, "hud-bomb", 1200 - ((Math.min(5, cr.bombs) - 1) * 26) / 2 + k * 26, 196);
    text(c, "ui.power", 1200, 244, 22, "c", [cr.power], "#ffd98a");
    icon(c, WEAPON_HUD[cr.weapon], 1200, 284);
    for (let k = 0; k < 4; k++)
      icon(
        c,
        k < Math.floor((cr.chips / tune.chips) * 4) || cr.power >= 4 ? "hud-seg" : "hud-seg-off",
        1173 + k * 18,
        324,
      );
    if (cr.mates > 0) {
      icon(c, "hud-power", 1170, 372);
      num(c, Math.ceil(cr.mates), 1224, 372, 24);
    }
    text(c, "ui.feather", 1200, 430, 20, "c", undefined, "#ffd98a");
    if (s.stage.spec.medal)
      icon(
        c,
        s.feather || save.best[s.stage.id]?.f ? "hud-feather" : "hud-feather-empty",
        1200,
        470,
        s.feather ? 1.2 : 1,
      );
    if (save.helper) text(c, "ui.helper-tag", 1200, 690, 18, "c", undefined, "#9fe8b0");
    // a reminder of the buttons for the first seconds of a stage
    if (s.t < 6 && s.phase === "play") hint(c, "ui.controls", 690);
    if (bannerT > 0)
      text(
        c,
        bannerKey,
        640,
        300,
        52,
        "c",
        undefined,
        bannerKey === "ui.warning" ? "#ff8a7a" : "#ffffff",
        Math.min(1, bannerT * 1.5),
      );
  }

  // ---- the screens' canvases ---------------------------------------------------------------------
  function list(
    c: Canvas,
    items: { key: string; args?: TextArg[] }[],
    titleKey: string,
    y0 = 250,
    gap = 58,
  ): void {
    icon(c, "menu-wide", 640, y0 - 100 + ((items.length - 1) * gap + 170) / 2, 0.8);
    text(c, titleKey, 640, y0 - 64, 42, "c", undefined, "#ffe9b0");
    items.forEach((it, i) => {
      const y = y0 + i * gap;
      if (i === cursor) icon(c, "cursor", 640, y + 2);
      text(c, it.key, 640, y, 30, "c", it.args, i === cursor ? "#ffffff" : "#e6dccb");
    });
  }

  function titleCanvas(c: Canvas): void {
    menuCanvas();
    const art = cat.world.titleArt;
    if (art) {
      icon(c, art, 640, 360);
      titleMenu(c, 960, 400, 44, 0.92);
      return;
    }
    // the Sparkwing flies over the harbour, banking now and then
    const t = menuT;
    c.sprites.push({
      id: "title-craft",
      look: craftLook(),
      x: W(12 + Math.sin(t * 0.6) * 5),
      y: Hy(12 + Math.sin(t * 0.9) * 1.2),
      z: 3,
      lift: 3,
      state: "run",
      t,
      rot: Math.cos(t * 0.6) * 0.15,
    });
    c.sprites.push({
      id: "title-mate1",
      look: "wingmate",
      x: W(9 + Math.sin(t * 0.6 + 0.5) * 5),
      y: Hy(14),
      z: 2.9,
      lift: 3,
      state: "run",
      t,
    });
    c.sprites.push({
      id: "title-mate2",
      look: "wingmate",
      x: W(15 + Math.sin(t * 0.6 + 0.5) * 5),
      y: Hy(14),
      z: 2.9,
      lift: 3,
      state: "run",
      t: t + 1,
    });
    icon(c, "logo-wings", 640, 150);
    text(c, cat.world.title, 640, 132, 58, "c", undefined, "#fff4d0");
    titleMenu(c, 640, 330, 50, 1);
  }

  /** The title's menu (or the new-campaign question), its panel round its items. */
  function titleMenu(c: Canvas, x: number, y0: number, gap: number, k: number): void {
    const size = Math.round(28 * Math.min(1, k + 0.1));
    if (screen === "confirm") {
      icon(c, "menu-panel", x, y0 + 110, 0.9 * k);
      text(c, "ui.confirm-new", x, y0 + 50, 24, "c", undefined, "#ffe9b0", 1, {
        wrap: Math.round(320 * k),
      });
      [0, 1].forEach((i) => {
        const y = y0 + 150 + Math.round(i * 52 * k);
        if (i === cursor) icon(c, "cursor", x, y + 2, 0.7);
        text(c, i === 0 ? "ui.yes" : "ui.no", x, y, size, "c");
      });
      hint(c, "ui.menu-hint");
      return;
    }
    const items = titleItems();
    icon(c, "menu-panel", x, y0 + ((items.length - 1) * gap) / 2, k);
    items.forEach((it, i) => {
      const y = y0 + i * gap;
      if (i === cursor) icon(c, "cursor", x, y + 2, 0.85 * k);
      text(c, it.key, x, y, size, "c", undefined, i === cursor ? "#ffffff" : "#e6dccb");
    });
    hint(c, "ui.title-hint");
  }

  function storyCanvas(c: Canvas): void {
    const p = storyPanels[storyIndex];
    if (!p) return;
    menuCanvas();
    for (const [i, s] of p.sprites.entries())
      c.sprites.push({
        id: `st${i}`,
        look: s.look,
        x: W(s.x + Math.sin(menuT * 0.8 + i) * 0.2),
        y: Hy(s.y + Math.sin(menuT * 1.3 + i) * 0.15),
        z: 3,
        ...(s.lift ? { lift: s.lift } : {}),
        ...(s.scale ? { sx: s.scale, sy: s.scale } : {}),
        state: s.state ?? "run",
        t: menuT + i,
      });
    icon(c, "story-box", 640, 600);
    if (p.speaker) icon(c, p.speaker, 230, 600, 1.6);
    const typed = storyT * 60 * 1.4;
    text(c, p.text, p.speaker ? 310 : 210, 596, 26, "l", undefined, "#ffffff", 1, {
      chars: typed,
      wrap: p.speaker ? 760 : 860,
    });
    text(c, "ui.next", 1090, 664, 18, "r", undefined, "#ccddee", 0.5 + 0.5 * Math.sin(tick / 15));
    hint(c, "ui.skip", 40);
  }

  function introCanvas(c: Canvas): void {
    const id = order[run!.stage]!;
    const spec = stageSpec(id).spec;
    const k = Math.min(1, introT * 3) * Math.min(1, (3.2 - introT) * 3);
    icon(c, "menu-small", 640, 290, 1.25, k);
    text(c, "ui.stage-n", 640, 196, 22, "c", [run!.stage + 1], "#ffd98a", k);
    text(c, spec.title, 640, 236, 38, "c", undefined, "#ffffff", k);
    text(c, spec.goal, 640, 318, 22, "c", undefined, "#e6dccb", k, { wrap: 400 });
    if (spec.radio) {
      icon(c, "story-box", 640, 600, 0.9, k);
      icon(c, "nana", 270, 600, 1.3, k);
      text(c, spec.radio, 340, 596, 23, "l", undefined, "#ffffff", k, {
        chars: introT * 60 * 1.6,
        wrap: 700,
      });
    }
  }

  function pauseCanvas(c: Canvas): void {
    list(c, pauseItems(), "ui.paused", 290, 56);
    hint(c, "ui.pause-hint");
  }

  function yesNo(c: Canvas, titleKey: string, sub?: string): void {
    icon(c, "menu-small", 640, 360, 1.2);
    text(c, titleKey, 640, 268, 34, "c", undefined, "#ffe9b0", 1, { wrap: 380 });
    if (sub) text(c, sub, 640, 322, 20, "c", undefined, "#e6dccb", 1, { wrap: 380 });
    [0, 1].forEach((i) => {
      const y = 392 + i * 48;
      if (i === cursor) icon(c, "cursor", 640, y + 2, 0.7);
      text(c, i === 0 ? "ui.yes" : "ui.no", 640, y, 30, "c");
    });
  }

  function resultsCanvas(c: Canvas): void {
    const r = results!;
    const spec = stageSpec(r.stage).spec;
    icon(c, "menu-wide", 640, 360);
    text(c, "ui.results", 640, 180, 38, "c", undefined, "#ffe9b0");
    text(c, spec.title, 640, 222, 26, "c");
    const rows: [string, number | string, boolean][] = [
      ["ui.r-score", r.score, true],
      ["ui.r-beaten", r.beaten, true],
      ["ui.r-chain", r.chain, true],
      ["ui.r-feather", r.feather ? "ui.yes" : "ui.no", false],
      ["ui.r-nohit", r.noHit ? "ui.yes" : "ui.no", false],
      ["ui.r-continues", r.cont, true],
    ];
    rows.forEach(([key, value, isNum], i) => {
      const at = 0.35 + i * 0.4;
      if (r.t < at) return;
      const y = 268 + i * 40;
      text(c, key, 430, y, 26, "l", undefined, "#e6dccb");
      if (isNum) num(c, Math.min(1, (r.t - at) / 0.4) * (value as number), 850, y, 28, "r");
      else text(c, value as string, 850, y, 28, "r");
    });
    if (r.t > 2.9) {
      icon(c, "rank-s", 640, 528, 1.1);
      text(c, RANK_KEY[r.rank], 640, 516, 48, "c", undefined, "#2a1f3d");
      if (r.newBest && tick % 40 < 30)
        text(c, "ui.new-best", 820, 528, 26, "c", undefined, "#ffe27a");
    }
    hint(c, "ui.results-hint", 690);
  }

  function callsignCanvas(c: Canvas): void {
    icon(c, "menu-wide", 640, 360);
    text(c, "ui.new-high", 640, 186, 36, "c", undefined, "#ffe9b0");
    num(c, callsignFor, 640, 232, 32);
    cat.world.callsigns.forEach((k, i) => {
      const x = 640 + ((i % 4) - 1.5) * 150;
      const y = 300 + Math.floor(i / 4) * 64;
      if (i === cursor) icon(c, "cursor", x, y + 2, 0.4);
      text(c, k, x, y, 24, "c", undefined, i === cursor ? "#ffffff" : "#e6dccb");
    });
    hint(c, "ui.callsign-hint", 690);
  }

  function selectCanvas(c: Canvas): void {
    menuCanvas();
    const items = selectList();
    text(c, "ui.select-title", 640, 60, 42, "c", undefined, "#fff4d0");
    // the route between the islands, then a marker on each
    items.forEach((it, i) => {
      const at = cat.world.map[it.id];
      if (!at) return;
      const best = save.best[it.id];
      icon(
        c,
        !it.open ? "marker-lock" : best?.r ? "marker-done" : "marker",
        at[0],
        at[1],
        i === cursor ? 1.25 : 1,
      );
    });
    const cur = items[cursor];
    const at = cur ? cat.world.map[cur.id] : undefined;
    if (at) icon(c, craftLook(), at[0], at[1] - 44 + Math.sin(tick / 12) * 4, 0.9);
    icon(c, "menu-small", 640, 580, 1);
    if (cur) {
      const spec = stageSpec(cur.id).spec;
      if (cur.open) {
        text(c, spec.title, 640, 548, 28, "c");
        const best = save.best[cur.id];
        text(c, "ui.best-score", 580, 604, 24, "c", [best?.s ?? 0], "#e6dccb");
        if (best?.r) text(c, RANK_KEY[best.r], 710, 604, 30, "c", undefined, "#ffe27a");
        icon(c, best?.f ? "hud-feather" : "hud-feather-empty", 760, 604);
      } else text(c, "ui.locked", 640, 580, 30, "c", undefined, "#b8b0c8");
    } else {
      text(c, "ui.back", 640, 580, 32, "c");
    }
    hint(c, "ui.select-hint");
  }

  function scoresCanvas(c: Canvas): void {
    menuCanvas();
    icon(c, "menu-wide", 640, 360);
    text(c, "ui.scores-title", 640, 180, 40, "c", undefined, "#ffe9b0");
    if (!save.high.length) text(c, "ui.scores-empty", 640, 360, 28, "c", undefined, "#e6dccb");
    save.high.slice(0, HIGH_ROWS).forEach((h, i) => {
      const y = 250 + i * 60;
      num(c, i + 1, 380, y, 30, "c", "#ffd98a");
      const cs = cat.world.callsigns[h.callsign];
      if (cs) text(c, cs, 470, y, 30, "l");
      num(c, h.score, 900, y, 30, "r");
      const look = colours[h.colour]?.look;
      if (look) icon(c, look, 960, y, 0.7);
    });
    hint(c, "ui.back-hint", 690);
  }

  function hangarCanvas(c: Canvas): void {
    menuCanvas();
    icon(c, "menu-wide", 640, 360);
    text(c, "ui.hangar-title", 640, 180, 40, "c", undefined, "#ffe9b0");
    colours.forEach((col, i) => {
      const x = 640 + ((i % 4) - 1.5) * 150;
      const y = 262 + Math.floor(i / 4) * 130;
      const own = save.own.includes(col.id);
      icon(c, col.look, x, y, i === cursor ? 1.5 : 1.2, own ? 1 : 0.3);
      text(
        c,
        own ? col.name : "ui.locked",
        x,
        y + 70,
        20,
        "c",
        undefined,
        save.col === col.id ? "#ffe27a" : "#e6dccb",
      );
      if (i === cursor) icon(c, "sparkle-ring", x, y, 1.1);
    });
    const back = cursor === colours.length;
    if (back) icon(c, "cursor", 640, 528, 0.6);
    text(c, "ui.back", 640, 526, 28, "c");
    const sel = colours[cursor];
    if (sel && !save.own.includes(sel.id)) {
      const u = sel.unlock;
      if ("rank" in u)
        text(
          c,
          "ui.unlock-rank",
          640,
          630,
          22,
          "c",
          [{ key: stageSpec(u.stage).spec.title }],
          "#d8d0e8",
        );
      else if ("bonus" in u) text(c, "ui.unlock-bonus", 640, 630, 22, "c", undefined, "#d8d0e8");
    }
    hint(c, "ui.hangar-hint", 690);
  }

  function creditsCanvas(c: Canvas): void {
    menuCanvas();
    // the flight home: the credits rise over the last place
    c.sprites.push({
      id: "cr-craft",
      look: craftLook(),
      x: W(12 + Math.sin(creditsT * 0.5) * 4),
      y: Hy(12),
      z: 3,
      lift: 3,
      state: "happy",
      t: creditsT,
    });
    cat.world.credits.forEach((k, i) => {
      const y = 760 + i * 64 - creditsT * 40;
      if (y > -40 && y < 760)
        text(c, k, 640, y, i === 0 ? 44 : 28, "c", undefined, i === 0 ? "#ffe9b0" : "#ffffff");
    });
    const endY = 760 + cat.world.credits.length * 64 - creditsT * 40 + 60;
    if (endY < 400) text(c, "ui.the-end", 640, Math.max(300, endY), 56, "c", undefined, "#ffe27a");
    hint(c, "ui.skip", 40);
  }

  // ---- the frame -------------------------------------------------------------------------------------
  function frame(): FrameScene {
    const c: Canvas = { sprites: [], texts: [], hud: [], bullets: [], effects: [] };
    let edits: { x: number; y: number; code: number }[] = [];
    switch (screen) {
      case "play":
      case "pause":
      case "keep":
      case "offer":
        playCanvas(c);
        edits = sim ? [...sim.terrain.edits] : [];
        if (screen === "pause") pauseCanvas(c);
        if (screen === "keep") yesNo(c, "ui.keep-going", "ui.keep-going-sub");
        if (screen === "offer") yesNo(c, "ui.helper-offer", "ui.helper-offer-sub");
        if (screen === "keep" || screen === "offer") hint(c, "ui.menu-hint");
        break;
      case "intro":
        playCanvas(c);
        introCanvas(c);
        break;
      case "results":
      case "callsign":
        if (sim) playCanvas(c);
        else menuCanvas();
        if (screen === "results") resultsCanvas(c);
        else callsignCanvas(c);
        break;
      case "title":
      case "confirm":
        titleCanvas(c);
        break;
      case "story":
        storyCanvas(c);
        break;
      case "select":
        selectCanvas(c);
        break;
      case "scores":
        scoresCanvas(c);
        break;
      case "hangar":
        hangarCanvas(c);
        break;
      case "credits":
        creditsCanvas(c);
        break;
    }
    if (
      screen !== "play" &&
      screen !== "pause" &&
      screen !== "keep" &&
      screen !== "offer" &&
      screen !== "intro" &&
      screen !== "results" &&
      screen !== "callsign" &&
      !(cat.world.titleArt && (screen === "title" || screen === "confirm"))
    )
      sidePanels(c);
    const f: FrameScene = {
      type: "frame",
      tick,
      camera: { x: cam.x, y: cam.y, zoom: 1, shake },
      sprites: c.sprites,
      ...(c.bullets.length ? { bullets: c.bullets } : {}),
      tileEdits: edits,
      texts: c.texts,
      hud: c.hud,
      effects: c.effects,
      sounds,
      overlay: {
        fade,
        dim: screen === "pause" || screen === "keep" || screen === "offer" ? 0.35 : 0,
      },
    };
    return f;
  }

  // ---- the step -----------------------------------------------------------------------------------
  menuScene(cat.world.titleScene.stage, cat.world.titleScene.row);

  function step(p: PadState): StepOutput {
    tick++;
    sounds = [];
    pad.update(p);
    fade = Math.max(0, fade - 1 / 30);
    shake = Math.max(0, shake - 1 / 20);
    bannerT = Math.max(0, bannerT - 1 / 60);
    if (screen === "play" && sim) stepPlay();
    else stepMenus();
    const scenes: StepOutput["scenes"] = [];
    if (pendingLevel) {
      scenes.push(pendingLevel);
      pendingLevel = null;
    }
    lastFrame = frame();
    scenes.push(lastFrame);
    const out: { scenes: typeof scenes; save?: unknown; exit?: boolean } = { scenes };
    if (saveDirty && !bot && saveBytes(save) <= ctx.maxSaveBytes) {
      saveDirty = false;
      out.save = JSON.parse(JSON.stringify(save)) as unknown;
    }
    if (leave) out.exit = true;
    return out;
  }

  // ---- the bot test interface --------------------------------------------------------------------
  const test: GameUnderTest & {
    warp(to: number, budget?: number): boolean;
    fly(seconds: number): string;
  } = {
    levels: () => [...order, "game"],
    start(level: string, options: StartOptions & { route?: number }) {
      bot = true;
      botLevel = level;
      botAssist = options.assist?.invulnerable ?? true;
      botSeed = options.seed;
      botRoute = options.route;
      won = false;
      lost = false;
      gameHurt = 0;
      gameTime = 0;
      gameStages = [];
      if (level === "game") run = newRun("game", 0);
      else {
        const idx = order.indexOf(level);
        if (idx < 0) throw new Error(`no stage ${level}`);
        run = newRun("bot", idx);
      }
      startStage();
    },
    /**
     * Tools only (`games:fps`): the pilot flies on, at most `budget` steps a call, until the stage
     * is `to` of the way through (1: the boss fight has begun). True once it is there or over.
     */
    warp(to: number, budget = 900): boolean {
      for (let i = 0; i < budget; i++) {
        if (!bot || !sim || won || lost) return true;
        if (to >= 1 ? sim.boss?.state === "fight" : this.status().progress >= to) return true;
        this.step(this.pilot());
      }
      return false;
    },
    /**
     * Tools only (`games:walk` and the screen pictures): the pilot flies ordinary play (not the
     * bot's) for up to `seconds`, stopping as soon as another screen comes up. Returns the screen.
     */
    fly(seconds: number): string {
      for (let i = 0; i < seconds * 60; i++) {
        if (bot || screen !== "play" || !sim) break;
        pilot ??= createPilot(sim);
        tick++;
        bannerT = Math.max(0, bannerT - 1 / 60);
        pad.update(intentToPad(pilot.intent()));
        stepPlay();
      }
      return screen;
    },
    step(p: PadState) {
      if (!bot || !sim) return;
      if (won || lost) return;
      pad.update(p);
      stepPlay();
      gameTime += 1 / 60;
      tick++;
      lastFrame = null;
    },
    status(): GameStatus {
      const s = sim;
      const hurt = s ? s.log.hits : 0;
      return {
        outcome: won ? "won" : lost ? "lost" : "playing",
        level: botLevel,
        time: botLevel === "game" ? gameTime : (s?.t ?? 0),
        progress:
          botLevel === "game" && run
            ? (run.stage + (s?.progress() ?? 0)) / story.length
            : (s?.progress() ?? 0),
        hurt: hurt + gameHurt,
      };
    },
    pilot(): PadState {
      if (!sim || !pilot) return NO_BUTTONS;
      return intentToPad(pilot.intent());
    },
    facts() {
      return {
        stages: story.length,
        bonus: cat.world.bonus ? 1 : 0,
        enemies: Object.keys(cat.enemies).length,
        patterns: Object.keys(cat.patterns).length,
        bosses: Object.keys(cat.bosses).length,
        colours: colours.length,
        callsigns: cat.world.callsigns.length,
        lies: run?.lies.length ?? 0,
        saveBytes: saveBytes(save),
        screen,
        score: sim?.score.score ?? 0,
        boss: sim?.boss ? `${sim.boss.mode} ${sim.boss.share.toFixed(2)}` : "",
        bombs: sim?.craft.bombs ?? 0,
      };
    },
    scene() {
      return lastFrame ?? frame();
    },
    depth(): LevelDepth | null {
      if (!sim || !run) return null;
      if (botLevel === "game") {
        const problems = [...run.lies, ...(won ? shooterCurve(cat, gameStages, gameTime) : [])];
        return {
          measures: {
            stages: gameStages.map((s) => s.id),
            seconds: Math.round(gameTime),
            peaks: gameStages.map((s) => String(s.peak)),
            hits: gameHurt + sim.log.hits,
            won,
          },
          problems,
        };
      }
      const id = order[run.stage]!;
      const input: DepthInput = {
        cat,
        stageId: id,
        log: sim.log,
        terrain: sim.terrain,
        done: won || sim.phase === "clear",
        seconds: sim.t,
      };
      const d = shooterDepth(input);
      if (run.lies.length) return { measures: d.measures, problems: [...d.problems, ...run.lies] };
      return d;
    },
  };

  return { step, test };
};
