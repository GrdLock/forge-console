/**
 * The launcher: home, make, my games, play, PIN, settings, approvals, AI accounts and activity.
 * It never holds data of its own. Everything comes from shell main through the typed client,
 * and the mode shown is whatever the shell says it is.
 */
import {
  APPROVAL_KINDS,
  type AccountsView,
  type ApprovalKind,
  type BuildView,
  type DrawingView,
  type GameSummary,
  type HeroWay,
  type KeyProvider,
  type RomSummary,
  type RequestType,
  type DataOf,
  type RequestOf,
  type Response,
  type Settings,
  type ShellState,
  createClient,
} from "../src/protocol.ts";
import type { DeviceStatus, HostBridge } from "../src/bridge.ts";
import { h, toast } from "./dom.ts";
import { drawScreen, thumb } from "./draw.ts";
import { startNavigation } from "./nav.ts";
import { createVoice, isYes } from "./voice.ts";

/** Present when a host app (the simulator, later the device) runs the launcher. */
const bridge = (window as unknown as { forge?: HostBridge }).forge;

const rpc = createClient(async (req) => {
  if (bridge) return (await bridge.ipc(req)) as Response;
  const r = await fetch("/ipc", { method: "POST", body: JSON.stringify(req) });
  return (await r.json()) as Response;
});

/** Call and show any error as a toast. Resolves to the data, or undefined on error. */
async function ask<T extends RequestType>(
  type: T,
  fields?: Omit<RequestOf<T>, "type">,
): Promise<DataOf<T> | undefined> {
  const r = await rpc(type, fields);
  if (r.ok) return r.data;
  toast(r.message);
  if (r.code === "time-limit") void go("home");
  return undefined;
}

type Screen =
  | "home"
  | "make"
  | "games"
  | "retro"
  | "refine"
  | "play"
  | "pin"
  | "settings"
  | "approvals"
  | "accounts"
  | "activity"
  | "drawings"
  | "draw"
  | "kiddrawings";

let state: ShellState;
let screen: Screen = "home";
let context: {
  game?: GameSummary | undefined;
  /** The retro game being played, when it is not a recipe game. */
  retro?: { id: string; title: string } | undefined;
  /** A build whose levels so far are being played (session 14b). */
  partial?: { id: string; title: string } | undefined;
  playId?: string | undefined;
  /** Why the game window closed, once it has. */
  ended?: string | undefined;
  making?: Making | undefined;
  /** The drawing being changed. */
  drawing?: DrawingView | undefined;
  /** The game that gets a drawing as its hero; none means the next one that is made. */
  heroFor?: GameSummary | undefined;
  /** The player's drawing that the next game's hero will be. */
  hero?: { drawing: DrawingView; how: HeroWay } | undefined;
} = {};
let poller: number | undefined;

const app = document.getElementById("app")!;
const toastEl = h("div", { id: "toast" });
document.getElementById("screen")!.append(toastEl);

async function refreshState(): Promise<void> {
  const s = await rpc("state");
  if (s.ok) state = s.data;
}

export async function go(next: Screen): Promise<void> {
  clearInterval(poller);
  poller = undefined;
  screen = next;
  await refreshState();
  await render();
}

const TITLES: Record<Screen, string> = {
  home: "Forge",
  make: "Make a game",
  games: "My games",
  retro: "Retro games",
  refine: "Change your game",
  play: "Playing",
  pin: "Grown-up PIN",
  settings: "Settings",
  approvals: "Approved lists",
  accounts: "AI accounts",
  activity: "Activity",
  drawings: "My drawings",
  draw: "Draw your hero",
  kiddrawings: "Kids' drawings",
};

function back(): void {
  if (screen === "play") return void stopPlay();
  const up: Partial<Record<Screen, Screen>> = {
    refine: "games",
    approvals: "settings",
    kiddrawings: "settings",
    draw: "drawings",
    drawings: context.heroFor ? "games" : "make",
  };
  if (screen !== "home") void go(up[screen] ?? "home");
}

async function render(): Promise<void> {
  if (state.switching) {
    // The device is restarting the app as the other mode's user; there is nothing to press.
    clearInterval(poller);
    poller = undefined;
    app.replaceChildren(
      h(
        "main",
        { class: "switching" },
        h(
          "h1",
          {},
          state.switching === "kid" ? "Switching to kid mode…" : "Switching to adult mode…",
        ),
        h("p", { class: "muted" }, "One moment."),
      ),
    );
    app.style.cssText = "display:flex;flex-direction:column;height:100%";
    return;
  }
  const body = await build();
  const kid = state.mode === "kid";
  const time = state.time;
  app.replaceChildren(
    h(
      "header",
      {},
      screen !== "home" && h("button", { onclick: back }, "← Back"),
      h("h1", {}, TITLES[screen]),
      bridge && h("span", { class: "badge", id: "devstatus" }, statusText()),
      kid && h("span", { class: "badge" }, `${time.remainingMinutes} min left today`),
      h("span", { class: `badge ${state.mode}` }, kid ? "Kid mode" : "Adult mode"),
    ),
    ...(deviceStatus?.notices ?? []).map((n) => h("div", { class: "notice" }, n.text)),
    h("main", {}, body),
  );
  app.style.cssText = "display:flex;flex-direction:column;height:100%";
  (app.querySelector("main button, main input, main select") as HTMLElement | null)?.focus();
}

