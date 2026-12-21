/**
 * The children screens (session 18): the list, one child's levels and PIN, hand-over to a child,
 * and kid mode's "Who's playing?". The launcher (main.ts) hands in what they need.
 */
import {
  CHILD_COLOURS,
  type ChildColour,
  type ChildInput,
  type ChildProfile,
  type DataOf,
  MAX_CHILD_NAME,
  MAX_CHILDREN,
  type RequestOf,
  type RequestType,
} from "../src/protocol.ts";
import { canRaise, levelWords, limitText, presetFor, stepLevel } from "../src/ui-logic.ts";
import { AXES, AXIS_NAMES, HARD_MAX, PRESETS, STRICT } from "@forge/game-lib/content";
import { h, toast } from "./dom.ts";

export type Ask = <T extends RequestType>(
  type: T,
  fields?: Omit<RequestOf<T>, "type">,
) => Promise<DataOf<T> | undefined>;

export interface ChildrenDeps {
  readonly ask: Ask;
  /** Show another screen. */
  readonly go: (
    screen: "home" | "children" | "child" | "handover" | "who" | "approvals" | "activity",
  ) => Promise<void>;
  /** The child an adult is looking at; none means a new one. */
  readonly getViewChild: () => string | undefined;
  readonly setViewChild: (id: string | undefined) => void;
}

export interface ChildrenScreens {
  handOver(childId: string | undefined): Promise<void>;
  childrenList(): Promise<HTMLElement>;
  handoverScreen(): Promise<HTMLElement>;
  childScreen(): Promise<HTMLElement>;
  whoScreen(): Promise<HTMLElement>;
}

export function createChildren({
  ask,
  go,
  getViewChild,
  setViewChild,
}: ChildrenDeps): ChildrenScreens {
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
          h("button", { onclick: () => (setViewChild(c.id), void go("child")) }, "Change"),
          h("button", { class: "primary", onclick: () => void handOver(c.id) }, "Hand over"),
        ),
      );
    }
    if (out.children.length < MAX_CHILDREN)
      root.append(
        h(
          "button",
          { class: "primary", onclick: () => (setViewChild(undefined), void go("child")) },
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
    const viewChild = getViewChild();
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
              onclick: () => (
                (draft = { ...draft, preset: p.id, levels: p.levels }),
                paintLevels()
              ),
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

  return { handOver, childrenList, handoverScreen, childScreen, whoScreen };
}
