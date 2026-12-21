/**
 * The Making screen (session 17b, the Making mockup): the plan's pitch, the stages with ticks and
 * the one in hand, what the art studio has drawn so far, a bar and the time left. It reads only
 * what the build exposes (`BuildView`); a kid sees exactly the same, which has no money in it.
 */
import type { BuildView } from "../src/protocol.ts";
import { coverHue, makingProgress } from "../src/ui-logic.ts";
import { h } from "./dom.ts";
import { type Hint, hintRow } from "./hints.ts";

export interface MakingDeps {
  readonly builds: () => readonly BuildView[];
  readonly buildId: () => string | undefined;
  readonly badgeBuild: (b: readonly BuildView[]) => BuildView | undefined;
  readonly isKid: () => boolean;
  readonly go: (to: "home") => Promise<void>;
  readonly playPartial: (b: BuildView) => Promise<void>;
  readonly playMade: (gameId: string) => Promise<void>;
  /** Stop the build (after asking) and tell whether it stopped. */
  readonly stop: (b: BuildView) => Promise<boolean>;
  readonly clear: (b: BuildView) => Promise<void>;
  readonly again: () => void;
  readonly svg: (markup: string, cls: string) => HTMLElement;
}

/** A small picture for a thing the art studio drew: a colour from its name and a simple shape. */
export function artSvg(name: string): string {
  const hue = coverHue(name);
  const shape = [
    `<circle cx="50" cy="52" r="22" fill="hsl(${(hue + 40) % 360} 75% 62%)"/>`,
    `<rect x="26" y="30" width="48" height="44" rx="10" fill="hsl(${(hue + 40) % 360} 75% 62%)"/>`,
    `<path d="M50 24 L78 74 H22Z" fill="hsl(${(hue + 40) % 360} 75% 62%)"/>`,
  ][hue % 3];
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="hsl(${hue} 45% 30%)"/>${shape}<circle cx="82" cy="18" r="6" fill="#ffffff55"/></svg>`;
}

export function createMaking(d: MakingDeps) {
  const tile = (name: string, newest: boolean, pic?: string) =>
    h(
      "div",
      { class: `arttile ${newest ? "newest" : ""}` },
      pic
        ? h("span", { class: "artpic" }, h("img", { src: pic, alt: "" }))
        : d.svg(artSvg(name), "artpic"),
      h("span", {}, name),
    );

  function screen(): HTMLElement {
    const list = d.builds();
    const b = list.find((x) => x.id === d.buildId()) ?? d.badgeBuild(list);
    if (!b) {
      return h(
        "div",
        { class: "mkscreen" },
        h("p", { class: "muted" }, "Nothing is being made right now."),
        h("button", { class: "primary", onclick: d.again }, "Make a game"),
      );
    }
    const kid = d.isKid();
    const going = b.state === "queued" || b.state === "running";
    const p = makingProgress(b, Date.now());
    const art = b.art ?? [];
    const early = !b.phase || b.phase === "foundation";
    const stages = h(
      "ul",
      { class: "mkstages" },
      ...p.stages.map((s) =>
        h(
          "li",
          { class: s.state },
          h("span", { class: "tick" }, s.state === "done" ? "✓" : ""),
          h("span", { class: "lbl" }, s.label),
          s.state === "now" && p.count ? h("small", {}, p.count) : false,
        ),
      ),
    );
    const note =
      b.error ??
      (b.state === "held"
        ? kid
          ? "A grown-up needs to say yes before this game starts."
          : "This game is waiting for a grown-up's yes."
        : b.state === "needs-approval"
          ? kid
            ? "A grown-up needs to look at this game first."
            : "This game needs your look first."
          : "");
    const gallery = h(
      "div",
      { class: "artgrid" },
      ...art
        .slice(-8)
        .map((n, i, all) => tile(n, i === all.length - 1 && !b.drawing, b.artPics?.[n])),
      b.drawing
        ? h(
            "div",
            { class: "arttile drawing" },
            h("span", { class: "artpic pulse" }),
            h("span", {}, `Drawing: ${b.drawing}`),
          )
        : false,
    );
    const left = h(
      "div",
      { class: "mkleft" },
      b.pitch ? h("div", { class: "pitchcard" }, b.pitch) : false,
      stages,
      note ? h("p", { class: "muted" }, note) : false,
    );
    const right = h(
      "div",
      { class: "mkright" },
      h("small", { class: "kicker" }, "FRESH FROM THE ART STUDIO"),
      art.length || b.drawing
        ? gallery
        : h("p", { class: "muted" }, going ? "The pictures show up here as they are drawn." : ""),
    );
    const hints: (Hint | false)[] = [];
    if (going && early)
      hints.push({ key: "B", text: "Change my idea", on: () => void changeIdea(b) });
    else
      hints.push({
        key: "B",
        text: going ? "Leave this screen" : "Back to the shelf",
        on: () => void d.go("home"),
      });
    if (going) hints.push({ key: "X", text: "Stop making it", on: () => void stopIt(b) });
    if (b.state === "ready" || b.state === "failed")
      hints.push({ key: "X", text: "Clear this", on: () => void d.clear(b) });
    if (b.preview?.playable)
      hints.push({
        key: "A",
        text: b.preview.levels === 1 ? "Play the first level now" : "Play what's ready",
        go: true,
        dataKey: "next",
        on: () => void d.playPartial(b),
      });
    else if (b.state === "ready" && b.gameId)
      hints.push({
        key: "A",
        text: "Play it!",
        go: true,
        dataKey: "next",
        on: () => void d.playMade(b.gameId!),
      });
    else if (b.state === "failed")
      hints.push({ key: "A", text: "Try again", go: true, dataKey: "next", on: d.again });
    else if (going)
      hints.push({
        key: "A",
        text: "Play something while you wait",
        go: true,
        dataKey: "next",
        on: () => void d.go("home"),
      });
    return h(
      "div",
      { class: "mkscreen making" },
      h(
        "div",
        { class: "mkhead" },
        h(
          "div",
          {},
          h("small", { class: "kicker" }, going ? "FORGE IS MAKING YOUR GAME" : "YOUR GAME"),
          h("h2", { class: "bigtitle" }, b.title),
        ),
        b.meta ? h("span", { class: "metaline" }, b.meta) : false,
      ),
      h("div", { class: "mkcols" }, left, right),
      h(
        "div",
        { class: "mkbar" },
        h("div", { class: "bar" }, h("span", { style: `width:${Math.round(p.fraction * 100)}%` })),
        h("span", { class: "left" }, p.left || (going ? b.stage : "")),
      ),
      hintRow("", ...hints),
    );
  }

  async function changeIdea(b: BuildView): Promise<void> {
    if (await d.stop(b)) d.again();
  }
  async function stopIt(b: BuildView): Promise<void> {
    if (await d.stop(b)) void d.go("home");
  }

  /** B on this screen: change the idea while it is early, else leave. True when it acted here. */
  function back(): boolean {
    const b = d.builds().find((x) => x.id === d.buildId());
    if (b && b.state === "running" && (!b.phase || b.phase === "foundation")) {
      void changeIdea(b);
      return true;
    }
    return false;
  }

  return { screen, back };
}
