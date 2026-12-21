/**
 * Making a game, before it is built (session 17b, the Create and Ask mockups): what kind of game
 * (2D or 3D, a genre chip), a look, the idea, the few questions and the plan, all in the
 * launcher's new style. The pick is only ever ids: the shell checks it for the mode and the child,
 * the AI service is told it, and the AI never chooses these on its own.
 */
import {
  type BuildProfile,
  type DataOf,
  type RequestOf,
  type RequestType,
} from "../src/protocol.ts";
import { STYLE_CHOICES, typesFor } from "../src/game-types.ts";
import { minutesText, planAdvice } from "../src/ui-logic.ts";
import { faceSvg } from "./cover.ts";
import { h, hideToast, toast } from "./dom.ts";
import { type Hint, hintRow } from "./hints.ts";

type Ask = <T extends RequestType>(
  type: T,
  fields?: Omit<RequestOf<T>, "type">,
) => Promise<DataOf<T> | undefined>;

export type Plan = DataOf<"make.design"> & { designId: string };

export type Making = {
  request: string;
  /** What was chosen first: a kind of game (an id) and a look (an id). */
  pick?: { type: string; style: string } | undefined;
  questions?: { question: string; options: string[] }[];
  answers: { question: string; answer: string }[];
  plan?: Plan | undefined;
  /** True while the design is being thought up in the background. */
  designing?: boolean;
  /** An adult's pick for this game (the settings' profile when none). */
  profile?: BuildProfile;
};

export interface CreateDeps {
  readonly ask: Ask;
  readonly isAdult: () => boolean;
  readonly bridge: boolean;
  readonly getMaking: () => Making | undefined;
  readonly setMaking: (m: Making | undefined) => void;
  readonly hasHero: () => boolean;
  readonly heroLine: () => HTMLElement;
  readonly heroId: () => string | undefined;
  readonly drawHero: () => void;
  readonly go: (to: "make" | "settings") => Promise<void>;
  /** B: one step back, or out of the flow when there is none. */
  readonly back: () => void;
  /** The line under the plan in kid mode (worded to the child's levels); none for adults. */
  readonly tip: () => Promise<string>;
  readonly render: () => Promise<void>;
  readonly startBuild: (anyway?: boolean) => Promise<void>;
  readonly svg: (markup: string, cls: string) => HTMLElement;
  readonly onScreen: () => boolean;
}

/** The steps before the questions; remembered while the player moves between them. */
interface Flow {
  step: "type" | "style" | "idea";
  dim: "2d" | "3d";
  type?: string | undefined;
  style: string;
  idea: string;
  allowed: Set<string> | undefined;
  /** Kinds only the cloud makes, while the home PC is the route (session 19). */
  online: Set<string>;
  /** The kind an adult was warned about once; a second press tries it anyway. */
  warned?: string | undefined;
}

const EXAMPLES = [
  "A cat who jumps on clouds and collects fish",
  "A kart race through a candy city",
  "A pirate treasure hunt on a tiny island",
];

const STEPS = ["Type", "Style", "Your idea", "Questions"] as const;

