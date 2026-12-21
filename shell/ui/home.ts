/**
 * The home (session 17b), from the owner's Main mockup: a top bar (player, logo, Wi-Fi, battery,
 * clock), shelf tabs, a 3D carousel of covers over a perspective floor, the chosen game's title and
 * meta line, and the button hints.
 *
 * Motion is transforms only: moving the choice changes each tile's `transform` and one class, and
 * slides the row with one `translateX`. Nothing is redrawn and no script runs per frame.
 * Tiles far from the choice are empty frames until they come near, so a shelf of 100 is as light as 5.
 */
import type { BuildView, GameSummary, RomSummary, ShellState } from "../src/protocol.ts";
import type { DeviceStatus } from "../src/bridge.ts";
import {
  type ShelfTab,
  TAB_NAMES,
  TILE,
  TILE_GAP,
  badgeText,
  cardActions,
  coverFor,
  gameMeta,
  moveChoice,
  nextTab,
  poseOf,
  poseTransform,
  rowOffset,
  shelfTabs,
  stepOf,
} from "../src/ui-logic.ts";
import { coverSvg, padSvg } from "./cover.ts";
import { h } from "./dom.ts";

export interface HomeDeps {
  readonly state: () => ShellState;
  readonly builds: () => readonly BuildView[];
  readonly device: () => DeviceStatus | undefined;
  readonly games: () => Promise<{
    games: GameSummary[];
    roms: RomSummary[];
    waiting: number;
    cover: (id: string) => Promise<string | null>;
  }>;
  readonly go: (screen: string) => void | Promise<void>;
  readonly play: (g: GameSummary) => void;
  readonly playRetro: (r: RomSummary) => void;
  readonly change: (g: GameSummary) => void;
  readonly remove: (g: GameSummary) => void;
  readonly handOver: () => void;
  readonly openBuild: (b: BuildView) => void;
  /** A finished build's game was opened: the NEW mark goes. */
  readonly seen: (b: BuildView) => void;
  readonly toast: (message: string) => void;
  /** An inline SVG string as an element (the brand marks). */
  readonly svg: (markup: string, cls: string) => HTMLElement;
  readonly wordmark: string;
  readonly mark: string;
  readonly badge: () => HTMLElement | undefined;
}

interface Item {
  readonly key: string;
  readonly title: string;
  readonly tag: string;
  readonly meta: string;
  readonly art: () => string;
  readonly picture?: string | null;
  readonly ribbon?: string;
  readonly make?: boolean;
  readonly progress?: number;
  readonly hint: { change: boolean; remove: boolean };
  readonly onA: () => void;
  readonly onChange?: () => void;
  readonly onRemove?: () => void;
  /** Wanted: the game's own picture, asked for when the tile comes near. */
  readonly pictureOf?: () => Promise<string | null>;
}

