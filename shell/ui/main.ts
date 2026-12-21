/**
 * The launcher: home, make, my games, play, PIN, settings, approvals, AI accounts and activity.
 * It never holds data of its own. Everything comes from shell main through the typed client,
 * and the mode shown is whatever the shell says it is.
 */
import {
  APPROVAL_KINDS,
  type AccountsView,
  type ApprovalKind,
  type BuildProfile,
  type BuildView,
  CHILD_COLOURS,
  type ChildColour,
  type ChildInput,
  type ChildProfile,
  MAX_CHILD_NAME,
  MAX_CHILDREN,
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
import {
  BUILD_STEPS,
  badgeBuild,
  badgeText,
  canRaise,
  cardActions,
  coverHue,
  elapsedText,
  gameNote,
  levelWords,
  limitText,
  minutesText,
  money,
  planAdvice,
  presetFor,
  stepLevel,
  stepOf,
} from "../src/ui-logic.ts";
import { AXES, AXIS_NAMES, HARD_MAX, PRESETS, STRICT } from "@forge/game-lib/content";
import { LOGO_SVG, MARK_SVG, WORDMARK_SVG } from "./brand.generated.ts";
import { h, hideToast, toast } from "./dom.ts";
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
  | "kiddrawings"
  | "menu"
  | "build"
  | "builds"
  | "children"
  | "child"
  | "handover"
  | "who";

let state: ShellState;
/** The child an adult is looking at (the child screen, its lists and its activity); none = new. */
let viewChild: string | undefined;
let screen: Screen = "home";
let context: {
  game?: GameSummary | undefined;
  /** The retro game being played, when it is not a recipe game. */
  retro?: { id: string; title: string } | undefined;
  /** The build the progress screen shows. */
  buildId?: string | undefined;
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
/** The start-up screen: the logo, held a moment so it can be seen, until the first screen is ready. */
const bootAt = Date.now();
const boot = h("div", { id: "boot" });
boot.innerHTML = LOGO_SVG;
document.getElementById("screen")!.append(boot);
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
  if (["home", "menu", "settings", "children", "handover"].includes(next)) viewChild = undefined;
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
  menu: "Menu",
  build: "Your game",
  builds: "Games being made",
  children: "Children",
  child: "Child settings",
  handover: "Hand over to…",
  who: "Who's playing?",
};

function back(): void {
  if (screen === "play") return void stopPlay();
  const up: Partial<Record<Screen, Screen>> = {
    refine: "games",
    approvals: viewChild ? "child" : "settings",
    kiddrawings: "settings",
    children: "menu",
    child: "children",
    handover: "menu",
    who: "menu",
    draw: "drawings",
    drawings: context.heroFor ? "games" : "make",
    menu: "home",
    build: "home",
    builds: "menu",
    games: "menu",
    retro: "home",
    settings: "menu",
    accounts: "menu",
    activity: viewChild ? "child" : "menu",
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
  const keep = document.activeElement?.getAttribute("data-key");
  const body = await build();
  const kid = state.mode === "kid";
  const time = state.time;
  const home = screen === "home";
  app.replaceChildren(
    h(
      "header",
      {},
      !home && h("button", { onclick: back }, "← Back"),
      home ? svgEl(WORDMARK_SVG, "logo wordmark") : svgEl(MARK_SVG, "logo mark"),
      !home && h("h1", {}, TITLES[screen]),
      h("span", { id: "headgap", class: "gap" }),
      buildBadge(),
      bridge && h("span", { class: "badge", id: "devstatus" }, statusText()),
      kid && h("span", { class: "badge" }, `${time.remainingMinutes} min left today`),
      kid &&
        state.children > 1 &&
        h("span", { class: `badge whobadge ${state.child.colour}` }, state.child.name),
      h("span", { class: `badge ${state.mode}` }, kid ? "Kid mode" : "Adult mode"),
    ),
    ...(deviceStatus?.notices ?? []).map((n) => h("div", { class: "notice" }, n.text)),
    h("main", {}, body),
  );
  app.style.cssText = "display:flex;flex-direction:column;height:100%";
  const kept = keep ? app.querySelector<HTMLElement>(`[data-key="${keep}"]`) : null;
  (
    kept ??
    (app.querySelector(
      "main .cover, main button:not(:disabled), main input, main select",
    ) as HTMLElement | null)
  )?.focus();
  const bootEl = document.getElementById("boot");
  if (bootEl) {
    await new Promise((r) => setTimeout(r, Math.max(0, 900 - (Date.now() - bootAt))));
    bootEl.classList.add("gone");
    setTimeout(() => bootEl.remove(), 400);
  }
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
    case "menu":
      return menu();
    case "build":
      return buildScreen();
    case "builds":
      return buildsList();
    case "children":
      return childrenList();
    case "child":
      return childScreen();
    case "handover":
      return handoverScreen();
    case "who":
      return whoScreen();
  }
}

// --- builds: one watcher for the whole launcher -------------------------------------------------

/** This mode's builds as last seen; the badge, the home screen and the progress screen read it. */
let builds: BuildView[] = [];
let buildsSeen = "";
const lastStates = new Map<string, string>();
const seenLevels = new Map<string, number>();

/** Says so when a build has more to play than last time. */
function announceLevels(list: readonly BuildView[]): void {
  for (const b of list) {
    const now = b.preview?.playable ? b.preview.levels : 0;
    const before = seenLevels.get(b.id) ?? 0;
    if (now > before) {
      seenLevels.set(b.id, now);
      if (before > 0 || now === 1) toast(`${b.title}: level ${now} is ready.`, true);
    }
  }
}

/** Reads the builds, says what changed, and redraws what shows them. */
async function pollBuilds(): Promise<void> {
  const out = await rpc("make.builds");
  if (!out.ok) return;
  const list = out.data.builds;
  for (const b of list) {
    const before = lastStates.get(b.id);
    if (before !== undefined && before !== b.state) {
      if (b.state === "ready") toast(`${b.title} is ready to play!`, true);
      else if (b.state === "failed") toast(`${b.title} didn't work out.`);
      else if (b.state === "needs-approval" || (b.state === "held" && before !== "held"))
        toast(`${b.title} is waiting for a grown-up.`, true);
    }
    lastStates.set(b.id, b.state);
  }
  announceLevels(list);
  builds = list;
  const seen = JSON.stringify(list);
  if (seen === buildsSeen) return;
  buildsSeen = seen;
  const typing = document.activeElement instanceof HTMLInputElement;
  if (!state) return;
  if (!typing && (screen === "home" || screen === "build" || screen === "builds")) void render();
  else updateBadge();
}

/** The badge in the top bar: the build that is going, with its stage and how far it has got. */
function buildBadge(): HTMLElement | undefined {
  const b = badgeBuild(builds);
  if (!b || screen === "play") return undefined;
  const step = stepOf(b);
  return h(
    "button",
    {
      class: `buildbadge ${b.state}`,
      id: "buildbadge",
      "data-key": "badge",
      onclick: () => ((context.buildId = b.id), void go("build")),
    },
    svgEl(MARK_SVG, "mark"),
    h("span", { class: "label" }, badgeText(b)),
    h("span", { class: "bar" }, h("span", { style: `width:${Math.max(0, step + 1) * 25}%` })),
  );
}

/** Puts a fresh badge where the old one was (no redraw of the whole screen). */
function updateBadge(): void {
  const old = document.getElementById("buildbadge");
  const next = buildBadge();
  if (old && next) old.replaceWith(next);
  else if (old && !next) old.remove();
  else if (!old && next) document.getElementById("headgap")?.after(next);
}

/** Adds the children that are there (`cond && element` leaves a hole, which append would write as text). */
function append(parent: HTMLElement, ...kids: (Node | false | null | undefined)[]): void {
  parent.append(...kids.filter((k): k is Node => !!k));
}

function svgEl(svg: string, cls: string): HTMLElement {
  const el = h("span", { class: cls });
  el.innerHTML = svg;
  return el;
}

// --- home: a shelf of games and one clear way to make a new one ---------------------------------

async function home(): Promise<HTMLElement> {
  const kid = state.mode === "kid";
  const [list, retro] = await Promise.all([ask("games.list"), rpc("retro.list")]);
  const games = list?.games ?? [];
  const roms = retro.ok ? retro.data.roms : [];
  const waiting = kid ? [] : ((await ask("make.kidBuilds"))?.builds ?? []);
  const fresh = new Map(
    builds.filter((b) => b.state === "ready" && b.gameId).map((b) => [b.gameId!, b] as const),
  );

  const hint = h("div", { id: "hints" }, "");
  const cover = (
    title: string,
    sub: string,
    hue: number | undefined,
    opts: { cls?: string; hint: string; icon?: string; ribbon?: string; key: string },
  ) =>
    h(
      "button",
      {
        class: `cover ${opts.cls ?? ""}`,
        style: hue === undefined ? "" : `--hue:${hue}`,
        "data-hint": opts.hint,
        "data-key": opts.key,
      },
      h("span", { class: "art" }, opts.icon ?? (title.trim().charAt(0).toUpperCase() || "?")),
      opts.ribbon && h("span", { class: "ribbon" }, opts.ribbon),
      h("span", { class: "name" }, title),
      h("span", { class: "sub" }, sub),
    );

  const make = cover("Make a game", "Say it or type it", undefined, {
    cls: "make",
    key: "make",
    icon: "+",
    hint: "A  Make a game",
  });
  make.addEventListener("click", () => void go("make"));

  const cards = games.map((g) => {
    const adult = state.mode === "adult";
    const can = cardActions(g, state.mode);
    const isNew = fresh.has(g.id);
    const c = cover(
      g.title,
      g.builtin
        ? "Comes with Forge"
        : g.madeIn === "kid"
          ? "Made in kid mode"
          : "Made by a grown-up",
      coverHue(g.title),
      {
        key: g.id,
        ribbon: isNew ? "NEW" : g.approved && adult ? "Kids can play" : "",
        hint: [
          "A  Play",
          can.change ? "X  Change" : "",
          can.remove ? "Y  Delete" : "",
          "Start  Menu",
        ]
          .filter(Boolean)
          .join("     "),
      },
    );
    c.addEventListener("click", () => {
      if (isNew) void ask("make.cancel", { id: fresh.get(g.id)!.id });
      void startPlay(g);
    });
    c.addEventListener("forge-x", () => {
      if (!can.change) return toast("This game can't be changed.");
      context.game = g;
      void go("refine");
    });
    c.addEventListener("forge-y", async () => {
      if (!can.remove) return;
      if (confirm(`Delete "${g.title}" for good?`) && (await ask("game.delete", { id: g.id })))
        void go("home");
    });
    return c;
  });

  const playable = roms.filter((r) => r.playable).length;
  const retroCard = cover(
    "Retro games",
    roms.length
      ? `${roms.length} game${roms.length === 1 ? "" : "s"}${playable < roms.length ? ", some can't play yet" : ""}`
      : kid
        ? "A grown-up picks these"
        : "Put game files on the device",
    215,
    { key: "retro", icon: "▶", hint: "A  Open the list     Start  Menu" },
  );
  retroCard.addEventListener("click", () => void go("retro"));

  const shelf = h("div", { class: "shelf" }, make, ...cards, retroCard);
  shelf.addEventListener("focusin", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".cover");
    if (!t) return;
    hint.textContent = t.dataset.hint ?? "";
    t.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  });

  const rest: (HTMLElement | false)[] = [
    !kid &&
      !state.pinSet &&
      h(
        "div",
        { class: "card" },
        h("div", { class: "grow" }, "Set a PIN in Settings first, so only you can leave kid mode."),
      ),
    waiting.length > 0 &&
      h(
        "button",
        { class: "pill", onclick: () => void go("builds") },
        `${waiting.length === 1 ? "A kid's game is" : `${waiting.length} kids' games are`} waiting for you`,
      ),
  ];
  return h("div", { class: "home" }, ...rest, shelf, hint);
}