/** Full-bleed scenes for the 2D and 3D cards. */
const SCENE: Record<"2d" | "3d", string> = {
  "2d": '<svg viewBox="0 0 420 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="s2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa9e6"/><stop offset="1" stop-color="#bfe6ff"/></linearGradient></defs><rect width="420" height="190" fill="url(#s2)"/><circle cx="340" cy="46" r="26" fill="#ffe07a"/><ellipse cx="90" cy="44" rx="36" ry="11" fill="#fff" opacity=".8"/><ellipse cx="230" cy="70" rx="30" ry="9" fill="#fff" opacity=".7"/><rect x="120" y="108" width="84" height="14" rx="6" fill="#8a5a2b"/><rect x="250" y="84" width="84" height="14" rx="6" fill="#8a5a2b"/><rect y="150" width="420" height="40" fill="#4fae5c"/><rect y="170" width="420" height="20" fill="#6b4a2a"/><circle cx="60" cy="140" r="14" fill="#fb8328"/><circle cx="55" cy="137" r="2.5" fill="#0e1220"/><circle cx="65" cy="137" r="2.5" fill="#0e1220"/></svg>',
  "3d": '<svg viewBox="0 0 420 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="s3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2550"/><stop offset="1" stop-color="#e98ab0"/></linearGradient></defs><rect width="420" height="190" fill="url(#s3)"/><circle cx="210" cy="86" r="30" fill="#ffd36a" opacity=".9"/><rect y="92" width="420" height="98" fill="#2a3566"/><path d="M-40 190 L196 92 H224 L460 190Z" fill="#454d7a"/><path d="M210 94 V190" stroke="#f4f6fb" stroke-width="4" stroke-dasharray="14 12" opacity=".8"/><path d="M180 140 L240 140 L252 190 L168 190Z" fill="#fb8328" opacity=".0"/><g transform="translate(250 120)"><path d="M0 0 L36 -10 L72 0 L36 10Z" fill="#ffb26b"/><path d="M0 0 L36 10 L36 52 L0 42Z" fill="#fb8328"/><path d="M72 0 L36 10 L36 52 L72 42Z" fill="#c9610f"/></g></svg>',
};

/** Appends the children that are elements, skipping `false`. */
function put(parent: HTMLElement, ...kids: (Node | string | false | null | undefined)[]): void {
  for (const k of kids) if (k) parent.append(k);
}