function build(): Promise<HTMLElement> | HTMLElement {
  switch (screen) {
    case "home":
      return home();
    case "make":
      return make();
    case "games":
      return games();
    case "retro":
      return retroGames();
    case "refine":
      return refine();
    case "play":
      return play();
    case "pin":
      return pin();
    case "settings":
      return settings();
    case "approvals":
      return approvals();
    case "accounts":
      return accounts();
    case "activity":
      return activity();
    case "drawings":
      return drawingBook();
    case "draw":
      return draw();
    case "kiddrawings":
      return kidDrawings();
  }
}

const tile = (label: string, hint: string, to: Screen) =>
  h("button", { class: "tile", onclick: () => void go(to) }, label, h("small", {}, hint));

/** The home screen's short line for each build that is going or just finished. */
function homeBuildRows(builds: BuildView[]): HTMLElement[] {
  return builds
    .filter((b) => b.state !== "cancelled")
    .slice(0, 2)
    .map((b) =>
      h(
        "button",
        { class: "card", onclick: () => void go("make") },
        h("div", { class: "grow" }, `${b.title}: ${b.error ?? b.stage}`),
      ),
    );
}

async function home(): Promise<HTMLElement> {
  const kid = state.mode === "kid";
  const listed = await rpc("make.builds");
  const builds = listed.ok ? listed.data.builds : [];
  const buildBox = h("div", {}, ...homeBuildRows(builds));
  if (builds.some((b) => b.state === "queued" || b.state === "running")) watchBuilds(buildBox);
  const tiles = [
    tile("Make a game", "Say or type what you want", "make"),
    tile("My games", "Play and change your games", "games"),
    tile("Retro games", "Classic games from game files", "retro"),
  ];
  if (kid) {
    tiles.push(tile("Grown-up", "PIN needed", "pin"));
  } else {
    tiles.push(
      tile("Settings", "PIN, time limit, sharing", "settings"),
      tile("AI accounts", "Keys and providers", "accounts"),
      tile("Activity", "What kids asked for", "activity"),
      h(
        "button",
        {
          class: "tile",
          onclick: async () => {
            if (await ask("mode.enterKid")) void go("home");
          },
        },
        "Switch to kid mode",
        h("small", {}, "Leaving it needs the PIN"),
      ),
    );
  }
  return h(
    "div",
    {},
    !kid &&
      !state.pinSet &&
      h(
        "div",
        { class: "card" },
        h("div", { class: "grow" }, "Set a PIN in Settings first, so only you can leave kid mode."),
      ),
    buildBox,
    h("div", { class: "grid" }, ...tiles),
  );
}

type Making = {
  request: string;
  questions?: { question: string; options: string[] }[];
  answers: { question: string; answer: string }[];
  plan?: { designId: string; title: string; summary: string; style: string };
};

/** Plays the levels made so far, while the build carries on. */
async function playPartial(b: Pick<BuildView, "id" | "title">): Promise<void> {
  const out = await ask("make.playPartial", { id: b.id });
  if (!out) return;
  context = {
    ...context,
    playId: out.playId,
    game: undefined,
    partial: { id: b.id, title: b.title },
    retro: undefined,
    ended: undefined,
  };
  if (bridge && !(await bridge.game.open(out.playId))) toast("The game window would not open.");
  await go("play");
}

/** Says so when a build has more to play than last time. */
const seenLevels = new Map<string, number>();
function announceLevels(builds: readonly BuildView[]): void {
  for (const b of builds) {
    const now = b.preview?.playable ? b.preview.levels : 0;
    const before = seenLevels.get(b.id) ?? 0;
    if (now > before) {
      seenLevels.set(b.id, now);
      if (before > 0 || now === 1) toast(`${b.title}: level ${now} is ready.`, true);
    }
  }
}

/** One line per build: what it is doing, and what you can do about it. */
function buildRows(builds: BuildView[]): HTMLElement[] {
  const kid = state.mode === "kid";
  return builds.map((b) =>
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "grow" },
        h("strong", {}, b.title),
        h("div", { class: "muted" }, b.error ?? b.stage),
      ),
      b.preview?.playable &&
        h("button", { class: "primary", onclick: () => void playPartial(b) }, "Play now"),
      b.state === "ready" &&
        b.gameId &&
        h("button", { class: "primary", onclick: () => void playMade(b.gameId!) }, "Play"),
      b.state === "needs-approval" &&
        !kid &&
        h(
          "button",
          {
            class: "primary",
            onclick: async () => (await ask("make.approve", { id: b.id })) && void render(),
          },
          "Let it in",
        ),
      (b.state === "queued" || b.state === "running") &&
        h(
          "button",
          { onclick: async () => (await ask("make.cancel", { id: b.id })) && void render() },
          "Stop",
        ),
      (b.state === "ready" || b.state === "failed" || b.state === "cancelled") &&
        h(
          "button",
          { onclick: async () => (await ask("make.cancel", { id: b.id })) && void render() },
          "Clear",
        ),
    ),
  );
}