// --- the screens of making a game ---------------------------------------------------------------

type Making = {
  request: string;
  questions?: { question: string; options: string[] }[];
  answers: { question: string; answer: string }[];
  plan?: {
    designId: string;
    title: string;
    summary: string;
    style: string;
    family: string;
    minutes: number;
  };
  /** An adult's pick for this game (the settings' profile when none). */
  profile?: BuildProfile;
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
    buildId: b.id,
    retro: undefined,
    ended: undefined,
  };
  if (bridge && !(await bridge.game.open(out.playId))) toast("The game window would not open.");
  await go("play");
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

const EXAMPLES = [
  "A cat who jumps on clouds and collects fish",
  "A kart race through a candy city",
  "A pirate treasure hunt on a tiny island",
];

async function make(): Promise<HTMLElement> {
  const m = context.making;
  const next = m?.questions?.[m.answers.length];
  if (m?.plan) return planScreen(m, m.plan);
  if (m && next) return questionScreen(m, next);
  return describeScreen();
}

function describeScreen(): HTMLElement {
  const status = h("p", { class: "muted", id: "makestatus" });
  const input = h("input", {
    id: "request",
    placeholder: "A cat who jumps on clouds and collects fish",
    maxlength: "500",
  });
  const go1 = async () => {
    const request = input.value.trim();
    if (!request) return;
    status.textContent = "Thinking about your game…";
    await planRequest(request, true);
    status.textContent = "";
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && void go1());
  return h(
    "div",
    { class: "make-screen" },
    h("h2", {}, "What game do you want?"),
    h(
      "p",
      { class: "muted" },
      bridge ? "Hold the Talk button and say it, or type it here." : "Type it here.",
    ),
    input,
    h(
      "div",
      { class: "chips" },
      ...EXAMPLES.map((e) => h("button", { class: "chip", onclick: () => (input.value = e) }, e)),
    ),
    h(
      "div",
      { class: "row" },
      h("button", { class: "primary big", onclick: () => void go1() }, "Next"),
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

function questionScreen(m: Making, q: { question: string; options: string[] }): HTMLElement {
  const n = m.questions?.length ?? 0;
  const i = m.answers.length;
  return h(
    "div",
    { class: "make-screen" },
    h("p", { class: "muted" }, `“${m.request}”`),
    h("p", { class: "step" }, `Question ${i + 1} of ${n}`),
    h("h2", {}, q.question),
    h(
      "div",
      { class: "options" },
      ...q.options.map((o) => h("button", { class: "option", onclick: () => void answer(o) }, o)),
    ),
    h(
      "div",
      { class: "row" },
      h(
        "button",
        {
          onclick: () => {
            if (i > 0) m.answers.pop();
            else context.making = undefined;
            void render();
          },
        },
        i > 0 ? "Back" : "Start again",
      ),
      h("button", { onclick: () => void designIt() }, "Skip the rest"),
    ),
  );
}

/** The plan to agree. An adult also sees the profile and what it costs; a kid sees neither. */
async function planScreen(m: Making, plan: NonNullable<Making["plan"]>): Promise<HTMLElement> {
  const adult = state.mode === "adult";
  const styleLine = h(
    "p",
    { class: "muted" },
    `Style: ${plan.style}  ·  ${minutesText(plan.minutes)} to make`,
  );
  const root = h(
    "div",
    { class: "make-screen" },
    h("h2", {}, plan.title),
    h("p", {}, plan.summary),
    styleLine,
    heroLine(),
  );
  const row = h("div", { class: "row" });
  const again = h(
    "button",
    { onclick: () => ((context.making = undefined), void render()) },
    "Try something else",
  );
  if (!adult) {
    row.append(
      h("button", { class: "primary big", onclick: () => void startBuild() }, "Build it"),
      again,
    );
    root.append(row);
    return root;
  }
  const est = await ask("make.estimate", {
    designId: plan.designId,
    ...(m.profile ? { profile: m.profile } : {}),
  });
  if (!est) {
    row.append(again);
    root.append(row);
    return root;
  }
  m.profile = est.profile;
  // the same rough time the progress screen will give for the profile picked here
  styleLine.textContent = `Style: ${plan.style}  ·  ${minutesText(est.minutes)} to make`;
  const advice = planAdvice(est);
  const pick = (p: BuildProfile, label: string) =>
    h(
      "button",
      {
        class: `seg ${est.profile === p ? "on" : ""}`,
        "data-key": `seg-${p}`,
        onclick: () => ((m.profile = p), void render()),
      },
      label,
    );
  append(
    root,
    h(
      "div",
      { class: "segs" },
      pick("quick", "Quick"),
      pick("standard", "Standard"),
      pick("deep", "Deep"),
    ),
    h("p", { class: "range" }, advice.range),
    advice.unmeasured ? h("p", { class: "muted" }, advice.unmeasured) : null,
    h("p", { class: "muted" }, advice.limit),
    advice.warning ? h("p", { class: "warn" }, advice.warning) : null,
  );
  if (advice.covered) {
    row.append(h("button", { class: "primary big", onclick: () => void startBuild() }, "Build it"));
  } else {
    append(
      row,
      h(
        "button",
        { class: "primary", onclick: () => void startBuild(true) },
        "Build it anyway (this once)",
      ),
      est.profile !== "quick" &&
        h("button", { onclick: () => ((m.profile = "quick"), void render()) }, "Use Quick"),
      h("button", { onclick: () => void go("settings") }, "Change the limit"),
    );
  }
  row.append(again);
  root.append(row);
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
  await designIt();
}

async function designIt(): Promise<void> {
  const m = context.making;
  if (!m) return;
  toast("Thinking up a plan…", true);
  const plan = await ask("make.design", {
    request: m.request,
    answers: m.answers,
    ...(context.hero ? { drawingId: context.hero.drawing.id } : {}),
  });
  hideToast();
  if (!plan) return void (context.making = undefined);
  m.plan = plan;
  await go("make");
}

/** Build the agreed plan in the background; the progress screen shows how it is getting on. */
async function startBuild(anyway = false): Promise<void> {
  const m = context.making;
  const plan = m?.plan;
  if (!m || !plan) return;
  const { hero } = context;
  const adult = state.mode === "adult";
  const out = await ask("make.start", {
    designId: plan.designId,
    ...(hero ? { drawingId: hero.drawing.id, how: hero.how } : {}),
    // only an adult picks anything; a kid's build follows what the adult set
    ...(adult && m.profile ? { profile: m.profile } : {}),
    ...(adult && anyway ? { anyway: true } : {}),
  });
  if (!out) return;
  context.hero = undefined;
  context.making = undefined;
  context.buildId = out.build.id;
  toast(
    out.build.state === "held"
      ? `${out.build.title} is waiting for a grown-up.`
      : `Making ${out.build.title}. Play something meanwhile if you like.`,
    true,
  );
  await pollBuilds();
  await go("build");
}

// --- the progress screen ------------------------------------------------------------------------

function stepsRow(b: BuildView): HTMLElement {
  const at = stepOf(b);
  return h(
    "div",
    { class: "steps" },
    ...BUILD_STEPS.map((label, i) =>
      h("div", { class: `stepdot ${i < at ? "done" : i === at ? "now" : ""}` }, label),
    ),
  );
}

function buildScreen(): HTMLElement {
  const kid = state.mode === "kid";
  const b = builds.find((x) => x.id === context.buildId) ?? badgeBuild(builds);
  if (!b) {
    return h(
      "div",
      { class: "make-screen" },
      h("p", { class: "muted" }, "Nothing is being made right now."),
      h("button", { class: "primary", onclick: () => void go("make") }, "Make a game"),
    );
  }
  const going = b.state === "queued" || b.state === "running";
  const elapsed = going ? elapsedText(b.startedAt, Date.now()) : "";
  const rough = b.minutes ? minutesText(b.minutes) : "";
  const levels = b.preview;
  return h(
    "div",
    { class: "make-screen progress" },
    h("h2", {}, b.title),
    stepsRow(b),
    h("p", { class: "stage" }, b.error ?? b.stage),
    levels &&
      h(
        "div",
        { class: "levels" },
        h(
          "div",
          { class: "bar" },
          h("span", { style: `width:${(levels.levels / Math.max(1, levels.of)) * 100}%` }),
        ),
        h("small", { class: "muted" }, `${levels.levels} of ${levels.of} levels made`),
      ),
    going &&
      h(
        "p",
        { class: "muted" },
        `Working for ${elapsed}${rough ? `  ·  ${rough} in all` : ""}. You can leave this screen and play something else.`,
      ),
    b.state === "held" &&
      h(
        "p",
        { class: "muted" },
        kid
          ? "A grown-up needs to say yes before this game starts."
          : "This game is waiting for a grown-up's yes.",
      ),
    b.state === "needs-approval" &&
      h(
        "p",
        { class: "muted" },
        kid ? "A grown-up needs to look at this game first." : "This game needs your look first.",
      ),
    h(
      "div",
      { class: "row" },
      b.preview?.playable &&
        h(
          "button",
          { class: "primary big", onclick: () => void playPartial(b) },
          b.preview.levels === 1 ? "Play the first level now" : "Play what's ready",
        ),
      b.state === "ready" &&
        b.gameId &&
        h("button", { class: "primary big", onclick: () => void playMade(b.gameId!) }, "Play it!"),
      b.state === "failed" &&
        h("button", { class: "primary", onclick: () => void go("make") }, "Try again"),
      h(
        "button",
        { onclick: () => void go("home") },
        going ? "Leave this screen" : "Back to the shelf",
      ),
      going &&
        h(
          "button",
          {
            onclick: async () => {
              if (confirm(`Stop making ${b.title}?`) && (await ask("make.cancel", { id: b.id })))
                void go("home");
            },
          },
          "Stop making it",
        ),
      (b.state === "ready" || b.state === "failed") &&
        h(
          "button",
          { onclick: async () => (await ask("make.cancel", { id: b.id })) && void go("home") },
          "Clear this",
        ),
    ),
  );
}

/** Every build of this mode, and for an adult the kids' games that wait for them. */
async function buildsList(): Promise<HTMLElement> {
  const kid = state.mode === "kid";
  const waiting = kid ? [] : ((await ask("make.kidBuilds"))?.builds ?? []);
  const row = (b: BuildView, own: boolean) =>
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "grow" },
        h("strong", {}, b.title),
        h("div", { class: "muted" }, b.error ?? b.stage),
      ),
      own &&
        b.preview?.playable &&
        h("button", { class: "primary", onclick: () => void playPartial(b) }, "Play now"),
      own &&
        b.state === "ready" &&
        b.gameId &&
        h("button", { class: "primary", onclick: () => void playMade(b.gameId!) }, "Play"),
      own && h("button", { onclick: () => ((context.buildId = b.id), void go("build")) }, "Open"),
      !own &&
        (b.state === "held" || b.state === "needs-approval" || b.preview) &&
        h(
          "button",
          {
            class: "primary",
            onclick: async () => (await ask("make.approve", { id: b.id })) && void render(),
          },
          b.state === "held" ? "Let it start" : "Let it in",
        ),
      (b.state === "queued" || b.state === "running" || b.state === "held") &&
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
    );
  return h(
    "div",
    {},
    builds.length === 0 &&
      waiting.length === 0 &&
      h("p", { class: "muted" }, "Nothing is being made."),
    ...builds.map((b) => row(b, true)),
    waiting.length > 0 && h("h3", {}, "Kids' games waiting for you"),
    ...waiting.map((b) => row(b, false)),
  );
}

