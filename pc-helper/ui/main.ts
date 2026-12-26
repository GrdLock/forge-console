/**
 * Forge Home's window (session 19): Home, This PC (specs and the model recommendation), Handhelds
 * (pairing) and Settings. Everything comes from the main process through `window.forgeHome`.
 * Text from outside (handheld names, model names) is set as text, never as HTML.
 */
import type { Advice, ModelFit } from "../src/models/fit.ts";
import type { HelperBridge, HelperRequest, HelperView, SpecsView } from "../src/protocol.ts";

declare global {
  interface Window {
    forgeHome: HelperBridge;
  }
}

type Page = "home" | "send" | "pc" | "handhelds" | "settings";
const PAGES: readonly [Page, string][] = [
  ["home", "Home"],
  ["send", "Send"],
  ["pc", "This PC"],
  ["handhelds", "Handhelds"],
  ["settings", "Settings"],
];

const GB = 1024 ** 3;
let page: Page = (new URLSearchParams(location.search).get("page") as Page) || "home";
let view: HelperView | null = null;
let specs: SpecsView | null = null;

type Kids = (Node | string | null | undefined | false)[];
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...kids: Kids
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}
const button = (label: string, onClick: () => void, cls = "") => {
  const b = el("button", cls ? { class: cls } : {}, label);
  b.addEventListener("click", onClick);
  return b;
};

let toastTimer = 0;
function toast(text: string) {
  const t = document.getElementById("toast")!;
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("on"), 2600);
}

async function ask(r: HelperRequest): Promise<unknown> {
  const a = await window.forgeHome.ask(r);
  if (!a.ok) {
    toast(a.message);
    return undefined;
  }
  return a.data;
}

const gb = (b: number) => `${(b / GB).toFixed(b >= 10 * GB ? 0 : 1)} GB`;
const label = (tag: string) => {
  const m = specs?.advice.fits.find((f) => f.model.tag === tag);
  return m ? m.model.label : tag;
};

const STATE_WORDS: Record<HelperView["state"], [string, string]> = {
  starting: ["Starting up", "Looking for Ollama on this PC."],
  "no-ollama": [
    "Ollama isn't installed",
    "Forge Home runs games' AI with Ollama. Install it to start.",
  ],
  "no-model": ["Choose a model", "Pick the AI model this PC will run for your handhelds."],
  preparing: ["Getting the model ready", "Downloading it and preparing it for the handhelds."],
  ready: ["Ready", "Handhelds you've paired can use this PC's model."],
  busy: ["Working", "A handheld is using this PC's model right now."],
};

function homePage(v: HelperView): HTMLElement {
  const [headline, line] = STATE_WORDS[v.state];
  const served = v.model.served;
  const hero = el(
    "section",
    { class: "card hero" },
    el("div", { class: `state ${v.state}` }, el("i"), headline),
    el("p", { class: "muted" }, line),
    el(
      "dl",
      { class: "facts" },
      el("dt", {}, "This PC"),
      el("dd", {}, v.name),
      el("dt", {}, "Address"),
      el(
        "dd",
        {},
        v.addresses.length
          ? v.addresses.map((a) => `${a}:${v.port}`).join(", ")
          : "No network found",
      ),
      el("dt", {}, "Model"),
      el(
        "dd",
        {},
        served
          ? `${label(served.base)}${served.vision ? " · sees pictures" : ""}`
          : v.model.chosen
            ? label(v.model.chosen)
            : "None chosen",
      ),
      el("dt", {}, "Ollama"),
      el(
        "dd",
        {},
        v.ollama.found
          ? `${v.ollama.version} (${v.ollama.how === "started" ? "started by Forge Home" : "already running"})`
          : "Not found",
      ),
    ),
    v.download ? progress(v) : null,
    el(
      "div",
      { class: "buttons" },
      v.state === "no-ollama"
        ? button(
            "Install Ollama",
            () => void ask({ type: "ollama.install" }).then(refresh),
            "primary",
          )
        : button("Pair a handheld", () => void openPairing(), "primary"),
      button(v.model.chosen ? "Change the model" : "Choose a model", () => go("pc")),
    ),
    v.error ? el("p", { class: "error" }, v.error) : null,
  );
  const handhelds = el(
    "section",
    { class: "card" },
    el("h2", {}, "Handhelds"),
    v.devices.length
      ? el(
          "ul",
          { class: "list" },
          ...v.devices.map((d) =>
            el(
              "li",
              {},
              el("span", { class: "grow" }, d.name),
              el("span", { class: "muted" }, new Date(d.pairedAt).toLocaleDateString()),
            ),
          ),
        )
      : el("p", { class: "empty" }, "None paired yet."),
  );
  const activity = el(
    "section",
    { class: "card" },
    el("h2", {}, "Activity"),
    v.activity.recent.filter((l) => l.path.includes("chat")).length
      ? el(
          "ul",
          { class: "list" },
          ...v.activity.recent
            .filter((l) => l.path.includes("chat"))
            .slice(-4)
            .reverse()
            .map((l) =>
              el(
                "li",
                {},
                el("span", { class: "grow" }, `${l.device ?? "A handheld"}: a building step`),
                el("span", { class: "muted" }, `${(l.ms / 1000).toFixed(0)} s`),
              ),
            ),
        )
      : el(
          "p",
          { class: "empty" },
          "Nothing yet. Requests show here (only their timing, never what they said).",
        ),
    v.activity.queue ? el("p", { class: "muted" }, `${v.activity.queue} waiting`) : null,
  );
  return el(
    "div",
    {},
    el("h1", {}, "Forge Home"),
    el(
      "p",
      { class: "lede" },
      "Your PC makes games for your Forge handheld, with no internet needed.",
    ),
    el(
      "div",
      { class: "cols" },
      hero,
      el("div", { class: "row", style: "flex-direction:column" }, handhelds, activity),
    ),
  );
}