export function createMake(d: CreateDeps) {
  const flow: Flow = {
    step: "type",
    dim: "2d",
    style: "auto",
    idea: "",
    allowed: undefined,
    online: new Set(),
  };

  /** Start again from the type step (a new game). */
  function reset(idea = ""): void {
    flow.step = "type";
    flow.dim = "2d";
    flow.type = undefined;
    flow.style = "auto";
    flow.idea = idea;
  }

  function stepper(at: number): HTMLElement {
    return h(
      "ol",
      { class: "stepper" },
      ...STEPS.map((s, i) =>
        h("li", { class: i === at ? "on" : i < at ? "past" : "" }, h("b", {}, String(i + 1)), s),
      ),
    );
  }

  /** The title row: the screen's title (and what was picked) with the stepper at its right. */
  function titleRow(title: string, at: number, sub?: string): HTMLElement {
    return h(
      "div",
      { class: "mktitle" },
      h("div", {}, h("h2", {}, title), sub ? h("p", {}, sub) : false),
      stepper(at),
    );
  }

  const stepTo = (step: Flow["step"]) => () => {
    flow.step = step;
    void d.render();
  };

  async function typeStep(): Promise<HTMLElement> {
    if (!flow.allowed) {
      const r = await d.ask("make.types");
      flow.allowed = new Set((r?.types ?? []).map((t) => t.id));
      flow.online = new Set((r?.types ?? []).filter((t) => t.needsInternet).map((t) => t.id));
    }
    const allowed = flow.allowed;
    const list = typesFor(flow.dim).filter((t) => allowed.has(t.id));
    const dimCard = (dim: "2d" | "3d", pill: string) =>
      h(
        "button",
        {
          class: `dimcard ${flow.dim === dim ? "picked" : ""}`,
          "data-key": `dim-${dim}`,
          onclick: () => {
            if (flow.dim !== dim) flow.type = undefined;
            flow.dim = dim;
            void d.render();
          },
        },
        d.svg(SCENE[dim], "scene"),
        h("span", { class: "big3" }, dim === "2d" ? "2D" : "3D"),
        h("span", { class: "pillnote" }, pill),
      );
    const chips = list.map((t) => {
      const online = flow.online.has(t.id);
      return h(
        "button",
        {
          class: `genre ${flow.type === t.id ? "picked" : ""} ${t.dot ? "" : "other"} ${online ? "online" : ""}`,
          "data-key": `genre-${t.id}`,
          // a kid can't pick a kind only the internet makes; an adult is told once, then may try
          ...(online && !d.isAdult() ? { disabled: true } : {}),
          // A on the picked kind goes on, as "A Next" says
          onclick: () => {
            if (online && flow.warned !== t.id) {
              flow.warned = t.id;
              toast("Your home PC can't make this kind well yet. Press it again to try anyway.");
              return;
            }
            if (flow.type === t.id) return stepTo("style")();
            flow.type = t.id;
            void d.render();
          },
        },
        t.dot ? h("i", { style: `background:${t.dot}` }) : false,
        t.label,
        online ? h("small", {}, "Needs the internet") : false,
      );
    });
    return h(
      "div",
      { class: "mkscreen" },
      titleRow("What kind of game?", 0),
      h(
        "div",
        { class: "dimrow" },
        dimCard("2d", "Flat, side or top view"),
        dimCard("3d", "A world you move through"),
      ),
      h("p", { class: "mklabel" }, `${flow.dim === "2d" ? "2D" : "3D"} GAME TYPES`),
      h("div", { class: "genres" }, ...chips),
      hintRow(
        "Pick 2D or 3D, then a game type. “Something else” is for a game of your very own.",
        { key: "B", text: "Back", on: d.back },
        {
          key: "A",
          text: flow.type ? "Next" : "Pick a game type",
          go: true,
          disabled: !flow.type,
          dataKey: "next",
          on: () => flow.type && stepTo("style")(),
        },
      ),
    );
  }

  function styleStep(): HTMLElement {
    return h(
      "div",
      { class: "mkscreen" },
      titleRow("What should it look like?", 1),
      h(
        "div",
        { class: "stylegrid" },
        ...STYLE_CHOICES.map((s) =>
          h(
            "button",
            {
              class: `stylechip ${flow.style === s.id ? "picked" : ""}`,
              "data-key": `style-${s.id}`,
              onclick: () => {
                if (flow.style === s.id) return stepTo("idea")();
                flow.style = s.id;
                void d.render();
              },
            },
            h("b", {}, s.label),
            h("small", {}, s.note),
          ),
        ),
      ),
      hintRow(
        "Not sure? “Pick from my idea” lets Forge choose a look that fits.",
        { key: "B", text: "Back", on: stepTo("type") },
        { key: "A", text: "Next", go: true, dataKey: "next", on: stepTo("idea") },
      ),
    );
  }

  function ideaStep(): HTMLElement {
    const status = h("p", { class: "muted", id: "makestatus" });
    const input = h("input", {
      id: "request",
      placeholder: "A cat who jumps on clouds and collects fish",
      maxlength: "500",
      value: flow.idea,
    });
    input.addEventListener("input", () => (flow.idea = input.value));
    const next = async () => {
      const request = input.value.trim();
      if (!request) return;
      flow.idea = request;
      status.textContent = "Thinking about your game…";
      await planRequest(request);
      status.textContent = "";
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && void next());
    return h(
      "div",
      { class: "mkscreen" },
      titleRow("Tell me your idea", 2),
      h(
        "p",
        { class: "muted" },
        d.bridge ? "Hold the Talk button and say it, or type it here." : "Type it here.",
      ),
      input,
      h(
        "div",
        { class: "chips" },
        ...EXAMPLES.map((e) =>
          h("button", { class: "chip", onclick: () => ((input.value = e), (flow.idea = e)) }, e),
        ),
      ),
      d.heroLine(),
      status,
      hintRow(
        "",
        { key: "B", text: "Back", on: stepTo("style") },
        { key: "Y", text: d.hasHero() ? "Pick another hero" : "Draw your hero", on: d.drawHero },
        { key: "A", text: "Next", go: true, dataKey: "next", on: () => void next() },
      ),
    );
  }

  /** What the AI service is told about the choice, as ids. */
  const pickOf = (m: Making) =>
    m.pick ? { pick: { type: m.pick.type, ...(m.pick.style ? { style: m.pick.style } : {}) } } : {};

  async function planRequest(request: string): Promise<void> {
    const pick = flow.type ? { type: flow.type, style: flow.style } : undefined;
    const m: Making = { request, pick, answers: [] };
    d.setMaking(m);
    const q = await d.ask("make.questions", { request, ...pickOf(m) });
    if (!q) return void d.setMaking(undefined);
    m.questions = q.questions;
    if (!q.questions.length) void designIt();
    await d.go("make");
  }

  async function designIt(): Promise<void> {
    const m = d.getMaking();
    if (!m || m.designing) return;
    m.designing = true;
    m.plan = undefined;
    const plan = await d.ask("make.design", {
      request: m.request,
      answers: m.answers,
      ...pickOf(m),
      ...(d.heroId() ? { drawingId: d.heroId()! } : {}),
    });
    m.designing = false;
    hideToast();
    if (d.getMaking() !== m) return;
    if (!plan) {
      d.setMaking(undefined);
      flow.step = "idea";
    } else m.plan = plan;
    if (d.onScreen()) await d.render();
  }

  function pickLine(m: Making): string {
    const all = [...typesFor("2d"), ...typesFor("3d")].find((x) => x.id === m.pick?.type);
    if (!all) return "";
    const style = STYLE_CHOICES.find((s) => s.id === m.pick?.style);
    return [
      all.dimension === "3d" ? "3D" : "2D",
      all.label,
      style && style.id !== "auto" ? style.label : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function planCard(m: Making): HTMLElement {
    const card = h("div", { class: "plancard" }, h("small", { class: "kicker" }, "THE PLAN"));
    const plan = m.plan;
    if (!plan) {
      put(
        card,
        h(
          "p",
          { class: "muted pulse" },
          m.designing ? "Thinking up a plan…" : "Answer the questions and your plan appears here.",
        ),
      );
      return card;
    }
    put(
      card,
      h("h3", {}, plan.title),
      h("p", { class: "pitch" }, plan.summary),
      plan.cast.length
        ? h(
            "div",
            { class: "cast" },
            ...plan.cast
              .slice(0, 4)
              .map((c) =>
                h(
                  "div",
                  { class: "castone" },
                  d.svg(faceSvg(c.name, 64), "face"),
                  h("small", {}, c.name),
                ),
              ),
          )
        : false,
      h("p", { class: "muted" }, `Style: ${plan.style}  ·  ${minutesText(plan.minutes)} to make`),
    );
    return card;
  }

  /** Questions as chips on one screen, the plan card beside them. */
  async function askStep(m: Making): Promise<HTMLElement> {
    const qs = m.questions ?? [];
    const sub = pickLine(m);
    const left = h(
      "div",
      { class: "chat" },
      h("div", { class: "bubble me" }, `“${m.request}”`),
      qs.length
        ? h("div", { class: "bubble forge" }, "Just a couple of quick questions to get it right.")
        : false,
      ...qs.map((q, qi) => {
        const given = m.answers.find((a) => a.question === q.question);
        return h(
          "div",
          { class: "qblock" },
          h("p", { class: "qlabel" }, q.question),
          h(
            "div",
            { class: "qchips" },
            ...q.options.map((o) =>
              h(
                "button",
                {
                  class: `qchip ${given?.answer === o ? "picked" : ""}`,
                  "data-key": `q${qi}-${o}`,
                  onclick: () => answer(m, q, o),
                },
                o,
              ),
            ),
          ),
        );
      }),
    );
    const right = h("div", { class: "planside" }, planCard(m));
    const change = () => {
      d.setMaking(undefined);
      flow.step = "idea";
      void d.go("make");
    };
    const plan = m.plan;
    const unanswered = qs.length > m.answers.length;
    const skip: Hint | false =
      !plan && unanswered && !m.designing
        ? { key: "Y", text: "Skip the rest", on: () => void designIt() }
        : false;
    let make: Hint | false = false;
    if (plan) {
      if (!d.isAdult())
        make = {
          key: "A",
          text: "Make it!",
          go: true,
          dataKey: "next",
          on: () => void d.startBuild(),
        };
      else {
        const est = await d.ask("make.estimate", {
          designId: plan.designId,
          ...(m.profile ? { profile: m.profile } : {}),
        });
        if (est) {
          m.profile = est.profile;
          const advice = planAdvice(est);
          const seg = (p: BuildProfile, label: string) =>
            h(
              "button",
              {
                class: `seg ${est.profile === p ? "on" : ""}`,
                "data-key": `seg-${p}`,
                onclick: () => ((m.profile = p), void d.render()),
              },
              label,
            );
          right.append(
            h(
              "div",
              { class: "costbox" },
              h(
                "div",
                { class: "segs" },
                seg("quick", "Quick"),
                seg("standard", "Standard"),
                seg("deep", "Deep"),
              ),
              h("p", { class: "range" }, advice.range),
              advice.unmeasured ? h("p", { class: "muted" }, advice.unmeasured) : false,
              h("p", { class: "muted" }, advice.limit),
              advice.warning ? h("p", { class: "warn" }, advice.warning) : false,
              advice.covered
                ? false
                : h(
                    "div",
                    { class: "mkrow" },
                    est.profile !== "quick"
                      ? h(
                          "button",
                          { onclick: () => ((m.profile = "quick"), void d.render()) },
                          "Use Quick",
                        )
                      : false,
                    h("button", { onclick: () => void d.go("settings") }, "Change the limit"),
                  ),
            ),
          );
          make = advice.covered
            ? {
                key: "A",
                text: "Make it!",
                go: true,
                dataKey: "next",
                on: () => void d.startBuild(),
              }
            : {
                key: "A",
                text: "Build it anyway (this once)",
                go: true,
                dataKey: "next",
                on: () => void d.startBuild(true),
              };
        }
      }
    }
    return h(
      "div",
      { class: "mkscreen ask" },
      titleRow("A few quick questions", 3, sub),
      h("div", { class: "askcols" }, left, right),
      hintRow(
        d.isAdult() ? "" : await d.tip(),
        { key: "B", text: "Change something", on: change },
        skip,
        make,
      ),
    );
  }

  function answer(m: Making, q: { question: string }, option: string): void {
    const rest = m.answers.filter((a) => a.question !== q.question);
    m.answers = [...rest, { question: q.question, answer: option }];
    m.plan = undefined;
    // the design starts once the last question is answered; changing an answer asks again
    if (m.answers.length >= (m.questions?.length ?? 0)) {
      m.designing = false;
      void d.render();
      void designIt();
    } else void d.render();
  }

  async function make(): Promise<HTMLElement> {
    const m = d.getMaking();
    if (m?.questions) {
      if (m.questions.length === 0 && !m.plan && !m.designing) void designIt();
      return askStep(m);
    }
    if (flow.step === "type") return typeStep();
    if (flow.step === "style") return styleStep();
    return ideaStep();
  }

  /** A spoken request: the idea is filled in and the player still picks the kind and look. */
  function spoken(text: string): void {
    d.setMaking(undefined);
    reset(text);
    void d.go("make");
  }

  /** B on a creation screen: one step back; false when it is the first and the launcher takes over. */
  function back(): boolean {
    if (d.getMaking()) {
      d.setMaking(undefined);
      flow.step = "idea";
      void d.render();
      return true;
    }
    if (flow.step === "idea") flow.step = "style";
    else if (flow.step === "style") flow.step = "type";
    else return false;
    void d.render();
    return true;
  }

  return { make, reset, spoken, back };
}