async function playMade(gameId: string): Promise<void> {
  const list = await ask("games.list");
  const g = list?.games.find((x) => x.id === gameId);
  if (!g) return toast("That game isn't in your games.");
  if (bridge) await startPlay(g);
  else {
    context.game = g;
    await go("games");
  }
}

/** Keeps the build lines fresh while something is building. */
function watchBuilds(box: HTMLElement): void {
  clearInterval(poller);
  poller = window.setInterval(async () => {
    if (screen !== "make" && screen !== "home") return;
    const out = await rpc("make.builds");
    if (!out.ok) return;
    announceLevels(out.data.builds);
    box.replaceChildren(
      ...(screen === "home" ? homeBuildRows(out.data.builds) : buildRows(out.data.builds)),
    );
    if (!out.data.builds.some((b) => b.state === "queued" || b.state === "running")) {
      clearInterval(poller);
      poller = undefined;
    }
  }, 2000);
}

async function make(): Promise<HTMLElement> {
  const root = h("div");
  const builds = (await ask("make.builds"))?.builds ?? [];
  const box = h("div", {}, ...buildRows(builds));
  if (builds.some((b) => b.state === "queued" || b.state === "running")) watchBuilds(box);
  const status = h("p", { class: "muted" });
  const m = context.making;
  const next = m?.questions?.[m.answers.length];

  if (m?.plan) {
    const plan = m.plan;
    root.append(
      h("h2", {}, plan.title),
      h("p", {}, plan.summary),
      h("p", { class: "muted" }, `Style: ${plan.style}`),
      heroLine(),
      h(
        "div",
        { class: "row" },
        h("button", { class: "primary", onclick: () => void startBuild() }, "Build it"),
        h(
          "button",
          { onclick: () => ((context.making = undefined), void render()) },
          "Try something else",
        ),
      ),
    );
  } else if (m && next) {
    root.append(
      h("p", { class: "muted" }, m.request),
      h("h2", {}, next.question),
      h(
        "div",
        { class: "row" },
        ...next.options.map((o) => h("button", { onclick: () => void answer(o) }, o)),
      ),
      status,
    );
  } else {
    const input = h("input", {
      placeholder: "A cat who jumps on clouds and collects fish",
      maxlength: "500",
    });
    const askPlan = async () => {
      const request = input.value.trim();
      if (!request) return;
      status.textContent = "Thinking about your game…";
      await planRequest(request, true);
      status.textContent = "";
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && void askPlan());
    root.append(
      h("p", { class: "muted" }, "Describe the game you want."),
      input,
      h(
        "div",
        { class: "row" },
        h("button", { class: "primary", onclick: () => void askPlan() }, "Plan it"),
        h(
          "button",
          { onclick: () => ((context.heroFor = undefined), void go("drawings")) },
          context.hero ? "Pick another hero" : "Draw your hero",
        ),
      ),
      heroLine(),
      status,
    );
  }
  if (builds.length) root.append(h("h2", {}, "Building"), box);
  return root;
}

/** Start making a game: its questions (unless by voice), then the plan. */
async function planRequest(request: string, withQuestions: boolean): Promise<void> {
  context.making = { request, answers: [] };
  if (withQuestions) {
    const q = await ask("make.questions", { request });
    if (!q) return void (context.making = undefined);
    context.making.questions = q.questions;
    if (q.questions.length) return void (await go("make"));
  }
  await designIt();
}

async function answer(option: string): Promise<void> {
  const m = context.making;
  const q = m?.questions?.[m.answers.length];
  if (!m || !q) return;
  m.answers.push({ question: q.question, answer: option });
  if (m.answers.length < (m.questions?.length ?? 0)) return void (await render());
  toast("Thinking up a plan…", true);
  await designIt();
}

async function designIt(): Promise<void> {
  const m = context.making;
  if (!m) return;
  const plan = await ask("make.design", {
    request: m.request,
    answers: m.answers,
    ...(context.hero ? { drawingId: context.hero.drawing.id } : {}),
  });
  if (!plan) return void (context.making = undefined);
  m.plan = plan;
  await go("make");
}

/** Build the agreed plan in the background; the build line shows how it is getting on. */
async function startBuild(): Promise<void> {
  const plan = context.making?.plan;
  if (!plan) return;
  const { hero } = context;
  const out = await ask("make.start", {
    designId: plan.designId,
    ...(hero ? { drawingId: hero.drawing.id, how: hero.how } : {}),
  });
  if (!out) return;
  context.hero = undefined;
  context.making = undefined;
  toast(`Building ${out.build.title}. It takes a while: play something meanwhile.`, true);
  await go("make");
}

async function refineGame(game: GameSummary, request: string, thenPlay: boolean): Promise<void> {
  const out = await ask("game.refine", { id: game.id, request });
  if (!out) return;
  toast("Done! You can undo it any time.", true);
  context.game = out.game;
  if (thenPlay && bridge) await startPlay(out.game);
  else await go("games");
}

