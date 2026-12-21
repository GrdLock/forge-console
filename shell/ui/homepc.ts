/**
 * The home PC screen (session 19), adults only: pair the handheld with a PC running Forge Home,
 * see what it can do now, choose which ways of making games are on, and forget it. Kid mode has
 * no way here (the menu has no tile for it and the shell refuses every request it makes).
 */
import type { HomeView } from "../src/protocol.ts";
import { homeStateWords } from "../src/ui-logic.ts";
import type { Ask } from "./children.ts";
import { h, toast } from "./dom.ts";

export async function homePcScreen(ask: Ask, reload: () => Promise<void>): Promise<HTMLElement> {
  const view = await ask("home.get");
  const root = h("div", { class: "homepc" });
  if (!view) return root;
  root.append(status(view), pairing(ask, view, reload), route(ask, view, reload));
  return root;
}

function status(view: HomeView): HTMLElement {
  const p = view.paired;
  return h(
    "div",
    { class: "card homepc-status" },
    h(
      "div",
      { class: "grow" },
      h("strong", {}, p ? p.name : "No home PC yet"),
      h(
        "div",
        { class: "muted" },
        p
          ? `${p.address} · paired ${new Date(p.pairedAt).toLocaleDateString()}`
          : "A PC running Forge Home can make games for free when the internet is off or this month's AI limit is used up.",
      ),
    ),
    p &&
      h(
        "span",
        { class: `badge ${view.now.home === "ready" ? "ok" : ""}` },
        homeStateWords(view.now.home, view.now.model),
      ),
    h(
      "span",
      { class: `badge ${view.now.cloud ? "ok" : ""}` },
      view.now.cloud ? "Cloud on" : "Cloud off",
    ),
  );
}

function pairing(ask: Ask, view: HomeView, reload: () => Promise<void>): HTMLElement {
  const box = h("div", {});
  if (view.paired) {
    box.append(
      h(
        "div",
        { class: "row" },
        h(
          "button",
          {
            class: "danger",
            onclick: async () => {
              if (await ask("home.forget")) {
                toast("This handheld forgot the PC.", true);
                void reload();
              }
            },
          },
          "Forget this PC",
        ),
      ),
    );
    return box;
  }
  const address = h("input", {
    placeholder: "Address shown on the PC, e.g. 192.168.1.107",
    "data-key": "home-address",
  });
  const code = h("input", {
    placeholder: "Code, e.g. A57M-JDGB",
    maxlength: "9",
    autocapitalize: "characters",
    class: "code",
    "data-key": "home-code",
  });
  const found = h("div", { class: "found" });
  const pair = async () => {
    const [host, port] = address.value.trim().split(":");
    if (!host || !code.value.trim()) return toast("Type the PC's address and the code it shows.");
    toast("Pairing… this takes a few seconds.", true);
    const out = await ask("home.pair", {
      address: host,
      code: code.value.trim(),
      ...(port ? { port: Number(port) } : {}),
    });
    if (out?.paired) {
      toast(`Paired with ${out.paired.name}.`, true);
      void reload();
    }
  };
  box.append(
    h("h3", {}, "Pair a home PC"),
    h(
      "ol",
      { class: "steps muted" },
      h("li", {}, "On the PC, open Forge Home and press Pair a handheld."),
      h("li", {}, "Find it here, or type the address it shows."),
      h("li", {}, "Type the 8-letter code from the PC's screen."),
    ),
    h(
      "div",
      { class: "row" },
      h(
        "button",
        {
          onclick: async () => {
            found.replaceChildren(h("span", { class: "muted" }, "Looking…"));
            const out = await ask("home.find");
            found.replaceChildren(
              ...(out?.found.length
                ? out.found.map((f) =>
                    h(
                      "button",
                      {
                        onclick: () => {
                          address.value = `${f.address}:${f.port}`;
                          code.focus();
                        },
                      },
                      `${f.name} (${f.address})`,
                    ),
                  )
                : [h("span", { class: "muted" }, "None found. Type the address instead.")]),
            );
          },
        },
        "Find PCs",
      ),
      found,
    ),
    h("div", { class: "row" }, address),
    h(
      "div",
      { class: "row" },
      code,
      h("button", { class: "primary", onclick: () => void pair() }, "Pair"),
    ),
  );
  return box;
}

function route(ask: Ask, view: HomeView, reload: () => Promise<void>): HTMLElement {
  const r = view.route;
  const line = (label: string, note: string, on: boolean, change: () => Promise<unknown>) =>
    h(
      "div",
      { class: "card" },
      h("div", { class: "grow" }, h("strong", {}, label), h("div", { class: "muted" }, note)),
      h("strong", {}, on ? "On" : "Off"),
      h(
        "button",
        {
          onclick: async () => {
            if (await change()) void reload();
          },
        },
        "Change",
      ),
    );
  return h(
    "div",
    {},
    h("h3", {}, "Ways of making games"),
    h(
      "p",
      { class: "muted" },
      "Tried in this order. A game stays where it started unless you move it.",
    ),
    line(
      "1. Cloud",
      "Your AI accounts. Costs money, counts against the monthly limit.",
      r.cloud,
      () => ask("settings.set", { route: { cloud: !r.cloud } }),
    ),
    line("2. Home PC", "Free and private. Smaller games, slower to make.", r.home, () =>
      ask("settings.set", { route: { home: !r.home } }),
    ),
    line(
      "Kids may make games on the home PC",
      "When the cloud is off or over the limit. Off: a kid's game waits for you instead.",
      r.home && r.kidsHomePc,
      () => ask("settings.set", { route: { kidsHomePc: !r.kidsHomePc } }),
    ),
    line(
      "3. On the handheld",
      "Not yet: this handheld is too small to make games alone.",
      false,
      async () => {
        toast("Making games on the handheld itself comes later.");
        return undefined;
      },
    ),
  );
}
