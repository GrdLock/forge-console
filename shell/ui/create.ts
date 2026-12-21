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
import { h, hideToast } from "./dom.ts";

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
}

const EXAMPLES = [
  "A cat who jumps on clouds and collects fish",
  "A kart race through a candy city",
  "A pirate treasure hunt on a tiny island",
];

const STEPS = ["Type", "Style", "Your idea", "Questions"] as const;

const ILLUSTRATION: Record<"2d" | "3d", string> = {
  "2d": '<svg viewBox="0 0 120 70"><rect width="120" height="70" rx="10" fill="#26345a"/><circle cx="92" cy="18" r="9" fill="#ffd84d"/><path d="M0 52 Q30 34 60 50 T120 46 V70 H0Z" fill="#5be3a1"/><circle cx="36" cy="40" r="8" fill="#fb8328"/></svg>',
  "3d": '<svg viewBox="0 0 120 70"><rect width="120" height="70" rx="10" fill="#1d2748"/><path d="M0 70 L40 34 H80 L120 70Z" fill="#33406b"/><path d="M60 34 V70" stroke="#fb8328" stroke-width="3" stroke-dasharray="6 5"/><rect x="48" y="44" width="24" height="14" rx="4" fill="#fb8328"/></svg>',
};

/** Appends the children that are elements, skipping `false`. */
function put(parent: HTMLElement, ...kids: (Node | string | false | null | undefined)[]): void {
  for (const k of kids) if (k) parent.append(k);
}

export function createMake(d: CreateDeps) {
  const flow: Flow = { step: "type", dim: "2d", style: "auto", idea: "", allowed: undefined };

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

  function footer(tip: string, ...buttons: (HTMLElement | false)[]): HTMLElement {
    return h(
      "div",
      { class: "mkfoot" },
      h("span", { class: "tip" }, tip),
      h("span", { class: "grow" }),
      ...buttons,
    );
  }

  function titleBar(title: string, sub?: string): HTMLElement {
    return h("div", { class: "mktitle" }, h("h2", {}, title), sub ? h("p", {}, sub) : false);
  }

  async function typeStep(): Promise<HTMLElement> {
    if (!flow.allowed) {
      const r = await d.ask("make.types");
      flow.allowed = new Set((r?.types ?? []).map((t) => t.id));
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
        d.svg(ILLUSTRATION[dim], "illus"),
        h("span", { class: "big3" }, dim === "2d" ? "2D" : "3D"),
        h("span", { class: "pillnote" }, pill),
      );
    const chips = list.map((t) =>
      h(
        "button",
        {
          class: `genre ${flow.type === t.id ? "picked" : ""} ${t.dot ? "" : "other"}`,
          "data-key": `genre-${t.id}`,
          onclick: () => {
            flow.type = t.id;
            void d.render();
          },
        },
        t.dot ? h("i", { style: `background:${t.dot}` }) : false,
        t.label,
      ),
    );
    return h(
      "div",
      { class: "mkscreen" },
      titleBar("What kind of game?"),
      stepper(0),
      h(
        "div",
        { class: "dimrow" },
        dimCard("2d", "Flat, side or top view"),
        dimCard("3d", "A world you move through"),
      ),
      h("p", { class: "mklabel" }, `${flow.dim === "2d" ? "2D" : "3D"} GAME TYPES`),
      h("div", { class: "genres" }, ...chips),
      footer(
        "Pick 2D or 3D, then a game type. “Something else” is for a game of your very own.",
        h(
          "button",
          {
            class: "primary big",
            disabled: !flow.type,
            onclick: () => {
              if (!flow.type) return;
              flow.step = "style";
              void d.render();
            },
          },
          "Next",
        ),
      ),
    );
  }

  function styleStep(): HTMLElement {
    return h(
      "div",
      { class: "mkscreen" },
      titleBar("What should it look like?"),
      stepper(1),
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
                flow.style = s.id;
                void d.render();
              },
            },
            h("b", {}, s.label),
            h("small", {}, s.note),
          ),
        ),
      ),
      footer(
        "Not sure? “Pick from my idea” lets Forge choose a look that fits.",
        h(
          "button",
          {
            onclick: () => {
              flow.step = "type";
              void d.render();
            },
          },
          "Back",
        ),
        h(
          "button",
          {
            class: "primary big",
            onclick: () => {
              flow.step = "idea";
              void d.render();
            },
          },
          "Next",
        ),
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
      titleBar("Tell me your idea"),
      stepper(2),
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
      footer(
        "",
        h(
          "button",
          {
            onclick: () => {
              flow.step = "style";
              void d.render();
            },
          },
          "Back",
        ),
        h("button", { onclick: d.drawHero }, d.hasHero() ? "Pick another hero" : "Draw your hero"),
        h("button", { class: "primary big", onclick: () => void next() }, "Next"),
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
    const foot = h("div", { class: "mkrow" });
    right.append(foot);
    const again = h(
      "button",
      {
        onclick: () => {
          d.setMaking(undefined);
          flow.step = "idea";
          void d.go("make");
        },
      },
      "Change something",
    );
    const root = h(
      "div",
      { class: "mkscreen ask" },
      titleBar("A few quick questions", sub),
      stepper(3),
      h("div", { class: "askcols" }, left, right),
    );
    const plan = m.plan;
    const unanswered = qs.length > m.answers.length;
    if (!plan) {
      put(
        foot,
        again,
        unanswered && !m.designing
          ? h("button", { onclick: () => void designIt() }, "Skip the rest")
          : false,
      );
      return root;
    }
    if (!d.isAdult()) {
      put(
        foot,
        again,
        h("button", { class: "primary big", onclick: () => void d.startBuild() }, "Make it!"),
      );
      return root;
    }
    const est = await d.ask("make.estimate", {
      designId: plan.designId,
      ...(m.profile ? { profile: m.profile } : {}),
    });
    if (!est) {
      put(foot, again);
      return root;
    }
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
    right.insertBefore(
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
      ),
      foot,
    );
    if (advice.covered) {
      put(
        foot,
        again,
        h("button", { class: "primary big", onclick: () => void d.startBuild() }, "Make it!"),
      );
    } else {
      put(
        foot,
        again,
        h(
          "button",
          { class: "primary", onclick: () => void d.startBuild(true) },
          "Build it anyway (this once)",
        ),
        est.profile !== "quick"
          ? h("button", { onclick: () => ((m.profile = "quick"), void d.render()) }, "Use Quick")
          : false,
        h("button", { onclick: () => void d.go("settings") }, "Change the limit"),
      );
    }
    return root;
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

  return { make, reset, spoken };
}