function progress(v: HelperView): HTMLElement {
  const d = v.download!;
  const pct = d.total ? Math.round((d.done / d.total) * 100) : 0;
  return el(
    "div",
    {},
    el(
      "div",
      { class: "muted" },
      `Downloading ${label(d.tag)}: ${d.total ? `${gb(d.done)} of ${gb(d.total)}` : d.status}`,
    ),
    el("div", { class: "bar" }, el("div", { style: `width:${pct}%` })),
    button("Stop", () => void ask({ type: "model.cancel" }), "small"),
  );
}

const FIT_WORDS: Record<ModelFit["kind"], string> = {
  fits: "Fits the graphics card",
  spills: "Slower: part on the processor",
  cpu: "Runs on the processor",
  "too-big": "Too big for this PC",
};

function pcPage(v: HelperView): HTMLElement {
  if (!specs) {
    void ask({ type: "specs" }).then((s) => {
      specs = (s as SpecsView) ?? null;
      render();
    });
    return el("div", {}, el("h1", {}, "This PC"), el("p", { class: "lede" }, "Reading this PC…"));
  }
  const s = specs.specs;
  const a: Advice = specs.advice;
  const gpu = a.gpu;
  const card = (k: string, val: string, sub: string) =>
    el(
      "div",
      { class: "card spec" },
      el("div", { class: "k" }, k),
      el("div", { class: "v" }, val),
      el("div", { class: "s" }, sub),
    );
  const drive = s.modelsDrive;
  const chosen = v.model.chosen;
  return el(
    "div",
    {},
    el("h1", {}, "This PC"),
    el(
      "p",
      { class: "lede" },
      "What this PC can run, and the model Forge recommends. The choice is yours.",
    ),
    el(
      "div",
      { class: "specs" },
      card("Graphics", gpu ? gb(gpu.memory) : "None", gpu ? gpu.name : "No card Forge can use"),
      card("Memory", gb(s.ram), `${gb(s.ramFree)} free now`),
      card("Processor", `${s.cpu.cores} cores`, s.cpu.name),
      card(
        "Disk",
        drive ? `${gb(drive.free)} free` : "?",
        drive ? `on ${drive.path.slice(0, 2)}, where the models are` : "models folder",
      ),
    ),
    el(
      "div",
      { class: "cols" },
      el(
        "section",
        { class: "card" },
        el("h2", {}, "Models"),
        el(
          "div",
          { class: "models" },
          ...a.fits.map((f) => {
            const isChosen = chosen === f.model.tag;
            const installed = v.model.installed.includes(f.model.tag);
            return el(
              "div",
              { class: `model${isChosen ? " chosen" : ""}` },
              el(
                "div",
                {},
                el(
                  "div",
                  { class: "name" },
                  f.model.label,
                  f.model.tag === a.recommended
                    ? el("span", { class: "ribbon" }, "RECOMMENDED")
                    : null,
                ),
                el(
                  "div",
                  { class: "note" },
                  `Needs about ${Number.isFinite(f.need) ? gb(f.need) : "?"} · ${f.model.size ? `${gb(f.model.size)} download` : "size shown when chosen"}${installed ? " · on this PC" : ""}${f.model.vision ? " · sees pictures" : ""}`,
                ),
                el("span", { class: `fit ${f.kind}` }, FIT_WORDS[f.kind]),
              ),
              isChosen
                ? el("span", { class: "muted" }, v.model.served ? "In use" : "Getting ready")
                : button(
                    installed ? "Use" : "Download",
                    () => void ask({ type: "model.choose", tag: f.model.tag }).then(refresh),
                    "small",
                  ),
            );
          }),
        ),
        v.download ? progress(v) : null,
      ),
      el(
        "section",
        { class: "card why" },
        el("h2", {}, "Why this one"),
        ...a.why.map((w) => el("p", {}, w)),
        el("p", {}, a.tier.expect),
      ),
    ),
  );
}