/** The drawing the next game's hero will be, when one is picked. */
function heroLine(): HTMLElement {
  const hero = context.hero;
  if (!hero) return h("div");
  return h(
    "div",
    { class: "card" },
    thumb(hero.drawing.drawing, 84),
    h(
      "div",
      { class: "grow" },
      h("div", {}, "Your hero"),
      h(
        "small",
        { class: "muted" },
        hero.how === "drawn" ? "Just how you drew it" : "Drawn again to match the game",
      ),
    ),
    h("button", { onclick: () => ((context.hero = undefined), void render()) }, "Leave it out"),
  );
}

/** The player's drawings: pick one as a hero, change it, or draw a new one. */
async function drawingBook(): Promise<HTMLElement> {
  const list = (await ask("drawings.list"))?.drawings ?? [];
  const game = context.heroFor;
  const use = async (d: DrawingView, how: HeroWay): Promise<void> => {
    if (game) {
      toast(
        how === "drawn" ? "Putting your hero in…" : "Painting your hero. It takes a minute or two…",
        true,
      );
      const out = await ask("game.hero", { id: game.id, drawingId: d.id, how });
      if (!out) return void render();
      toast("There it is! Undo takes it back.", true);
      context.heroFor = undefined;
      return void go("games");
    }
    if (state.drawingsToAi && d.state === "new") {
      toast("Looking at your drawing…", true);
      const seen = await ask("drawings.check", { id: d.id });
      if (!seen) return;
      if (seen.drawing.state === "stopped") {
        toast(seen.drawing.message ?? "Let's change it a bit and try again.");
        return void render();
      }
    }
    context.hero = { drawing: d, how };
    await go("make");
  };
  const card = (d: DrawingView) => {
    const ready = d.allowed || (state.drawingsToAi && d.state !== "stopped");
    const note = ready ? "" : (d.message ?? "Ask a grown-up to say yes to this one, in Settings.");
    return h(
      "div",
      { class: "card" },
      thumb(d.drawing, 170),
      note && h("small", { class: "muted" }, note),
      h(
        "button",
        { class: "primary", disabled: !ready, onclick: () => void use(d, "drawn") },
        "Just how I drew it",
      ),
      state.drawingsToAi &&
        h(
          "button",
          { disabled: d.state === "stopped", onclick: () => void use(d, "match") },
          "Match the game",
        ),
      h(
        "div",
        { class: "row" },
        h("button", { onclick: () => ((context.drawing = d), void go("draw")) }, "Change"),
        h(
          "button",
          {
            onclick: async () => {
              if (
                confirm("Throw this drawing away?") &&
                (await ask("drawings.delete", { id: d.id }))
              )
                void render();
            },
          },
          "Delete",
        ),
      ),
    );
  };
  return h(
    "div",
    {},
    h(
      "div",
      { class: "row" },
      h(
        "button",
        { class: "primary", onclick: () => ((context.drawing = undefined), void go("draw")) },
        "Draw a new one",
      ),
      game && h("span", { class: "muted" }, `Pick the new hero of ${game.title}`),
    ),
    h("div", { class: "book" }, ...list.map(card)),
  );
}

function draw(): HTMLElement {
  const was = context.drawing;
  return drawScreen({
    ...(was ? { from: was.drawing } : {}),
    onSave: async (drawing) => {
      const out = await ask("drawings.save", { drawing, ...(was ? { id: was.id } : {}) });
      if (!out) return;
      // a hero picked before it was changed is picked again
      if (context.hero?.drawing.id === out.drawing.id) context.hero = undefined;
      context.drawing = undefined;
      await go("drawings");
    },
  });
}

/** For an adult: the kids' drawings, let in one by one. */
async function kidDrawings(): Promise<HTMLElement> {
  const list = (await ask("drawings.kids"))?.drawings ?? [];
  if (!list.length) return h("p", { class: "muted" }, "No drawings in kid mode yet.");
  return h(
    "div",
    {},
    h(
      "p",
      { class: "muted" },
      "A drawing you let in can be a hero in a kid's game, just as it was drawn.",
    ),
    h(
      "div",
      { class: "book" },
      ...list.map((d) =>
        h(
          "div",
          { class: "card" },
          thumb(d.drawing, 170),
          h(
            "button",
            {
              class: d.allowed ? "" : "primary",
              onclick: async () => {
                if (await ask("drawings.allow", { id: d.id, allowed: !d.allowed })) void render();
              },
            },
            d.allowed ? "Take it out again" : "Let it in",
          ),
        ),
      ),
    ),
  );
}

