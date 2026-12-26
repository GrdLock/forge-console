/**
 * The "Add games" screen (session 20), adults only: pick where from (the microSD card or the home
 * PC), pick what, watch it come in, and see how it went. A picks, B goes back, Start adds what is
 * picked. Kid mode has no way here (no tile, and the shell refuses every request it makes).
 */
import type {
  ImportItem,
  ImportPick,
  ImportResult,
  ImportSource,
  ImportSources,
  ImportStatus,
} from "../src/protocol.ts";
import { importCounts, importState, importSummary, sizeWords } from "../src/ui-logic.ts";
import type { Ask } from "./children.ts";
import { h, hideToast, toast } from "./dom.ts";

export interface ImportDeps {
  readonly ask: Ask;
  /** Draw this screen again. */
  readonly redraw: () => Promise<void>;
  readonly go: (screen: "approvals" | "homepc") => Promise<void>;
}

export interface ImportScreen {
  screen(): Promise<HTMLElement>;
  /** B: true when it moved within this screen. */
  back(): boolean;
  /** Start: add what is picked. False where there is nothing to add, so Start means the menu. */
  start(): boolean;
  /** Leaving for another screen. */
  leave(): void;
}

type View = "source" | "list" | "progress" | "result";

export function createImportScreen({ ask, redraw, go }: ImportDeps): ImportScreen {
  let view: View = "source";
  let source: ImportSource = "card";
  let items: ImportItem[] = [];
  /** What is picked, and the console chosen for it where the content couldn't say. */
  let picked = new Map<string, string | undefined>();
  /** The row whose console is being chosen. */
  let choosing: string | undefined;
  let status: ImportStatus | undefined;
  let sent: ImportPick[] = [];
  let timer: number | undefined;
  /** Counts visits, so nothing from a screen that was left acts later. */
  let visit = 0;

  const stopTimer = () => {
    clearInterval(timer);
    timer = undefined;
  };

  async function look(from: ImportSource): Promise<void> {
    toast(from === "card" ? "Looking at the card…" : "Asking the PC…", true);
    const out = await ask("import.scan", { source: from });
    if (!out) return;
    hideToast();
    source = from;
    items = out.items;
    picked = new Map(items.filter((i) => i.state === "new").map((i) => [i.key, i.system?.id]));
    choosing = undefined;
    view = "list";
    await redraw();
  }

  async function add(picks: ImportPick[]): Promise<void> {
    if (picks.length === 0) return toast("Pick something first.");
    const out = await ask("import.start", { source, picks });
    if (!out) return;
    sent = picks;
    status = out;
    view = "progress";
    await redraw();
  }

  const picks = (): ImportPick[] =>
    [...picked].map(([key, system]) => ({ key, ...(system ? { system } : {}) }));

  // ---- where from ----

  function card(label: string, note: string, key: string, on: () => void, off = false) {
    return h(
      "button",
      { class: `tile imsource ${off ? "off" : ""}`, "data-key": key, onclick: on },
      label,
      h("small", {}, note),
    );
  }

  function sourceView(sources: ImportSources): HTMLElement {
    const home = sources.home;
    return h(
      "div",
      { class: "imsources" },
      h("p", { class: "muted" }, "Bring in games and ROMs you already have. Where are they?"),
      h(
        "div",
        { class: "imrow" },
        card(
          "microSD card",
          sources.card.present ? "Card in" : "No card",
          "im-card",
          () =>
            sources.card.present ? void look("card") : toast("Put a card in the side slot first."),
          !sources.card.present,
        ),
        card(
          "Home PC",
          !home.paired
            ? "Pair a home PC"
            : `${home.name ?? "PC"} · ${home.reachable ? "Ready" : "Not reachable"}`,
          "im-home",
          () => (home.paired ? void look("home") : void go("homepc")),
          home.paired && !home.reachable,
        ),
      ),
      h(
        "p",
        { class: "muted" },
        "On the PC, add files on Forge Home's Send page. Nothing added here shows in kid mode until you approve it.",
      ),
    );
  }

  // ---- what ----

  function row(item: ImportItem): HTMLElement {
    const on = picked.has(item.key);
    const console =
      item.choose?.find((c) => c.id === picked.get(item.key))?.name ?? item.system?.name;
    const kind =
      console ?? { game: "Forge game", zip: "Zip", rom: "", set: "", file: "" }[item.kind];
    const press = () => {
      if (item.state === "no") return toast(item.note ?? "This one can't be added.");
      if (item.state === "choose" && !on) choosing = item.key;
      else if (on) picked.delete(item.key);
      else picked.set(item.key, item.system?.id);
      void redraw();
    };
    const line = h(
      "button",
      {
        class: `imitem ${on ? "on" : ""} ${item.state === "no" ? "no" : ""}`,
        "data-key": `im-${item.key}`,
        "aria-pressed": String(on),
        onclick: press,
      },
      h("span", { class: "tick" }, on ? "✓" : ""),
      h("span", { class: "grow name" }, item.name),
      h("span", { class: "muted" }, [kind, sizeWords(item.size)].filter(Boolean).join(" · ")),
      h("span", { class: `badge ${item.state === "new" ? "ok" : ""}` }, importState(item, on)),
    );
    if (choosing !== item.key) return line;
    const choose = (system: string | undefined) => {
      if (system) picked.set(item.key, system);
      choosing = undefined;
      void redraw();
    };
    return h(
      "div",
      {},
      line,
      h(
        "div",
        { class: "imchoose" },
        h("strong", {}, "Which console is it for?"),
        ...(item.choose ?? []).map((c) =>
          h("button", { "data-key": `im-c-${c.id}`, onclick: () => choose(c.id) }, c.name),
        ),
        h("button", { onclick: () => choose(undefined) }, "Leave it out"),
      ),
    );
  }

  function listView(): HTMLElement {
    const from = source === "card" ? "on the card" : "on the PC";
    if (items.length === 0)
      return h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "grow" },
          h("strong", {}, `No games ${from}`),
          h(
            "div",
            { class: "muted" },
            source === "card"
              ? "Forge looks for ROM files, disc sets, zips and Forge games."
              : "Add files on Forge Home's Send page, then look again.",
          ),
        ),
        h("button", { onclick: () => void look(source) }, "Look again"),
      );
    return h(
      "div",
      { class: "imlist" },
      h(
        "div",
        { class: "imbar" },
        h(
          "span",
          { class: "grow muted" },
          `${items.length} ${items.length === 1 ? "file" : "files"} ${from} · ${picked.size} picked`,
        ),
        h("span", { class: "keyhint" }, h("span", { class: "k" }, "A"), "Pick"),
        h(
          "button",
          {
            class: "primary",
            "data-key": "im-add",
            disabled: picked.size === 0,
            onclick: () => void add(picks()),
          },
          picked.size ? `Add ${picked.size} (Start)` : "Pick something",
        ),
      ),
      ...items.map(row),
    );
  }

  // ---- coming in ----

  function progressView(): HTMLElement {
    const name = h("strong", {}, "");
    const count = h("span", { class: "muted" }, "");
    const file = h("i", {});
    const all = h("i", {});
    const show = (s: ImportStatus) => {
      const part = s.current ? s.current.done / Math.max(1, s.current.total) : 0;
      name.textContent = s.current?.name ?? "Getting ready…";
      count.textContent = `${Math.min(s.finished + 1, s.total)} of ${s.total}`;
      file.style.width = `${Math.round(part * 100)}%`;
      all.style.width = `${Math.round(((s.finished + part) / Math.max(1, s.total)) * 100)}%`;
    };
    if (status) show(status);
    timer = window.setInterval(async () => {
      const mine = visit;
      const s = await ask("import.status");
      if (!s || mine !== visit) return;
      status = s;
      if (s.running) return show(s);
      stopTimer();
      view = "result";
      await redraw();
    }, 300);
    return h(
      "div",
      { class: "improgress card" },
      h(
        "div",
        { class: "grow" },
        name,
        h("div", { class: "imtrack" }, file),
        h("div", { class: "row" }, h("span", { class: "grow muted" }, "All of it"), count),
        h("div", { class: "imtrack all" }, all),
        h(
          "div",
          { class: "muted" },
          source === "card" ? "Leave the card in." : "Stay near your Wi-Fi.",
        ),
      ),
      h(
        "button",
        { class: "danger", "data-key": "im-stop", onclick: () => void ask("import.cancel") },
        "Stop",
      ),
    );
  }

  // ---- how it went ----

  /** The pick a result came from (a zip's entries share the zip's). */
  const pickOf = (r: ImportResult) =>
    sent.find((p) => r.key === p.key || r.key.startsWith(`${p.key}!`));

  function resultView(): HTMLElement {
    const results = status?.results ?? [];
    const counts = importCounts(results);
    return h(
      "div",
      { class: "imresult" },
      h("h2", {}, importSummary(results)),
      counts.added > 0 &&
        h(
          "p",
          { class: "muted" },
          "They are not in kid mode until you approve them for each child.",
        ),
      h(
        "div",
        { class: "row" },
        counts.added > 0 &&
          h(
            "button",
            { class: "primary", "data-key": "im-approve", onclick: () => void go("approvals") },
            "Approved lists",
          ),
        h(
          "button",
          {
            "data-key": "im-more",
            onclick: () => {
              view = "source";
              void redraw();
            },
          },
          "Add more",
        ),
      ),
      ...results.map((r) =>
        h(
          "div",
          { class: "card" },
          h(
            "div",
            { class: "grow" },
            h("div", {}, r.name),
            r.note && h("small", { class: "muted" }, r.note),
          ),
          r.state === "choose"
            ? h(
                "div",
                { class: "row" },
                ...(r.choose ?? []).map((c) =>
                  h(
                    "button",
                    {
                      onclick: () => {
                        const pick = pickOf(r);
                        if (pick) void add([{ key: pick.key, system: c.id }]);
                      },
                    },
                    c.name,
                  ),
                ),
              )
            : h(
                "span",
                { class: `badge ${r.state === "added" ? "ok" : ""}` },
                { added: "Added", here: "Already here", failed: "Not added", stopped: "Stopped" }[
                  r.state
                ],
              ),
        ),
      ),
    );
  }

  return {
    async screen() {
      stopTimer();
      const mine = ++visit;
      // an import that is still going (B left it running) is what there is to see
      const now = await ask("import.status");
      if (now?.running) {
        status = now;
        view = "progress";
      } else if (view === "progress" && now) {
        status = now;
        view = "result";
      }
      if (view === "list") return listView();
      if (view === "progress") return progressView();
      if (view === "result") return resultView();
      const sources = await ask("import.sources");
      if (!sources || mine !== visit) return h("div", {});
      // a card can be put in while this is up
      let had = sources.card.present;
      timer = window.setInterval(async () => {
        const next = await ask("import.sources");
        if (mine !== visit || !next || next.card.present === had) return;
        had = next.card.present;
        await redraw();
      }, 4000);
      return sourceView(sources);
    },
    back() {
      if (choosing) {
        choosing = undefined;
      } else if (view === "list" || view === "result") view = "source";
      else return false;
      void redraw();
      return true;
    },
    start() {
      if (view !== "list" || picked.size === 0) return false;
      void add(picks());
      return true;
    },
    leave() {
      visit++;
      stopTimer();
    },
  };
}
