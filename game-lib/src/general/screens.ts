/**
 * The standard screens every general game gets (session 14b): the title, the level select, how
 * to play (from the declared controls), pause, the results and the end. They draw with text
 * keys only (`SCREEN_TEXT`, written into `text.json` when a game is made) and the game's own
 * text styles, over the game's own picture dimmed. A key the game lacks is simply not drawn.
 */
import { type Button, type PadState } from "../core/input.ts";
import type { Outcome } from "../bot/interface.ts";
import type { GeneralSave } from "./runtime.ts";
import type { Draw2D, Draw3D } from "./draw.ts";

/** The words the screens use, with their English defaults (a made game writes these into `text.json`). */
export const SCREEN_TEXT: Readonly<Record<string, string>> = {
  "ui.play": "Play",
  "ui.continue": "Continue",
  "ui.levels": "Levels",
  "ui.how": "How to play",
  "ui.quit": "Quit",
  "ui.resume": "Resume",
  "ui.restart": "Restart",
  "ui.title": "Title screen",
  "ui.paused": "Paused",
  "ui.next": "Next level",
  "ui.retry": "Try again",
  "ui.won": "Level complete!",
  "ui.lost": "Game over",
  "ui.the-end": "The end",
  "ui.score": "Score {0}",
  "ui.best": "Best {0}",
  "ui.time": "Time {0:time}",
  "ui.level": "Level {0}",
  "ui.locked": "Locked",
  "ui.control": "{0}   {1}",
  "ui.stars-0": "☆ ☆ ☆",
  "ui.stars-1": "★ ☆ ☆",
  "ui.stars-2": "★ ★ ☆",
  "ui.stars-3": "★ ★ ★",
  "ui.back": "{0}  Back",
  "ui.choose": "{0}  Choose",
  "ui.pause": "{0}  Pause",
};

export type ScreenAction =
  | { readonly kind: "start"; readonly level: number }
  | { readonly kind: "restart" }
  | { readonly kind: "next" }
  | { readonly kind: "exit" };

export interface ScreenInfo {
  readonly outcome: Outcome;
  readonly index: number;
  readonly time: number;
}

export interface MetaScreens {
  /** Straight into play (the bot, and after a menu starts a level). */
  play(): void;
  /** The game steps only while this is true. */
  playing(): boolean;
  step(pad: PadState, info: ScreenInfo): ScreenAction | null;
  draw(d: Draw2D | Draw3D, info: ScreenInfo & { readonly score: number }): void;
  readonly mode: string;
}

type Mode = "title" | "select" | "how" | "play" | "pause" | "result" | "end";

interface Item {
  readonly key: string;
  readonly act: () => ScreenAction | null;
}

const PANEL = "#0f1320";
const HILITE = "#ffffff";
const LOCKED = "#5c6272";

