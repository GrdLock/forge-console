/**
 * The Updates screen (session 21), adults only: check, get, install, restart. Each step happens
 * when an adult presses it, and nothing here looks for anything by itself. Kid mode has no way
 * here (no tile, and the guard and the shell refuse every request it makes).
 */
import type { UpdateView } from "../src/protocol.ts";
import { sizeWords } from "../src/ui-logic.ts";
import type { Ask } from "./children.ts";
import { h } from "./dom.ts";

export interface UpdatesDeps {
  readonly ask: Ask;
  /** Draw this screen again. */
  readonly redraw: () => Promise<void>;
  readonly go: (screen: "menu") => Promise<void>;
}

export interface UpdatesScreen {
  screen(): Promise<HTMLElement>;
  /** B and Start: true while there is no leaving this screen (installing, restarting). */
  locked(): boolean;
  /** Leaving for another screen. */
  leave(): void;
}

export function createUpdatesScreen({ ask, redraw, go }: UpdatesDeps): UpdatesScreen {
  let last: UpdateView | undefined;
  let timer: number | undefined;
  /** Counts visits, so nothing from a screen that was left acts later. */
  let visit = 0;

  const stopTimer = () => {
    clearInterval(timer);
    timer = undefined;
  };

  /** Runs one request, then shows where things stand (also after a refusal). */
  async function act(request: () => Promise<unknown>): Promise<void> {
    await request();
    await redraw();
  }

  const button = (label: string, key: string, on: () => void, primary = false, off = false) =>
    h(
      "button",
      { class: primary ? "primary" : "", "data-key": key, disabled: off, onclick: on },
      label,
    );

  function panel(title: string, ...children: (Node | string | false | undefined)[]): HTMLElement {
    return h(
      "div",
      { class: "card upanel" },
      h("div", { class: "grow" }, h("h2", {}, title), ...children),
    );
  }

  const line = (text: string) => h("p", { class: "muted" }, text);

  const actions = (...buttons: HTMLElement[]) => h("div", { class: "uactions" }, ...buttons);

  function bar(v: UpdateView): { track: HTMLElement; show: (next: UpdateView) => void } {
    const fill = h("i", {});
    const show = (next: UpdateView) => {
      const p = next.progress;
      fill.style.width = `${p ? Math.round((p.done / Math.max(1, p.total)) * 100) : 0}%`;
    };
    show(v);
    return { track: h("div", { class: "imtrack" }, fill), show };
  }

  /** Keeps a screen that changes by itself up to date; redraws when the stage changes. */
  function watch(v: UpdateView, show: (next: UpdateView) => void): void {
    timer = window.setInterval(async () => {
      const mine = visit;
      const next = await ask("update.state");
      if (!next || mine !== visit) return;
      last = next;
      if (next.stage !== v.stage || next.paused !== v.paused) {
        stopTimer();
        return redraw();
      }
      show(next);
    }, 500);
  }

  const check = () => void act(() => ask("update.check"));

  function body(v: UpdateView): HTMLElement {
    const version = `This console is version ${v.current}.`;
    const notes = v.notes ? h("p", { class: "unotes" }, v.notes) : undefined;
    const ok = () => {
      const id = v.id;
      if (id) void act(() => ask("update.seen", { id }));
      else void go("menu");
    };
    const blocked = v.blocked ? h("p", { class: "uwarn" }, v.blocked) : undefined;
    const building = v.building
      ? line("A game is still being made. It carries on after the restart.")
      : undefined;
    switch (v.stage) {
      case "idle":
        return panel(
          v.nothing ? "No update found" : "Updates",
          line(version),
          line(
            v.nothing
              ? "Put an update file on the microSD card, or add it on Forge Home's Send page."
              : "Updates come from a microSD card or from Forge Home on your PC.",
          ),
          actions(button(v.nothing ? "Check again" : "Check for updates", "u-check", check, true)),
        );
      case "found":
        return h(
          "div",
          { class: "ulist" },
          line(version),
          ...v.offers.map((offer) =>
            h(
              "div",
              { class: "card" },
              h(
                "div",
                { class: "grow" },
                h("strong", {}, offer.name),
                h(
                  "div",
                  { class: "muted" },
                  `${offer.source === "card" ? "microSD card" : "Home PC"} · ${sizeWords(offer.size)}`,
                ),
              ),
              button(
                "Get it",
                `u-get-${offer.key}`,
                () => void act(() => ask("update.download", { key: offer.key })),
                true,
              ),
            ),
          ),
          actions(button("Check again", "u-again", check)),
        );
      case "downloading": {
        const { track, show } = bar(v);
        watch(v, show);
        return panel(
          "Getting the update",
          track,
          v.paused
            ? h("p", { class: "uwarn" }, v.paused)
            : line("You can leave this screen. It carries on."),
          actions(button("Cancel", "u-cancel", () => void act(() => ask("update.cancel")))),
        );
      }
      case "downloaded":
        return panel(
          "Ready to install",
          line(`${version} The update is checked before anything is changed.`),
          blocked,
          building,
          actions(
            button(
              "Install",
              "u-install",
              () => void act(() => ask("update.install")),
              true,
              Boolean(v.blocked),
            ),
            button("Later", "u-later", () => void go("menu")),
          ),
        );
      case "installing": {
        const { track, show } = bar(v);
        watch(v, show);
        return panel(
          v.to ? `Installing version ${v.to}` : "Checking the update",
          track,
          line("Keep it plugged in and don't switch it off."),
          notes,
        );
      }
      case "ready":
        return panel(
          `Version ${v.to ?? ""} is ready`,
          notes,
          line("It starts when you restart."),
          blocked,
          building,
          actions(
            button(
              "Restart now",
              "u-restart",
              () => void act(() => ask("update.restart")),
              true,
              Boolean(v.blocked),
            ),
            button("Later", "u-later", () => void go("menu")),
          ),
        );
      case "restarting": {
        watch(v, () => undefined);
        // Nothing but this: whoever is holding the console learns no more than that.
        return h(
          "div",
          { class: "updating" },
          h("h2", {}, "The console is updating"),
          h("p", {}, "Don't switch it off."),
        );
      }
      case "updated":
        return panel(
          `Updated to ${v.to ?? v.current}`,
          notes,
          actions(button("OK", "u-ok", ok, true)),
        );
      case "rolled-back":
        return panel(
          `${v.to ?? "The new version"} didn't start`,
          line(`Still on ${v.current}. Nothing was lost.`),
          actions(button("OK", "u-ok", ok, true)),
        );
      case "refused":
        return panel(
          "Not installed",
          h("p", { class: "uwarn" }, v.reason ?? "It couldn't be installed."),
          line(`Still on ${v.current}. Nothing was changed.`),
          actions(button("OK", "u-ok", ok, true)),
        );
    }
  }

  return {
    async screen() {
      stopTimer();
      const mine = ++visit;
      const v = await ask("update.state");
      if (mine !== visit) return h("div", {});
      last = v;
      if (!v) return panel("Updates", line("This console can't update itself."));
      return h(
        "div",
        { class: "updates" },
        v.problem && h("p", { class: "uwarn" }, v.problem),
        body(v),
      );
    },
    locked: () => last?.stage === "installing" || last?.stage === "restarting",
    leave() {
      visit++;
      stopTimer();
      last = undefined;
    },
  };
}