const MIC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
const ICONS = {
  album: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="m21 16-5-5-8 8"/></svg>`,
  retro: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r="1"/><circle cx="18" cy="13.5" r="1"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>`,
  wifi: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>`,
};

/** What the home remembers between redraws: the tab and which tile was chosen. */
const memory: { tab: ShelfTab; key: string } = { tab: "games", key: "" };

export function createHome(d: HomeDeps) {
  const pictures = new Map<string, string | null>();

  /** The top bar: who is playing, the logo, Wi-Fi, battery and clock. */
  function header(): HTMLElement {
    const s = d.state();
    const kid = s.mode === "kid";
    const name = kid ? s.child.name : "Adult";
    const dev = d.device();
    const clock = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const level = dev ? Math.max(0, Math.min(100, Math.round(dev.battery.percent))) : undefined;
    return h(
      "header",
      { class: "bar3d" },
      h(
        "div",
        { class: "player" },
        h("div", { class: `avatar ${kid ? s.child.colour : ""}` }, name.charAt(0).toUpperCase()),
        h(
          "div",
          { class: "who2" },
          h("span", { class: "nm" }, name),
          h("span", { class: "md" }, kid ? "Kid mode" : "Adult mode"),
        ),
      ),
      d.svg(d.wordmark, "logo wordmark center"),
      h(
        "div",
        { class: "status" },
        d.badge(),
        kid && h("span", { class: "left" }, `${s.time.remainingMinutes} min left`),
        dev?.wifi.connected !== false && d.svg(ICONS.wifi, "ico"),
        level !== undefined &&
          h(
            "span",
            { class: "bat" },
            h("span", { class: "cell" }, h("span", { style: `width:${level}%` })),
            `${level}%`,
          ),
        h("span", { class: "clock", id: "clock" }, clock),
      ),
    );
  }

  async function build(): Promise<HTMLElement> {
    const s = d.state();
    const kid = s.mode === "kid";
    const tabs = shelfTabs(s.mode);
    if (!tabs.includes(memory.tab)) memory.tab = "games";
    const { games, roms, waiting, cover } = await d.games();
    const going = d
      .builds()
      .filter((b) => ["queued", "running", "held", "needs-approval"].includes(b.state));
    const fresh = new Map(
      d
        .builds()
        .filter((b) => b.state === "ready" && b.gameId)
        .map((b) => [b.gameId!, b] as const),
    );

    const gameItem = (g: GameSummary): Item => {
      const can = cardActions(g, s.mode);
      const isNew = fresh.has(g.id);
      const spec = coverFor(g);
      return {
        key: g.id,
        title: g.title,
        tag: spec.dim,
        meta: gameMeta(g, isNew),
        art: () => coverSvg(spec),
        ...(pictures.has(g.id) ? { picture: pictures.get(g.id)! } : {}),
        pictureOf: async () => {
          const url = await cover(g.id);
          pictures.set(g.id, url);
          return url;
        },
        ribbon: isNew ? "NEW" : g.approved && s.mode === "adult" ? "Kids can play" : "",
        hint: can,
        onA: () => {
          if (isNew) d.seen(fresh.get(g.id)!);
          d.play(g);
        },
        onChange: can.change ? () => d.change(g) : undefined,
        onRemove: can.remove ? () => d.remove(g) : undefined,
      } as Item;
    };
    const romItem = (r: RomSummary): Item => ({
      key: r.id,
      title: r.title,
      tag: r.systemName.toUpperCase().slice(0, 6),
      meta: [
        r.systemName,
        s.mode === "adult" && r.approved ? "approved for kids" : "",
        r.playable ? "" : "can't play yet",
      ]
        .filter(Boolean)
        .join(" · "),
      art: () =>
        padSvg(Math.abs([...r.system].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 360),
      hint: { change: false, remove: false },
      onA: () =>
        r.playable ? d.playRetro(r) : d.toast("This game can't play on this device yet."),
    });
    const buildItem = (b: BuildView): Item => ({
      key: `build-${b.id}`,
      title: b.title,
      tag: "NEW",
      meta: b.state === "held" ? "waiting for a grown-up" : `being made · ${badgeText(b)}`,
      art: () => coverSvg(coverFor({ title: b.title, dimension: "2d", family: "custom" })),
      progress: Math.max(0, stepOf(b) + 1) * 25,
      hint: { change: false, remove: false },
      onA: () => d.openBuild(b),
    });
    const make: Item = {
      key: "make",
      title: "Make a game",
      tag: "",
      meta: "Describe any game, 2D or 3D, and Forge builds it",
      art: () => "",
      make: true,
      hint: { change: false, remove: false },
      onA: () => void d.go("make"),
    };

    const items: Item[] =
      memory.tab === "games"
        ? [make, ...going.map(buildItem), ...games.map(gameItem)]
        : memory.tab === "retro"
          ? roms.map(romItem)
          : [
              ...games.filter((g) => g.approved).map(gameItem),
              ...roms.filter((r) => r.approved).map(romItem),
            ];

    let sel = Math.max(
      0,
      items.findIndex((i) => i.key === memory.key),
    );
    if (memory.key === "" || !items.some((i) => i.key === memory.key))
      sel = memory.tab === "games" && items.length > 1 ? 1 : 0;

    // --- tabs -------------------------------------------------------------------------------
    const tabEls = tabs.map((t) =>
      h(
        "button",
        {
          class: `tab ${t === memory.tab ? "on" : ""}`,
          "data-key": `tab-${t}`,
          onclick: () => switchTab(t),
        },
        TAB_NAMES[t],
      ),
    );

    // --- the carousel -----------------------------------------------------------------------
    const slots: HTMLElement[] = [];
    const fill = (it: Item, slot: HTMLElement, near: boolean) => {
      const tile = slot.firstElementChild as HTMLElement;
      if (!near || tile.dataset.filled) return;
      tile.dataset.filled = "1";
      if (it.make) return;
      const art = h("div", { class: "pic" });
      art.innerHTML = it.art();
      tile.prepend(art);
      const refl = slot.querySelector<HTMLElement>(".refl")!;
      refl.innerHTML = "";
      const copy = art.cloneNode(true) as HTMLElement;
      refl.append(copy);
      const put = (url: string | null) => {
        if (!url) return;
        for (const host of [art, copy]) {
          host.innerHTML = "";
          const img = h("img", { src: url, alt: "", draggable: "false" });
          host.append(img);
        }
      };
      if (it.picture) put(it.picture);
      else if (it.pictureOf && !pictures.has(it.key)) void it.pictureOf().then(put);
    };
    const row = h("div", { class: "row3d" });
    items.forEach((it, i) => {
      const slot = h("div", { class: "slot" });
      const tile = h(
        "button",
        {
          class: `tile3d${it.make ? " make" : ""}`,
          "data-key": it.key,
          "data-i": String(i),
          "aria-label": it.title,
          onclick: () => it.onA(),
        },
        it.make &&
          h(
            "span",
            { class: "makeinner" },
            d.svg(MIC, "micbtn"),
            h("span", { class: "mt" }, "Make a game"),
            h("span", { class: "ms" }, "Hold Talk and tell me"),
          ),
        !it.make && it.tag && h("span", { class: "dim" }, it.tag),
        it.ribbon && h("span", { class: "ribbon" }, it.ribbon),
        !it.make && h("span", { class: "ttl" }, it.title),
        it.progress !== undefined &&
          h("span", { class: "prog" }, h("span", { style: `width:${it.progress}%` })),
      );
      slot.append(tile, h("div", { class: "refl" }));
      slots.push(slot);
      row.append(slot);
    });
    const stage = h("div", { class: "stage3d" }, row);

    const selTitle = h("span", { class: "seltitle" });
    const selMeta = h("span", { class: "selmeta" });
    const empty = h(
      "p",
      { class: "emptyshelf muted" },
      memory.tab === "retro"
        ? kid
          ? "No retro games yet. Ask a grown-up to approve some."
          : "No retro games found. Put game files in the roms folder, in a folder for each console."
        : "Nothing here yet.",
    );

    let focusedByKeys = false;
    const apply = (next: number, focus: boolean) => {
      sel = next;
      items.forEach((it, i) => {
        const p = poseOf(i, sel);
        const slot = slots[i]!;
        fill(it, slot, p.near);
        slot.style.transform = poseTransform(p);
        slot.classList.toggle("selected", p.selected);
        slot.classList.toggle("reflect", p.reflect);
      });
      row.style.transform = `translateX(${-rowOffset(sel)}px)`;
      const it = items[sel];
      selTitle.textContent = it?.title ?? "";
      selMeta.textContent = it?.meta ?? "";
      if (it) memory.key = it.key;
      hints(it);
      if (focus) {
        focusedByKeys = true;
        (slots[sel]?.firstElementChild as HTMLElement | undefined)?.focus({ preventScroll: true });
        focusedByKeys = false;
      }
    };

    // left and right turn the carousel; up and down leave it (to the tabs and the keys below)
    stage.addEventListener("forge-move", (e) => {
      const { dx } = (e as CustomEvent<{ dx: number; dy: number }>).detail;
      if (dx === 0) return;
      e.preventDefault();
      apply(moveChoice(sel, dx > 0 ? 1 : -1, items.length), true);
    });
    stage.addEventListener("focusin", (e) => {
      if (focusedByKeys) return;
      const t = (e.target as HTMLElement).closest<HTMLElement>(".tile3d");
      if (t) apply(Number(t.dataset.i), false);
    });
    // Y changes the game, X deletes it (a grown-up only): the buttons the mockup's hints show
    stage.addEventListener("forge-y", () => {
      const it = items[sel];
      if (it?.onChange) it.onChange();
      else if (it && !it.make) d.toast("This game can't be changed.");
    });
    stage.addEventListener("forge-x", () => items[sel]?.onRemove?.());

    // --- the keys and hints under it ----------------------------------------------------------
    const hintBar = h("div", { class: "hintbar" });
    const hints = (it: Item | undefined) => {
      const k = (key: string, text: string, talk = false) =>
        h(
          "span",
          { class: "keyhint" },
          h("span", { class: `k${talk ? " talk" : ""}` }, talk ? d.svg(MIC, "") : key),
          text,
        );
      hintBar.replaceChildren(
        k("A", it?.make ? "Make a game" : it ? "Play" : "Back"),
        ...(it?.hint.change ? [k("Y", "Change it")] : []),
        ...(it?.hint.remove ? [k("X", "Delete")] : []),
        k("", "Hold to talk", true),
      );
    };
    const round = (label: string, icon: string, on: () => void) =>
      h(
        "button",
        { class: "roundkey", "aria-label": label, title: label, onclick: on },
        d.svg(icon, ""),
      );
    const keys = h(
      "div",
      { class: "roundkeys" },
      round("My drawings", ICONS.album, () => void d.go("drawings")),
      round("Retro games", ICONS.retro, () => switchTab("retro")),
      round(kid ? "Grown-up" : "Hand over to a child", ICONS.lock, () =>
        kid ? void d.go("pin") : d.handOver(),
      ),
      round(kid ? "Menu" : "Settings", ICONS.settings, () => void d.go(kid ? "menu" : "settings")),
    );

    function switchTab(t: ShelfTab): void {
      if (t === memory.tab) return;
      memory.tab = t;
      memory.key = "";
      void d.go("home");
    }

    const root = h(
      "div",
      { class: "home3d" },
      h("nav", { class: "tabs", "aria-label": "Shelves" }, ...tabEls),
      items.length ? stage : empty,
      h("div", { class: "selline" }, selTitle, selMeta),
      waiting > 0 &&
        h(
          "button",
          { class: "pill waitpill", onclick: () => void d.go("builds") },
          `${waiting === 1 ? "A kid's game is" : `${waiting} kids' games are`} waiting for you`,
        ),
      !kid &&
        !s.pinSet &&
        h(
          "div",
          { class: "pinnote" },
          "Set a PIN in Settings first, so only you can leave kid mode.",
        ),
      h("div", { class: "bottom3d" }, keys, hintBar),
    );
    root.addEventListener("forge-tab", (e) => {
      const by = (e as CustomEvent<{ by: 1 | -1 }>).detail.by;
      switchTab(nextTab(tabs, memory.tab, by));
    });
    apply(sel, false);
    // the keys L and R reach the home from anywhere on it
    (root as HTMLElement & { initialFocus?: () => HTMLElement | undefined }).initialFocus = () =>
      (slots[sel]?.firstElementChild as HTMLElement | undefined) ??
      (root.querySelector(".tab.on") as HTMLElement | null) ??
      undefined;
    return root;
  }

  return { header, build, tileSize: TILE + TILE_GAP };
}