// --- the menu (Start) ---------------------------------------------------------------------------

const tile = (label: string, hint: string, to: Screen) =>
  h("button", { class: "tile", onclick: () => void go(to) }, label, h("small", {}, hint));

function menu(): HTMLElement {
  const kid = state.mode === "kid";
  const tiles = [
    tile("My games", "Play, change and undo", "games"),
    tile("Retro games", "Classic games from game files", "retro"),
    tile("Draw your hero", "Draw someone for your next game", "drawings"),
    tile("Games being made", "See how they are getting on", "builds"),
  ];
  if (kid) {
    if (state.children > 1) tiles.push(tile("Who's playing?", "Needs your own PIN", "who"));
    tiles.push(tile("Grown-up", "PIN needed", "pin"));
  } else {
    tiles.push(
      tile("Children", "Levels, time and who plays", "children"),
      tile("Settings", "PIN, AI limit, sharing", "settings"),
      tile("AI accounts", "Keys and providers", "accounts"),
      tile("Activity", "What kids asked for", "activity"),
      h(
        "button",
        {
          class: "tile",
          onclick: () => (state.children > 1 ? void go("handover") : void handOver(undefined)),
        },
        state.children > 1 ? "Hand over to a child" : `Hand over to ${state.child.name}`,
        h("small", {}, "Leaving kid mode needs the PIN"),
      ),
    );
  }
  return h("div", { class: "grid" }, ...tiles);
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
      hideToast();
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
  const active = adult
    ? (await ask("children.list"))?.children.find((c) => c.id === state.child.id)
    : undefined;
  const note = (g: GameSummary) => (active ? gameNote(g.content, active.levels, active.name) : "");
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
          adult && g.madeIn === "adult" && note(g) && h("small", { class: "muted" }, note(g)),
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
          g.content !== null &&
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
  await go(context.retro ? "retro" : context.partial ? "build" : "home");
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
  const save = async (patch: Partial<Settings>) => {
    const out = await ask("settings.set", patch);
    if (out) {
      current = out;
      sharing.textContent = out.sharing === "off" ? "Off" : "Approved devices only";
      sending.textContent = out.kidDrawingsToAi ? "On" : "Off";
      cap.textContent = money(out.monthlyCapUsd);
      games.textContent = String(out.gamesPerMonth);
      for (const b of root.querySelectorAll<HTMLElement>(".seg"))
        b.classList.toggle("on", b.textContent?.toLowerCase() === out.buildProfile);
    }
  };
  const sending = h("strong", {}, current.kidDrawingsToAi ? "On" : "Off");
  const cap = h("strong", {}, money(current.monthlyCapUsd));
  const games = h("strong", {}, String(current.gamesPerMonth));
  const spentLine = h("span", {}, "");
  const spent = await ask("budget.get");
  if (spent) spentLine.textContent = `Spent this month: ${money(spent.spentUsd)}.`;
  const sharing = h("strong", {}, current.sharing === "off" ? "Off" : "Approved devices only");
  root.append(
    h("h3", {}, "Children"),
    h("p", { class: "muted" }, "Each child has their own levels, play time, games and activity."),
    h("button", { onclick: () => void go("children") }, "Children and their levels"),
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
    h("h3", {}, "Game building"),
    h(
      "p",
      { class: "muted" },
      "Quick, Standard and Deep are how much work the AI puts into a game. The monthly limit is the most the AI may cost this month. Kids get whatever you set here and never see the prices.",
    ),
    h(
      "div",
      { class: "row" },
      ...(["quick", "standard", "deep"] as const).map((p) =>
        h(
          "button",
          {
            class: `seg ${current.buildProfile === p ? "on" : ""}`,
            onclick: () => void save({ buildProfile: p }),
          },
          p.charAt(0).toUpperCase() + p.slice(1),
        ),
      ),
    ),
    h(
      "div",
      { class: "row" },
      "Monthly limit",
      h(
        "button",
        { onclick: () => void save({ monthlyCapUsd: Math.max(0, current.monthlyCapUsd - 5) }) },
        "−$5",
      ),
      cap,
      h(
        "button",
        { onclick: () => void save({ monthlyCapUsd: Math.min(1000, current.monthlyCapUsd + 5) }) },
        "+$5",
      ),
    ),
    h(
      "div",
      { class: "row" },
      "Games a month",
      h(
        "button",
        { onclick: () => void save({ gamesPerMonth: Math.max(1, current.gamesPerMonth - 1) }) },
        "−1",
      ),
      games,
      h(
        "button",
        { onclick: () => void save({ gamesPerMonth: Math.min(100, current.gamesPerMonth + 1) }) },
        "+1",
      ),
    ),
    h("p", { class: "muted" }, spentLine),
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
    h("button", { onclick: () => void go("approvals") }, "Games, emulator games and Android apps"),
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
  const kids = (await ask("children.list"))?.children ?? [];
  const who = kids.find((c) => c.id === (viewChild ?? state.child.id)) ?? kids[0];
  const forChild = who ? { childId: who.id } : {};
  if (who) root.append(h("h2", {}, `Approved for ${who.name}`));
  const romTitles = new Map(
    ((await ask("retro.list"))?.roms ?? []).map((r) => [r.id, `${r.title} (${r.systemName})`]),
  );
  const gameList = (await ask("games.list"))?.games ?? [];
  const gameOf = new Map(gameList.map((g) => [g.id, g]));
  for (const kind of APPROVAL_KINDS) {
    const got = await ask("approvals.get", { kind, ...forChild });
    if (!got) continue;
    root.append(h("h3", {}, kinds[kind]));
    for (const id of got.ids) {
      const g = kind === "games" ? gameOf.get(id) : undefined;
      const note = g && who ? gameNote(g.content, who.levels, who.name) : "";
      root.append(
        h(
          "div",
          { class: "card" },
          h(
            "div",
            { class: "grow" },
            h("div", {}, kind === "roms" ? (romTitles.get(id) ?? id) : (g?.title ?? id)),
            note && h("small", { class: "muted" }, note),
          ),
          h(
            "button",
            {
              onclick: async () => {
                if (await ask("approvals.set", { kind, id, approved: false, ...forChild }))
                  void go("approvals");
              },
            },
            "Remove",
          ),
        ),
      );
    }
    if (kind === "games" && who) {
      // adult games this child doesn't have yet: levels and approval are both needed
      for (const g of gameList) {
        if (g.madeIn !== "adult" || got.ids.includes(g.id)) continue;
        const note = gameNote(g.content, who.levels, who.name);
        root.append(
          h(
            "div",
            { class: "card" },
            h(
              "div",
              { class: "grow" },
              h("div", {}, g.title),
              note && h("small", { class: "muted" }, note),
            ),
            g.content === null
              ? false
              : h(
                  "button",
                  {
                    onclick: async () => {
                      if (
                        await ask("approvals.set", {
                          kind: "games",
                          id: g.id,
                          approved: true,
                          ...forChild,
                        })
                      )
                        void go("approvals");
                    },
                  },
                  "Approve",
                ),
          ),
        );
      }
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
                  (await ask("approvals.set", {
                    kind,
                    id: input.value,
                    approved: true,
                    ...forChild,
                  }))
                )
                  void go("approvals");
              },
            },
            "Approve",
          ),
        ),
      );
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
  const out = await ask("history.list", viewChild ? { childId: viewChild } : {});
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
  if (!["home", "make", "games", "menu"].includes(screen)) return say("");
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
  // Start opens the menu from anywhere in the launcher, and closes it again
  () => {
    if (screen === "play") return;
    void go(screen === "menu" ? "home" : "menu");
  },
);