async function openPairing() {
  await ask({ type: "pair.open" });
  go("handhelds");
}

function handheldsPage(v: HelperView): HTMLElement {
  const code = v.pairing.code;
  const left = v.pairing.secondsLeft;
  const pairing = code
    ? el(
        "section",
        { class: "card hero" },
        el("h2", {}, "Pairing code"),
        el("div", { class: "code" }, code.slice(0, 4), el("em", {}, "–"), code.slice(4)),
        el(
          "p",
          { class: "muted" },
          `Good for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} more, and for one handheld.`,
        ),
        el(
          "ol",
          { class: "steps" },
          el("li", {}, "On the handheld, open Settings, then AI accounts, then Home PC."),
          el(
            "li",
            {},
            `Choose ${v.name} from the list, or type ${v.addresses[0] ?? "this PC's address"}.`,
          ),
          el("li", {}, "Type this code. A grown-up does this: kids can't pair."),
        ),
        button("Stop pairing", () => void ask({ type: "pair.close" }).then(refresh)),
      )
    : el(
        "section",
        { class: "card hero" },
        el("h2", {}, "Pair a handheld"),
        el(
          "p",
          { class: "muted" },
          "Show a code to type on the handheld. It lasts 10 minutes and works once.",
        ),
        button("Show a pairing code", () => void openPairing(), "primary"),
      );
  return el(
    "div",
    {},
    el("h1", {}, "Handhelds"),
    el(
      "p",
      { class: "lede" },
      "Handhelds paired with this PC can use its model (making games with it is still an experiment). They only ever reach out to this PC; nothing reaches into them.",
    ),
    el(
      "div",
      { class: "cols" },
      pairing,
      el(
        "section",
        { class: "card" },
        el("h2", {}, "Paired"),
        v.devices.length
          ? el(
              "ul",
              { class: "list" },
              ...v.devices.map((d) =>
                el(
                  "li",
                  {},
                  el(
                    "span",
                    { class: "grow" },
                    d.name,
                    el(
                      "div",
                      { class: "muted" },
                      `Paired ${new Date(d.pairedAt).toLocaleDateString()}`,
                    ),
                  ),
                  button(
                    "Remove",
                    () => void ask({ type: "device.remove", id: d.id }).then(refresh),
                    "small",
                  ),
                ),
              ),
            )
          : el("p", { class: "empty" }, "None yet."),
      ),
    ),
  );
}

const OFFER_WORDS: Record<HelperView["offers"][number]["state"], string> = {
  waiting: "Waiting",
  sending: "Sending",
  received: "Received",
  refused: "Not accepted by the handheld",
  changed: "Changed on this PC: add it again",
};

const bytes = (n: number) =>
  n >= GB / 10
    ? gb(n)
    : n >= 1024 ** 2
      ? `${(n / 1024 ** 2).toFixed(1)} MB`
      : `${Math.ceil(n / 1024)} KB`;

async function added(answer: unknown) {
  const out = answer as { added: number; refused: string[] } | undefined;
  if (!out) return;
  if (out.refused.length) toast(out.refused.slice(0, 2).join(" · "));
  else if (out.added) toast(out.added === 1 ? "Added." : `Added ${out.added} files.`);
  await refresh();
}

