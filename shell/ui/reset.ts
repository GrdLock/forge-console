/**
 * Factory reset and the recovery code (session 22), adults only. Kid mode has no way here (no
 * tile, and the guard and the shell refuse every request it makes).
 *
 *  - The recovery code: made with the PIN, shown once here and never again, kept by the guard
 *    only as a hash. In recovery it sets a new PIN when the PIN is forgotten, or erases.
 *  - Factory reset: with the PIN (or, with no PIN set, a second press), the console restarts
 *    into recovery, which erases the data partition so nothing can be read back and starts
 *    again at first setup.
 */
import { groupCode } from "../src/recovery-code.ts";
import type { Ask } from "./children.ts";
import { h } from "./dom.ts";

export interface ResetDeps {
  readonly ask: Ask;
  readonly pinSet: boolean;
  readonly toast: (text: string, ok?: boolean) => void;
  readonly go: (screen: "settings" | "reset") => Promise<void>;
}

const pinInput = (placeholder: string) =>
  h("input", { type: "password", inputmode: "numeric", placeholder, maxlength: "8" });

/** The Settings section: whether a code was made, and making a new one with the PIN. */
export async function recoveryCodeSection({ ask, pinSet, go }: ResetDeps): Promise<HTMLElement[]> {
  const out: HTMLElement[] = [
    h("h3", {}, "Recovery code"),
    h(
      "p",
      { class: "muted" },
      "If the PIN is forgotten, the recovery code sets a new one: hold Select, L and R while the console starts. Write it down and keep it away from the console. Kids never see it.",
    ),
  ];
  if (!pinSet) {
    out.push(h("p", {}, "Set a PIN first, then make a recovery code."));
    return out;
  }
  const made = (await ask("recovery.code.state"))?.made ?? false;
  const pin = pinInput("PIN");
  const shown = h("div");
  out.push(
    h(
      "p",
      {},
      made
        ? "A recovery code was made. A new one stops the old one working."
        : "No recovery code yet.",
    ),
    h(
      "div",
      { class: "row" },
      pin,
      h(
        "button",
        {
          class: made ? "" : "primary",
          onclick: async () => {
            const typed = pin.value;
            pin.value = "";
            const r = await ask("recovery.code.make", { pin: typed });
            if (!r) return;
            // shown here once, and gone when this screen is left
            shown.replaceChildren(
              h(
                "div",
                { class: "card codecard" },
                h(
                  "div",
                  { class: "grow" },
                  h("div", { class: "codeshown" }, groupCode(r.code)),
                  h(
                    "p",
                    { class: "muted" },
                    "Write this down now. It isn't shown again, and it isn't kept anywhere you can read it.",
                  ),
                ),
                h(
                  "button",
                  { class: "primary", onclick: () => void go("settings") },
                  "I wrote it down",
                ),
              ),
            );
            shown.querySelector<HTMLElement>("button")?.focus();
          },
        },
        made ? "Make a new code" : "Make a recovery code",
      ),
    ),
    shown,
    h("h3", {}, "Factory reset"),
    h("button", { class: "danger", onclick: () => void go("reset") }, "Erase this console…"),
  );
  return out;
}

/** The Factory reset screen: what goes, then the PIN (or a second press with no PIN). */
export function resetScreen({ ask, pinSet, toast }: ResetDeps): HTMLElement {
  const pin = pinInput("PIN");
  let armed = false;
  let timer: number | undefined;
  const button = h("button", { class: "danger big" }, "Erase everything");
  const note = h("p", { class: "muted" }, "");
  button.addEventListener("click", async () => {
    if (!pinSet && !armed) {
      armed = true;
      button.textContent = "Press again to erase everything";
      timer = window.setTimeout(() => {
        armed = false;
        button.textContent = "Erase everything";
      }, 5000);
      return;
    }
    clearTimeout(timer);
    const typed = pin.value;
    pin.value = "";
    const r = await ask("reset.factory", pinSet ? { pin: typed } : {});
    if (!r) return;
    button.disabled = true;
    note.textContent = "Restarting into recovery to erase…";
    toast("Restarting into recovery to erase.", true);
  });
  return h(
    "div",
    { class: "make-screen" },
    h("h2", {}, "Factory reset"),
    h("p", {}, "This erases, and nothing can bring back:"),
    h(
      "ul",
      {},
      h("li", {}, "every game made or added, and their saves"),
      h("li", {}, "the children, their time and their approved games"),
      h("li", {}, "the PIN, the recovery code, the settings and the AI accounts"),
      h("li", {}, "the Home PC pairing, drawings and history"),
    ),
    h(
      "p",
      { class: "muted" },
      "The console restarts into recovery, erases its storage so none of it can be read back, and starts again at first setup. The system stays. Keep it plugged in; it takes a few minutes.",
    ),
    ...(pinSet ? [h("div", { class: "row" }, pin)] : []),
    h("div", { class: "row" }, button),
    note,
  );
}