// One watcher for the badge, the progress screen and the "ready" notice, on every screen.
await pollBuilds();
setInterval(() => void pollBuilds(), 2500);
await go("home");

// --- children (session 18) ---------------------------------------------------------------------

const dot = (colour: ChildColour) => h("span", { class: `swatch ${colour}` });

async function handOver(childId: string | undefined): Promise<void> {
  if (await ask("mode.enterKid", childId ? { childId } : {})) void go("home");
}

async function childrenList(): Promise<HTMLElement> {
  const out = await ask("children.list");
  const root = h("div");
  if (!out) return root;
  root.append(
    h(
      "p",
      { class: "muted" },
      "Each child has their own levels, play time, games and activity. Kid mode is strict unless you raise a level here.",
    ),
  );
  for (const c of out.children) {
    const preset = PRESETS.find((p) => p.id === c.preset);
    root.append(
      h(
        "div",
        { class: "card" },
        dot(c.colour),
        h(
          "div",
          { class: "grow" },
          h("div", {}, c.name),
          h(
            "small",
            { class: "muted" },
            `${preset ? preset.label : "Custom levels"} · ${limitText(c.dailyMinutes)}${c.hasPlayerPin ? " · has a PIN" : ""}`,
          ),
        ),
        h("button", { onclick: () => ((viewChild = c.id), void go("child")) }, "Change"),
        h("button", { class: "primary", onclick: () => void handOver(c.id) }, "Hand over"),
      ),
    );
  }
  if (out.children.length < MAX_CHILDREN)
    root.append(
      h(
        "button",
        { class: "primary", onclick: () => ((viewChild = undefined), void go("child")) },
        "Add a child",
      ),
    );
  return root;
}