/** Offered files (session 20): the handheld fetches them; nothing is pushed to it. */
function sendPage(v: HelperView): HTMLElement {
  const drop = el(
    "section",
    { class: "drop" },
    el("h2", {}, "Drop games here"),
    el(
      "p",
      { class: "muted" },
      "Game files for retro consoles, Forge games (.forge.json) or zips.",
    ),
    button("Add files…", () => void ask({ type: "offer.choose" }).then(added), "primary"),
  );
  const rows = v.offers.map((o) => {
    const pct = o.state === "sending" ? Math.min(99, Math.round((o.sent / o.size) * 100)) : 0;
    return el(
      "li",
      {},
      el(
        "span",
        { class: "grow" },
        o.name,
        el("div", { class: "muted" }, bytes(o.size)),
        o.state === "sending"
          ? el("div", { class: "bar" }, el("div", { style: `width:${pct}%` }))
          : null,
      ),
      el(
        "span",
        { class: `offer-state ${o.state}` },
        o.state === "sending" ? `Sending ${pct}%` : OFFER_WORDS[o.state],
      ),
      button("Remove", () => void ask({ type: "offer.remove", id: o.id }).then(refresh), "small"),
    );
  });
  return el(
    "div",
    {},
    el("h1", {}, "Send to handheld"),
    el(
      "p",
      { class: "lede" },
      v.devices.length
        ? "On the handheld, a grown-up opens Add games, then Home PC. Games arrive hidden from kid mode."
        : "Pair a handheld first. Then add files here and fetch them from the handheld's Add games screen.",
    ),
    el(
      "div",
      { class: "cols send" },
      drop,
      el(
        "section",
        { class: "card" },
        el("h2", {}, `Files offered${v.offers.length ? ` (${v.offers.length})` : ""}`),
        rows.length
          ? el("ul", { class: "list offers" }, ...rows)
          : el("p", { class: "empty" }, "Nothing yet."),
      ),
    ),
  );
}

// a file dropped anywhere on the window is offered; the window never opens it
window.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
window.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dragging");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return;
  go("send");
  void window.forgeHome.addDropped(files).then((a) => (a.ok ? added(a.data) : toast(a.message)));
});

function settingsPage(v: HelperView): HTMLElement {
  const name = el("input", { type: "text", value: v.name, maxlength: "40" });
  const gentle = el("input", { type: "checkbox" });
  gentle.checked = v.gentle;
  gentle.addEventListener("change", () => void ask({ type: "gentle.set", on: gentle.checked }));
  return el(
    "div",
    {},
    el("h1", {}, "Settings"),
    el("p", { class: "lede" }, "How this PC shows up, and how hard it works."),
    el(
      "section",
      { class: "card" },
      el("label", { class: "field" }, "Name handhelds see", name),
      button(
        "Save the name",
        () => void ask({ type: "name.set", name: name.value }).then(() => toast("Saved.")),
      ),
      el("hr", { style: "border:0;border-top:1px solid var(--line);margin:22px 0" }),
      el(
        "label",
        { class: "toggle" },
        gentle,
        "Keep this PC responsive while games are made (the model's processor work runs at low priority)",
      ),
      el("h2", {}, "Let handhelds find this PC"),
      el(
        "p",
        { class: "muted" },
        "Windows may block handhelds from reaching Forge Home. This adds a rule for home (private) networks only; Windows asks you first.",
      ),
      button(
        "Allow on home networks",
        () =>
          void ask({ type: "firewall.allow" }).then((r) => r !== undefined && toast("Allowed.")),
      ),
    ),
  );
}

function render() {
  const tabs = document.getElementById("tabs")!;
  tabs.replaceChildren(
    ...PAGES.map(([id, text]) => {
      const b = button(text, () => go(id), `tab${id === page ? " on" : ""}`);
      return b;
    }),
  );
  const dot = document.getElementById("dot")!;
  if (view) {
    dot.className = view.state === "ready" ? "ready" : view.state === "busy" ? "busy" : "";
    dot.replaceChildren(el("i"), STATE_WORDS[view.state][0]);
  }
  const p = document.getElementById("page")!;
  if (!view) return;
  const keep = p.scrollTop;
  p.replaceChildren(
    page === "home"
      ? homePage(view)
      : page === "send"
        ? sendPage(view)
        : page === "pc"
          ? pcPage(view)
          : page === "handhelds"
            ? handheldsPage(view)
            : settingsPage(view),
  );
  p.scrollTop = keep;
}

function go(next: Page) {
  page = next;
  render();
}

async function refresh() {
  const v = await ask({ type: "view" });
  if (v) view = v as HelperView;
  if (!specs) {
    const s = await ask({ type: "specs" });
    if (s) specs = s as SpecsView;
  }
  // don't redraw a form being typed in
  if (page === "settings" && document.activeElement?.tagName === "INPUT") return;
  render();
}

window.forgeHome.onChange(() => void refresh());
// the pairing countdown
window.setInterval(() => {
  if (view?.pairing.code) void refresh();
}, 1000);
void refresh();