export function createScreens(options: {
  readonly levels: readonly string[];
  readonly controls: readonly (readonly [Button, string])[];
  readonly has: (key: string) => boolean;
  readonly save: () => GeneralSave;
  readonly dim3: boolean;
}): MetaScreens {
  const { levels, controls, has, save } = options;
  let mode: Mode = "title";
  let from: Mode = "title";
  let at = 0;
  let prev: PadState | null = null;
  const held: Record<string, number> = {};
  let resultWait = 0;

  const unlocked = (i: number) =>
    i === 0 || save().done[levels[i - 1]!] === 1 || save().done[levels[i]!] === 1;
  const firstUnfinished = () => {
    const i = levels.findIndex((l) => !save().done[l]);
    return i < 0 ? 0 : i;
  };
  const go = (m: Mode) => {
    if (m === "how") from = mode;
    mode = m;
    at = m === "select" ? Math.min(levels.length - 1, firstUnfinished()) : 0;
  };

  const items = (info: ScreenInfo): Item[] => {
    const out: Item[] = [];
    const add = (key: string, act: () => ScreenAction | null) => {
      if (has(key)) out.push({ key, act });
    };
    switch (mode) {
      case "title": {
        const anyDone = levels.some((l) => save().done[l]);
        add(anyDone ? "ui.continue" : "ui.play", () => {
          mode = "play";
          return { kind: "start", level: firstUnfinished() };
        });
        if (levels.length > 1) add("ui.levels", () => (go("select"), null));
        if (controls.length) add("ui.how", () => (go("how"), null));
        add("ui.quit", () => ({ kind: "exit" }));
        break;
      }
      case "pause":
        add("ui.resume", () => ((mode = "play"), null));
        add("ui.restart", () => ((mode = "play"), { kind: "restart" }));
        if (controls.length) add("ui.how", () => (go("how"), null));
        if (levels.length > 1) add("ui.levels", () => (go("select"), null));
        add("ui.title", () => (go("title"), null));
        break;
      case "result":
        if (info.outcome === "won" && info.index < levels.length - 1)
          add("ui.next", () => ((mode = "play"), { kind: "next" }));
        add("ui.retry", () => ((mode = "play"), { kind: "restart" }));
        if (levels.length > 1) add("ui.levels", () => (go("select"), null));
        add("ui.title", () => (go("title"), null));
        break;
      case "end":
        if (levels.length > 1) add("ui.levels", () => (go("select"), null));
        add("ui.retry", () => ((mode = "play"), { kind: "restart" }));
        add("ui.title", () => (go("title"), null));
        break;
      default:
        break;
    }
    return out;
  };

  const repeat = (pad: PadState, b: keyof PadState): boolean => {
    const h = pad[b] ? (held[b] ?? 0) + 1 : 0;
    held[b] = h;
    return h === 1 || (h > 16 && (h - 16) % 5 === 0);
  };

  return {
    get mode() {
      return mode;
    },
    play() {
      mode = "play";
      resultWait = 0;
    },
    playing: () => mode === "play",
    step(pad, info) {
      const pressed = (b: keyof PadState) => pad[b] && !(prev?.[b] ?? false);
      const up = repeat(pad, "up");
      const down = repeat(pad, "down");
      const left = repeat(pad, "left");
      const right = repeat(pad, "right");
      const a = pressed("a") || (pressed("start") && mode !== "play");
      const b = pressed("b");
      const start = pressed("start");
      prev = pad;
      if (mode === "play") {
        if (info.outcome !== "playing") {
          resultWait += 1 / 60;
          if (resultWait > 1.2) {
            resultWait = 0;
            mode = info.outcome === "won" && info.index === levels.length - 1 ? "end" : "result";
            at = 0;
          }
          return null;
        }
        resultWait = 0;
        if (start) {
          mode = "pause";
          at = 0;
        }
        return null;
      }
      if (mode === "how") {
        if (a || b) mode = from;
        return null;
      }
      if (mode === "select") {
        const cols = Math.min(4, levels.length);
        if (left) at = (at - 1 + levels.length) % levels.length;
        if (right) at = (at + 1) % levels.length;
        if (up) at = Math.max(0, at - cols);
        if (down) at = Math.min(levels.length - 1, at + cols);
        if (b) mode = from === "pause" ? "pause" : "title";
        if (a && unlocked(at)) {
          mode = "play";
          return { kind: "start", level: at };
        }
        return null;
      }
      const list = items(info);
      if (!list.length) return null;
      at = Math.min(at, list.length - 1);
      if (up || left) at = (at - 1 + list.length) % list.length;
      if (down || right) at = (at + 1) % list.length;
      if (b && mode === "pause") {
        mode = "play";
        return null;
      }
      if (a) return list[at]!.act();
      return null;
    },
    draw(d, info) {
      if (mode === "play") {
        if (has("ui.pause") && info.time < 3 && info.outcome === "playing")
          d.text("ui.pause", 1260, 700, {
            args: [{ button: "start" }],
            size: 18,
            anchor: "r",
            alpha: 0.7,
            role: "small",
          });
        return;
      }
      d.dim(mode === "title" ? 0.35 : 0.55);
      const title = (key: string, args?: readonly (number | { key: string })[]) => {
        if (has(key)) d.text(key, 640, 150, { size: 64, role: "title", ...(args ? { args } : {}) });
      };
      const list = (keys: Item[], y0: number) => {
        const w = 440;
        const h = 58;
        d.panel(640 - w / 2 - 20, y0 - 20, w + 40, keys.length * h + 30, PANEL, {
          alpha: 0.82,
          radius: 18,
        });
        keys.forEach((it, i) => {
          const y = y0 + i * h + h / 2 - 6;
          if (i === at)
            d.panel(640 - w / 2, y - h / 2 + 4, w, h - 8, HILITE, { alpha: 0.18, radius: 12 });
          d.text(it.key, 640, y, { size: 32, role: "menu", alpha: i === at ? 1 : 0.8 });
        });
      };
      const hints = (back: boolean) => {
        if (has("ui.choose"))
          d.text("ui.choose", 40, 690, {
            args: [{ button: "a" }],
            size: 20,
            anchor: "l",
            role: "small",
          });
        if (back && has("ui.back"))
          d.text("ui.back", 1240, 690, {
            args: [{ button: "back" }],
            size: 20,
            anchor: "r",
            role: "small",
          });
      };
      if (mode === "title") {
        if (has("game.title"))
          d.text("game.title", 640, 190, { size: 84, role: "title", wrap: 1100 });
        list(items(info), 330);
        hints(false);
        return;
      }
      if (mode === "pause") {
        title("ui.paused");
        list(items(info), 260);
        hints(true);
        return;
      }
      if (mode === "how") {
        title("ui.how");
        const rows = controls.length + (has("game.how") ? 2 : 0);
        d.panel(240, 230, 800, Math.max(140, rows * 50 + 60), PANEL, { alpha: 0.85, radius: 18 });
        controls.forEach(([b, key], i) => {
          if (has("ui.control"))
            d.text("ui.control", 300, 270 + i * 48, {
              args: [{ button: b }, { key }],
              size: 28,
              anchor: "l",
              role: "body",
            });
        });
        if (has("game.how"))
          d.text("game.how", 640, 290 + controls.length * 48 + 20, {
            size: 24,
            wrap: 720,
            role: "body",
          });
        hints(true);
        return;
      }
      if (mode === "select") {
        title("ui.levels");
        const cols = Math.min(4, levels.length);
        const cw = 250;
        const ch = 120;
        const x0 = 640 - (cols * cw + (cols - 1) * 20) / 2;
        levels.forEach((id, i) => {
          const cx = x0 + (i % cols) * (cw + 20);
          const cy = 240 + Math.floor(i / cols) * (ch + 20);
          const open = unlocked(i);
          d.panel(cx, cy, cw, ch, i === at ? "#2a3350" : PANEL, {
            alpha: 0.9,
            radius: 16,
            ...(i === at ? { border: HILITE, borderWidth: 3 } : {}),
          });
          const nameKey = `level.${id}`;
          if (has(nameKey))
            d.text(nameKey, cx + cw / 2, cy + 40, {
              size: 24,
              role: "menu",
              wrap: cw - 20,
              ...(open ? {} : { color: LOCKED }),
            });
          else if (has("ui.level"))
            d.text("ui.level", cx + cw / 2, cy + 40, {
              args: [i + 1],
              size: 26,
              role: "menu",
              ...(open ? {} : { color: LOCKED }),
            });
          const st = save().stars[id] ?? 0;
          const starKey = open ? `ui.stars-${Math.max(0, Math.min(3, st))}` : "ui.locked";
          if (has(starKey))
            d.text(starKey, cx + cw / 2, cy + 85, {
              size: 24,
              role: "hud",
              ...(open ? { color: "#ffd75e" } : { color: LOCKED }),
            });
        });
        hints(true);
        return;
      }
      if (mode === "result" || mode === "end") {
        const won = info.outcome === "won";
        title(mode === "end" ? "ui.the-end" : won ? "ui.won" : "ui.lost");
        let y = 230;
        if (mode === "end" && has("game.ending")) {
          d.text("game.ending", 640, y, { size: 26, wrap: 900, role: "body" });
          y += 70;
        }
        const id = levels[info.index]!;
        if (has("ui.score") && info.score !== 0) {
          d.text("ui.score", 640, y, { args: [info.score], size: 34, role: "hud" });
          y += 44;
        }
        if (has("ui.best") && (save().best[id] ?? 0) > 0) {
          d.text("ui.best", 640, y, {
            args: [save().best[id] ?? 0],
            size: 24,
            role: "hud",
            alpha: 0.85,
          });
          y += 36;
        }
        if (won) {
          const key = `ui.stars-${Math.max(0, Math.min(3, save().stars[id] ?? 0))}`;
          if (has(key)) d.text(key, 640, y, { size: 34, color: "#ffd75e", role: "hud" });
          y += 46;
        }
        list(items(info), Math.max(y + 10, 360));
        hints(false);
      }
    },
  };
}