async function games(): Promise<HTMLElement> {
  const list = await ask("games.list");
  const root = h("div");
  if (!list || list.games.length === 0) {
    root.append(h("p", { class: "muted" }, "No games yet. Make one!"));
    root.append(h("button", { class: "primary", onclick: () => void go("make") }, "Make a game"));
    return root;
  }
  const adult = state.mode === "adult";
  for (const g of list.games) {
    root.append(
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "grow" },
          h("div", {}, g.title),
          h(
            "small",
            { class: "muted" },
            `${g.madeIn === "kid" ? "Made in kid mode" : "Made by a grown-up"} · version ${g.versions}${g.approved ? " · approved for kids" : ""}`,
          ),
        ),
        h("button", { class: "primary", onclick: () => void startPlay(g) }, "Play"),
        g.canRefine &&
          h("button", { onclick: () => ((context.game = g), void go("refine")) }, "Change"),
        g.canDrawHero &&
          h(
            "button",
            { onclick: () => ((context.heroFor = g), void go("drawings")) },
            "Draw a hero",
          ),
        g.canUndo &&
          h(
            "button",
            {
              onclick: async () => {
                if (await ask("game.undo", { id: g.id })) void go("games");
              },
            },
            "Undo",
          ),
        adult &&
          g.madeIn === "adult" &&
          h(
            "button",
            {
              onclick: async () => {
                if (await ask("approvals.set", { kind: "games", id: g.id, approved: !g.approved }))
                  void go("games");
              },
            },
            g.approved ? "Hide from kids" : "Approve for kids",
          ),
        adult &&
          h(
            "button",
            {
              class: "danger",
              onclick: async () => {
                if (
                  confirm(`Delete "${g.title}" for good?`) &&
                  (await ask("game.delete", { id: g.id }))
                )
                  void go("games");
              },
            },
            "Delete",
          ),
      ),
    );
  }
  return root;
}

function refine(): HTMLElement {
  const game = context.game;
  if (!game) return h("p", {}, "No game chosen.");
  const input = h("input", { placeholder: "Make the jump higher", maxlength: "500" });
  const status = h("p", { class: "muted" });
  const send = async () => {
    const request = input.value.trim();
    if (!request) return;
    status.textContent = "Changing your game…";
    await refineGame(game, request, false);
    status.textContent = "";
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && void send());
  return h(
    "div",
    {},
    h("h2", {}, game.title),
    input,
    h(
      "div",
      { class: "row" },
      h("button", { class: "primary", onclick: () => void send() }, "Change it"),
    ),
    status,
  );
}

async function startPlay(g: GameSummary): Promise<void> {
  const out = await ask("game.play", { id: g.id });
  if (!out) return;
  context = {
    ...context,
    playId: out.playId,
    game: g,
    retro: undefined,
    partial: undefined,
    ended: undefined,
  };
  if (bridge && !(await bridge.game.open(out.playId))) {
    toast("The game window would not open.");
  }
  await go("play");
}

/** Retro games: a list of the game files this mode may see (kids only see approved ones). */
async function retroGames(): Promise<HTMLElement> {
  const list = await ask("retro.list");
  const root = h("div");
  if (!list) return root;
  const adult = state.mode === "adult";
  if (!list.available || list.roms.length === 0) {
    root.append(
      h(
        "p",
        { class: "muted" },
        adult
          ? "No retro games found. Put game files in the roms folder, in a folder for each console (for example snes or gba)."
          : "No retro games yet. Ask a grown-up to approve some.",
      ),
    );
    return root;
  }
  for (const r of list.roms) {
    const notes = [
      r.systemName,
      adult && r.approved ? "approved for kids" : "",
      r.playable ? "" : "can't play yet",
    ].filter(Boolean);
    root.append(
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "grow" },
          h("div", {}, r.title),
          h("small", { class: "muted" }, notes.join(" · ")),
        ),
        h(
          "button",
          { class: "primary", disabled: !r.playable, onclick: () => void startRetro(r) },
          "Play",
        ),
        adult &&
          h(
            "button",
            {
              onclick: async () => {
                if (await ask("approvals.set", { kind: "roms", id: r.id, approved: !r.approved }))
                  void go("retro");
              },
            },
            r.approved ? "Hide from kids" : "Approve for kids",
          ),
      ),
    );
  }
  return root;
}

async function startRetro(r: Pick<RomSummary, "id" | "title">): Promise<void> {
  const out = await ask("retro.play", { id: r.id });
  if (!out) return;
  context = {
    ...context,
    playId: out.playId,
    game: undefined,
    partial: undefined,
    retro: { id: r.id, title: out.title },
    ended: undefined,
  };
  if (bridge && !(await bridge.retro.open(out.playId))) {
    // Nothing is running, so nothing may keep counting against the kid's time.
    await rpc("play.stop", { playId: out.playId });
    context.playId = undefined;
    toast("That game would not start.");
    return void go("retro");
  }
  await go("play");
}

async function stopPlay(): Promise<void> {
  if (context.playId) await rpc("play.stop", { playId: context.playId });
  context.playId = undefined;
  await bridge?.game.close();
  await go(context.retro ? "retro" : context.partial ? "make" : "games");
}