async function handoverScreen(): Promise<HTMLElement> {
  const out = await ask("children.list");
  const grid = h("div", { class: "grid" });
  const root = h("div", {}, h("p", { class: "muted" }, "Who is going to play?"), grid);
  for (const c of out?.children ?? [])
    grid.append(
      h(
        "button",
        { class: "tile", onclick: () => void handOver(c.id) },
        h("span", { class: "who" }, dot(c.colour), c.name),
        h("small", {}, limitText(c.dailyMinutes)),
      ),
    );
  return root;
}

async function childScreen(): Promise<HTMLElement> {
  const all = (await ask("children.list"))?.children ?? [];
  const root = h("div");
  const existing = viewChild ? all.find((c) => c.id === viewChild) : undefined;
  const used = new Set(all.map((c) => c.colour));
  let draft: ChildInput = existing
    ? {
        id: existing.id,
        name: existing.name,
        colour: existing.colour,
        preset: existing.preset,
        levels: existing.levels,
        dailyMinutes: existing.dailyMinutes,
      }
    : {
        name: "",
        colour: CHILD_COLOURS.find((c) => !used.has(c)) ?? "orange",
        preset: "strict",
        levels: STRICT,
        dailyMinutes: 60,
      };
  const name = h("input", {
    value: draft.name,
    placeholder: "Name",
    maxlength: String(MAX_CHILD_NAME),
    "data-key": "name",
  });
  name.addEventListener("input", () => (draft = { ...draft, name: name.value }));

  const colours = h("div", { class: "row" });
  const paintColours = () => {
    colours.replaceChildren(
      ...CHILD_COLOURS.map((c) =>
        h(
          "button",
          {
            class: `seg swatchbtn ${c} ${draft.colour === c ? "on" : ""}`,
            "aria-label": c,
            onclick: () => ((draft = { ...draft, colour: c }), paintColours()),
          },
          dot(c),
        ),
      ),
    );
  };
  paintColours();

  const presets = h("div", { class: "row" });
  const axes = h("div");
  const paintLevels = () => {
    presets.replaceChildren(
      ...PRESETS.map((p) =>
        h(
          "button",
          {
            class: `seg ${draft.preset === p.id ? "on" : ""}`,
            onclick: () => ((draft = { ...draft, preset: p.id, levels: p.levels }), paintLevels()),
          },
          p.label,
        ),
      ),
    );
    axes.replaceChildren(
      ...AXES.map((a) => {
        const level = draft.levels[a];
        const locked = HARD_MAX[a] === 0;
        const change = (by: 1 | -1) => {
          const levels = stepLevel(draft.levels, a, by);
          draft = { ...draft, levels, preset: presetFor(levels) };
          paintLevels();
        };
        return h(
          "div",
          { class: "row axis" },
          h("div", { class: "grow" }, h("div", {}, AXIS_NAMES[a])),
          h("button", { disabled: level <= 0, onclick: () => change(-1) }, "−"),
          h("strong", { class: "levelwords" }, levelWords(a, level)),
          h("button", { disabled: !canRaise(draft.levels, a), onclick: () => change(1) }, "+"),
          h(
            "small",
            { class: "muted lock" },
            locked
              ? "Always off in kid mode"
              : !canRaise(draft.levels, a)
                ? "Most kid mode allows"
                : "",
          ),
        );
      }),
    );
  };
  paintLevels();

  const minutes = h("strong", {}, "");
  const paintMinutes = () => (minutes.textContent = limitText(draft.dailyMinutes));
  paintMinutes();
  const stepMinutes = (by: number) => {
    draft = { ...draft, dailyMinutes: Math.max(0, Math.min(1440, draft.dailyMinutes + by)) };
    paintMinutes();
  };

  root.append(
    h("h3", {}, "Name and colour"),
    h("div", { class: "row" }, name),
    colours,
    h("h3", {}, "Age"),
    h(
      "p",
      { class: "muted" },
      "Pick the age closest to them, then change any level. Kid mode starts strict and never goes past the top of each level.",
    ),
    presets,
    h("h3", {}, "Levels"),
    axes,
    h("h3", {}, "Play time"),
    h(
      "div",
      { class: "row" },
      h("button", { onclick: () => stepMinutes(-15) }, "−15"),
      minutes,
      h("button", { onclick: () => stepMinutes(15) }, "+15"),
    ),
    h(
      "div",
      { class: "row" },
      h(
        "button",
        {
          class: "primary",
          onclick: async () => {
            const out = await ask("children.save", { child: draft });
            if (out) {
              toast("Saved.", true);
              await go("children");
            }
          },
        },
        existing ? "Save" : "Add this child",
      ),
    ),
  );
  if (existing) root.append(...childExtras(existing, all.length));
  return root;
}

