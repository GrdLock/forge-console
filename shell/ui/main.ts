/**
 * The launcher: home, make, my games, play, PIN, settings, approvals, AI accounts and activity.
 * It never holds data of its own. Everything comes from shell main through the typed client,
 * and the mode shown is whatever the shell says it is.
 */
import {
  APPROVAL_KINDS,
  type AccountsView,
  type ApprovalKind,
  type GameSummary,
  type KeyProvider,
  type RequestType,
  type DataOf,
  type RequestOf,
  type Response,
  type Settings,
  type ShellState,
  createClient,
} from "../src/protocol.ts";
import { h, toast } from "./dom.ts";
import { startNavigation } from "./nav.ts";

const rpc = createClient(async (req) => {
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
  | "refine"
  | "play"
  | "pin"
  | "settings"
  | "approvals"
  | "accounts"
  | "activity";

let state: ShellState;
let screen: Screen = "home";
let context: {
  game?: GameSummary | undefined;
  playId?: string | undefined;
  plan?: { planId: string; title: string; summary: string } | undefined;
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
  refine: "Change your game",
  play: "Playing",
  pin: "Grown-up PIN",
  settings: "Settings",
  approvals: "Approved lists",
  accounts: "AI accounts",
  activity: "Activity",
};

function back(): void {
  if (screen === "play") return void stopPlay();
  if (screen !== "home")
    void go(screen === "refine" ? "games" : screen === "approvals" ? "settings" : "home");
}

async function render(): Promise<void> {
  const body = await build();
  const kid = state.mode === "kid";
  const time = state.time;
  app.replaceChildren(
    h(
      "header",
      {},
      screen !== "home" && h("button", { onclick: back }, "← Back"),
      h("h1", {}, TITLES[screen]),
      kid && h("span", { class: "badge" }, `${time.remainingMinutes} min left today`),
      h("span", { class: `badge ${state.mode}` }, kid ? "Kid mode" : "Adult mode"),
    ),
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
  }
}

const tile = (label: string, hint: string, to: Screen) =>
  h("button", { class: "tile", onclick: () => void go(to) }, label, h("small", {}, hint));

function home(): HTMLElement {
  const kid = state.mode === "kid";
  const tiles = [
    tile("Make a game", "Say or type what you want", "make"),
    tile("My games", "Play and change your games", "games"),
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
    h("div", { class: "grid" }, ...tiles),
  );
}

function make(): HTMLElement {
  const root = h("div");
  const input = h("input", {
    placeholder: "A cat who jumps on clouds and collects fish",
    maxlength: "500",
  });
  const status = h("p", { class: "muted" });
  const plan = context.plan;

  const askPlan = async () => {
    const request = input.value.trim();
    if (!request) return;
    status.textContent = "Thinking up a plan…";
    const p = await ask("make.plan", { request });
    status.textContent = "";
    if (p) {
      context.plan = p;
      await render();
    }
  };
  const buildIt = async () => {
    if (!plan) return;
    status.textContent = "Building your game…";
    const out = await ask("make.build", { planId: plan.planId });
    status.textContent = "";
    if (out) {
      context.plan = undefined;
      toast(`${out.game.title} is ready!`, true);
      await go("games");
    }
  };

  if (plan) {
    root.append(
      h("h2", {}, plan.title),
      h("p", {}, plan.summary),
      h(
        "div",
        { class: "row" },
        h("button", { class: "primary", onclick: () => void buildIt() }, "Build it"),
        h(
          "button",
          { onclick: () => ((context.plan = undefined), void render()) },
          "Try something else",
        ),
      ),
      status,
    );
  } else {
    input.addEventListener("keydown", (e) => e.key === "Enter" && void askPlan());
    root.append(
      h("p", { class: "muted" }, "Describe the game you want."),
      input,
      h(
        "div",
        { class: "row" },
        h("button", { class: "primary", onclick: () => void askPlan() }, "Plan it"),
      ),
      status,
    );
  }
  return root;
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
    const out = await ask("game.refine", { id: game.id, request });
    status.textContent = "";
    if (out) {
      toast("Done! You can undo it any time.", true);
      await go("games");
    }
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
  context = { ...context, playId: out.playId, game: g };
  await go("play");
}

async function stopPlay(): Promise<void> {
  if (context.playId) await rpc("play.stop", { playId: context.playId });
  context.playId = undefined;
  await go("games");
}

function play(): HTMLElement {
  const game = context.game;
  const playId = context.playId;
  if (!game || !playId) return h("p", {}, "Nothing is running.");
  // Check in regularly: this keeps kid play time counted and stops play at the limit.
  poller = window.setInterval(async () => {
    const r = await rpc("play.check", { playId });
    if (r.ok && !r.data.allowed) {
      context.playId = undefined;
      toast("Time's up for today!");
      void go("home");
    } else if (!r.ok) {
      void go("home");
    } else {
      const badge = document.querySelector("header .badge");
      if (state.mode === "kid" && badge)
        badge.textContent = `${r.data.time.remainingMinutes} min left today`;
    }
  }, 5000);
  return h(
    "div",
    {},
    h("h2", {}, game.title),
    h(
      "p",
      { class: "muted" },
      "The game window opens here once the simulator hosts games (Phase 0, session 6). Time still counts.",
    ),
    h("button", { class: "primary", onclick: () => void stopPlay() }, "Stop playing"),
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
    }
  };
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
  for (const kind of APPROVAL_KINDS) {
    const got = await ask("approvals.get", { kind });
    if (!got) continue;
    root.append(h("h3", {}, kinds[kind]));
    for (const id of got.ids) {
      root.append(
        h(
          "div",
          { class: "card" },
          h("div", { class: "grow" }, id),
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
    if (kind !== "games") {
      const input = h("input", {
        placeholder: kind === "roms" ? "game file name" : "com.example.app",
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

startNavigation(back);
await go("home");