function play(): HTMLElement {
  const game = context.game;
  const retro = context.retro;
  const partial = context.partial;
  const title = retro?.title ?? partial?.title ?? game?.title;
  const playId = context.playId;
  clearInterval(poller);
  poller = undefined;
  if (!title || (!playId && !context.ended)) return h("p", {}, "Nothing is running.");
  // Check in regularly: this keeps kid play time counted and stops play at the limit. Once the
  // game window has closed nothing is running, so nothing is counted.
  if (playId)
    poller = window.setInterval(async () => {
      const r = await rpc("play.check", { playId });
      if (r.ok && !r.data.allowed) {
        context.playId = undefined;
        void bridge?.game.close();
        toast("Time's up for today!");
        void go("home");
      } else if (!r.ok) {
        // The shell no longer knows this play (mode changed, restart): make sure nothing runs on.
        context.playId = undefined;
        void bridge?.game.close();
        void go("home");
      } else {
        const badge = document.querySelector("header .badge:not(#devstatus)");
        if (state.mode === "kid" && badge)
          badge.textContent = `${r.data.time.remainingMinutes} min left today`;
      }
    }, 5000);
  return h(
    "div",
    {},
    h("h2", {}, title),
    !bridge &&
      h(
        "p",
        { class: "muted" },
        "Games run in the simulator app. Here a stand-in screen keeps the time limit honest.",
      ),
    bridge &&
      !context.ended &&
      h(
        "p",
        { class: "muted" },
        retro
          ? "Playing in its own window. Press Esc, or Select and Start together, to leave the game."
          : "Playing. Press Select or Esc to leave the game.",
      ),
    bridge &&
      context.ended &&
      h(
        "p",
        {},
        context.ended === "quit"
          ? retro
            ? "Welcome back! Play again, or pick another game."
            : partial
              ? "More levels may be ready now. Play again to see."
              : "Nice game! Hold the talk button and say what to change, or play again."
          : retro
            ? "The game stopped. Try again, or pick another game."
            : partial
              ? "The game stopped. Try again, or wait until it is finished."
              : "This game stopped. Hold the talk button and say what to fix, or try again.",
      ),
    h(
      "div",
      { class: "row" },
      bridge &&
        context.ended &&
        h(
          "button",
          {
            class: "primary",
            onclick: () =>
              void (retro
                ? startRetro(retro)
                : partial
                  ? playPartial(partial)
                  : game && startPlay(game)),
          },
          "Play again",
        ),
      bridge &&
        context.ended &&
        game?.canRefine &&
        h("button", { onclick: () => void go("refine") }, "Change it"),
      h(
        "button",
        { class: bridge && context.ended ? "" : "primary", onclick: () => void stopPlay() },
        bridge && context.ended ? "Done" : "Stop playing",
      ),
    ),
  );
}

function pin(): HTMLElement {
  let entered = "";
  const dots = h("div", { class: "dots" });
  const msg = h(
    "p",
    { class: "muted" },
    state.pinLockedSeconds > 0
      ? `Locked. Try again in ${state.pinLockedSeconds} s.`
      : "Ask a grown-up to enter the PIN.",
  );
  const show = () => (dots.textContent = "•".repeat(entered.length));
  const submit = async () => {
    const out = await ask("mode.enterAdult", { pin: entered });
    entered = "";
    show();
    if (out) await go("home");
    else await refreshState();
  };
  const key = (label: string, fn: () => void) => h("button", { onclick: fn }, label);
  const pad = h("div", { class: "keypad" });
  for (const d of "123456789")
    pad.append(key(d, () => entered.length < 8 && ((entered += d), show())));
  pad.append(
    key("⌫", () => ((entered = entered.slice(0, -1)), show())),
    key("0", () => entered.length < 8 && ((entered += "0"), show())),
    h("button", { class: "primary", onclick: () => void submit() }, "OK"),
  );
  return h("div", {}, dots, msg, pad);
}

async function settings(): Promise<HTMLElement> {
  const s = await ask("settings.get");
  const root = h("div");
  if (!s) return root;
  let current: Settings = s;
  const minutes = h("strong", {}, String(current.kidDailyMinutes));
  const save = async (patch: Partial<Settings>) => {
    const out = await ask("settings.set", patch);
    if (out) {
      current = out;
      minutes.textContent = String(out.kidDailyMinutes);
      sharing.textContent = out.sharing === "off" ? "Off" : "Approved devices only";
      sending.textContent = out.kidDrawingsToAi ? "On" : "Off";
    }
  };
  const sending = h("strong", {}, current.kidDrawingsToAi ? "On" : "Off");
  const sharing = h("strong", {}, current.sharing === "off" ? "Off" : "Approved devices only");
  root.append(
    h("h3", {}, "Kid time limit"),
    h(
      "div",
      { class: "row" },
      h(
        "button",
        {
          onclick: () => void save({ kidDailyMinutes: Math.max(0, current.kidDailyMinutes - 15) }),
        },
        "−15",
      ),
      minutes,
      " minutes a day",
      h(
        "button",
        {
          onclick: () =>
            void save({ kidDailyMinutes: Math.min(1440, current.kidDailyMinutes + 15) }),
        },
        "+15",
      ),
    ),
    h("h3", {}, "Kid sharing"),
    h(
      "div",
      { class: "row" },
      sharing,
      h(
        "button",
        {
          onclick: () =>
            void save({ sharing: current.sharing === "off" ? "approved-devices" : "off" }),
        },
        "Change",
      ),
    ),
    h("h3", {}, "Kids' drawings"),
    h(
      "p",
      { class: "muted" },
      "When this is on, a kid's drawing of a hero is sent to your AI provider, as a picture with no name, to be checked and drawn again. When it is off it stays on this device, and you can let a drawing in yourself.",
    ),
    h(
      "div",
      { class: "row" },
      sending,
      h(
        "button",
        { onclick: () => void save({ kidDrawingsToAi: !current.kidDrawingsToAi }) },
        "Change",
      ),
      h("button", { onclick: () => void go("kiddrawings") }, "Look at kids' drawings"),
    ),
    h("h3", {}, state.pinSet ? "Change PIN" : "Set a PIN"),
  );
  const oldPin = h("input", {
    type: "password",
    inputmode: "numeric",
    placeholder: "Current PIN",
    maxlength: "8",
  });
  const newPin = h("input", {
    type: "password",
    inputmode: "numeric",
    placeholder: "New PIN (4 to 8 digits)",
    maxlength: "8",
  });
  root.append(
    ...(state.pinSet ? [h("div", { class: "row" }, oldPin)] : []),
    h("div", { class: "row" }, newPin),
    h(
      "button",
      {
        class: "primary",
        onclick: async () => {
          const out = await ask("pin.set", {
            pin: newPin.value,
            ...(state.pinSet ? { oldPin: oldPin.value } : {}),
          });
          if (out) {
            toast("PIN saved.", true);
            await go("settings");
          }
        },
      },
      "Save PIN",
    ),
    h("h3", {}, "Approved lists"),
    h("button", { onclick: () => void go("approvals") }, "Emulator games and Android apps"),
  );
  return root;
}