function childExtras(c: ChildProfile, count: number): HTMLElement[] {
  const pinInput = h("input", {
    type: "password",
    inputmode: "numeric",
    placeholder: "Player PIN (4 to 8 digits)",
    maxlength: "8",
  });
  const items: (HTMLElement | false)[] = [
    h("h3", {}, "Player PIN"),
    h(
      "p",
      { class: "muted" },
      `With a player PIN, ${c.name} can choose themselves from kid mode. Without one, only you can hand the device over.`,
    ),
    h(
      "div",
      { class: "row" },
      pinInput,
      h(
        "button",
        {
          onclick: async () => {
            if (await ask("children.setPin", { id: c.id, pin: pinInput.value })) {
              toast("Player PIN saved.", true);
              void go("child");
            }
          },
        },
        c.hasPlayerPin ? "Change PIN" : "Set PIN",
      ),
      c.hasPlayerPin &&
        h(
          "button",
          {
            onclick: async () => {
              if (await ask("children.setPin", { id: c.id, pin: null })) void go("child");
            },
          },
          "Remove PIN",
        ),
    ),
    h("h3", {}, "Their things"),
    h(
      "div",
      { class: "row" },
      h("button", { onclick: () => void go("approvals") }, "Approved lists"),
      h("button", { onclick: () => void go("activity") }, "Activity"),
    ),
    count > 1 &&
      h(
        "div",
        { class: "row" },
        h(
          "button",
          {
            class: "danger",
            onclick: async () => {
              if (
                confirm(`Remove ${c.name} and everything of theirs (games, saves, lists)?`) &&
                (await ask("children.remove", { id: c.id }))
              )
                void go("children");
            },
          },
          `Remove ${c.name}`,
        ),
      ),
  ];
  return items.filter((x): x is HTMLElement => x !== false);
}