async function approvals(): Promise<HTMLElement> {
  const root = h("div");
  const kinds: Record<ApprovalKind, string> = {
    games: "Games",
    roms: "Emulator games",
    apps: "Android apps",
  };
  const romTitles = new Map(
    ((await ask("retro.list"))?.roms ?? []).map((r) => [r.id, `${r.title} (${r.systemName})`]),
  );
  for (const kind of APPROVAL_KINDS) {
    const got = await ask("approvals.get", { kind });
    if (!got) continue;
    root.append(h("h3", {}, kinds[kind]));
    for (const id of got.ids) {
      root.append(
        h(
          "div",
          { class: "card" },
          h("div", { class: "grow" }, kind === "roms" ? (romTitles.get(id) ?? id) : id),
          h(
            "button",
            {
              onclick: async () => {
                if (await ask("approvals.set", { kind, id, approved: false })) void go("approvals");
              },
            },
            "Remove",
          ),
        ),
      );
    }
    if (kind === "roms") {
      root.append(
        h("p", { class: "muted" }, "Approve emulator games from Retro games."),
        h("button", { onclick: () => void go("retro") }, "Retro games"),
      );
    } else if (kind === "apps") {
      const input = h("input", {
        placeholder: "com.example.app",
      });
      root.append(
        h(
          "div",
          { class: "row" },
          input,
          h(
            "button",
            {
              onclick: async () => {
                if (
                  input.value.trim() &&
                  (await ask("approvals.set", { kind, id: input.value, approved: true }))
                )
                  void go("approvals");
              },
            },
            "Approve",
          ),
        ),
      );
    } else if (got.ids.length === 0) {
      root.append(h("p", { class: "muted" }, "Approve games from My games."));
    }
  }
  return root;
}

async function accounts(): Promise<HTMLElement> {
  const view = await ask("accounts.get");
  const root = h("div");
  if (!view) return root;
  const reload = () => go("accounts");
  const choice = (selected: string | null, withNone: boolean) => {
    const sel = h("select");
    if (withNone) sel.append(new Option("none", ""));
    for (const p of view.providers) sel.append(new Option(p.id, p.id));
    sel.value = selected ?? "";
    return sel;
  };
  const main = choice(view.main, false);
  const fallback = choice(view.fallback, true);
  root.append(
    h("h3", {}, "Which AI makes games"),
    h(
      "div",
      { class: "row" },
      "Main",
      main,
      "Fallback",
      fallback,
      h(
        "button",
        {
          class: "primary",
          onclick: async () => {
            if (
              await ask("accounts.setChoice", {
                main: main.value as AccountsView["main"],
                fallback: (fallback.value || null) as AccountsView["fallback"],
              })
            ) {
              toast("Saved.", true);
              void reload();
            }
          },
        },
        "Save",
      ),
    ),
    h("h3", {}, "API keys"),
  );
  for (const p of view.providers.filter((x) => x.needsKey)) {
    const input = h("input", {
      type: "password",
      placeholder: p.keySaved ? "Key saved (type to replace)" : "Paste key",
    });
    root.append(
      h(
        "div",
        { class: "card" },
        h("div", {}, p.id),
        h("div", { class: "grow" }, input),
        h(
          "button",
          {
            onclick: async () => {
              if (
                input.value &&
                (await ask("accounts.setKey", { provider: p.id as KeyProvider, key: input.value }))
              ) {
                toast("Key saved.", true);
                void reload();
              }
            },
          },
          "Save",
        ),
        p.keySaved &&
          h(
            "button",
            {
              class: "danger",
              onclick: async () => {
                if (await ask("accounts.clearKey", { provider: p.id as KeyProvider }))
                  void reload();
              },
            },
            "Remove",
          ),
      ),
    );
  }
  const host = h("input", { placeholder: "http://192.168.1.20:11434", value: view.ollamaHost });
  root.append(
    h("h3", {}, "Home PC (Ollama)"),
    h(
      "div",
      { class: "row" },
      host,
      h(
        "button",
        {
          onclick: async () => {
            if (await ask("accounts.setOllamaHost", { host: host.value })) toast("Saved.", true);
          },
        },
        "Save",
      ),
    ),
    h(
      "p",
      { class: "muted" },
      "Keys are stored encrypted on this device and are never shown again.",
    ),
  );
  return root;
}