/** Kid mode: choose who is playing. A child with a player PIN needs it; others need a grown-up. */
async function whoScreen(): Promise<HTMLElement> {
  const out = await ask("children.pick");
  const root = h("div");
  if (!out) return root;
  const pick = (c: (typeof out.children)[number]) => {
    let entered = "";
    const dots = h("div", { class: "dots" });
    const show = () => (dots.textContent = "•".repeat(entered.length));
    const submit = async () => {
      const done = await ask("child.switch", { id: c.id, pin: entered });
      entered = "";
      show();
      if (done) await go("home");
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
    root.replaceChildren(
      h("h2", {}, c.name),
      h("p", { class: "muted" }, `Enter ${c.name}'s own PIN.`),
      dots,
      pad,
      h("button", { onclick: () => void go("who") }, "Not me"),
    );
    (root.querySelector(".keypad button") as HTMLElement | null)?.focus();
  };
  const grid = h("div", { class: "grid" });
  root.append(h("p", { class: "muted" }, "Pick your name. You need your own PIN."), grid);
  for (const c of out.children)
    grid.append(
      h(
        "button",
        {
          class: "tile",
          disabled: c.current || !c.canPick,
          onclick: () => pick(c),
        },
        h("span", { class: "who" }, dot(c.colour), c.name),
        h(
          "small",
          {},
          c.current ? "Playing now" : c.canPick ? "Tap, then your PIN" : "A grown-up hands over",
        ),
      ),
    );
  return root;
}