async function activity(): Promise<HTMLElement> {
  const out = await ask("history.list");
  const root = h("div");
  if (!out || out.entries.length === 0) {
    root.append(
      h("p", { class: "muted" }, "Nothing yet. Kid-mode requests and games show up here."),
    );
    return root;
  }
  const label = {
    request: "Asked",
    made: "Made",
    refined: "Changed",
    blocked: "Blocked",
    played: "Played",
  } as const;
  for (const e of out.entries) {
    root.append(
      h(
        "div",
        { class: "card" },
        h("div", { class: "muted" }, new Date(e.at).toLocaleString()),
        h("strong", {}, label[e.kind]),
        h("div", { class: "grow" }, e.text),
      ),
    );
  }
  return root;
}

// --- host features: device status, the talk button and the game window ------------------------
let deviceStatus: DeviceStatus | undefined;

function statusText(): string {
  const d = deviceStatus;
  if (!d) return "";
  const bat = `${d.battery.charging ? "⚡" : "🔋"} ${d.battery.percent}%`;
  return `${bat}  ${d.wifi.connected ? "Wi-Fi" : "No Wi-Fi"}${d.thermal.celsius >= 80 ? "  🌡 hot" : ""}`;
}

const talkbar = h("div", { id: "talkbar" });
document.getElementById("screen")!.append(talkbar);
function say(text: string, kind: "" | "live" | "bad" = ""): void {
  talkbar.textContent = text;
  talkbar.className = kind;
  talkbar.style.display = text ? "block" : "none";
}

/** What a spoken request means on the current screen. */
async function onSpeech(text: string): Promise<void> {
  say(`“${text}”`);
  const busy = (msg: string) => say(msg, "live");
  const game = context.game;
  if (screen === "make" && context.making?.plan) {
    if (isYes(text)) {
      busy("Starting the build…");
      await startBuild();
      return say("");
    }
    context.making = undefined;
  }
  if (game?.canRefine && (screen === "refine" || screen === "play")) {
    busy("Changing your game…");
    if (context.playId) {
      await rpc("play.stop", { playId: context.playId });
      context.playId = undefined;
    }
    await refineGame(game, text, true);
    return say("");
  }
  if (!["home", "make", "games"].includes(screen)) return say("");
  busy("Thinking up a plan…");
  // by voice there are no questions to tap through: the plan comes straight away
  await planRequest(text, false);
  say("");
}

if (bridge) {
  const voice = createVoice(bridge, {
    onState(state) {
      if (state === "listening") say("Listening… let go when you're done", "live");
      else if (state === "thinking") say("Working out what you said…", "live");
    },
    onText: (text) => void onSpeech(text),
    onFailure(reason) {
      say(
        reason === "too-short"
          ? "Hold the talk button while you speak."
          : reason === "nothing-heard"
            ? "I didn't catch that. Try again?"
            : reason === "no-mic"
              ? "I can't use the microphone."
              : "I couldn't understand that. The first time, the speech model needs the internet to download.",
        "bad",
      );
      setTimeout(() => talkbar.className === "bad" && say(""), 5000);
    },
  });
  // Talk from the host's buttons, or the backquote key when this view has the keyboard.
  bridge.onDeviceInput((e) => {
    if (e.type !== "button" || e.button !== "talk") return;
    if (e.pressed) voice.press();
    else voice.release();
  });
  document.addEventListener("keydown", (e) => e.code === "Backquote" && !e.repeat && voice.press());
  document.addEventListener("keyup", (e) => e.code === "Backquote" && voice.release());

  bridge.onStatus((s) => {
    const changed = JSON.stringify(s.notices) !== JSON.stringify(deviceStatus?.notices);
    deviceStatus = s;
    const chip = document.getElementById("devstatus");
    if (chip) chip.textContent = statusText();
    if (changed && !voice.listening) void render();
  });
  deviceStatus = await bridge.status();

  bridge.game.onClosed(({ playId, reason }) => {
    if (playId !== context.playId) return;
    context.ended = reason;
    context.playId = undefined;
    void rpc("play.stop", { playId });
    if (screen === "play") void render();
  });
}

startNavigation(
  back,
  bridge
    ? (b) => bridge.onDeviceInput((e) => e.type === "button" && b(e.button, e.pressed))
    : undefined,
);
await go("home");
