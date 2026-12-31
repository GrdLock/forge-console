/**
 * Signing in to a Claude subscription, on the AI accounts screen (adults only). The console has
 * no browser: it shows the address of Anthropic's sign-in page as a QR code, the owner signs in
 * on their phone, and types the code that page shows.
 */
import type { AccountsView, DataOf, RequestOf, RequestType } from "../src/protocol.ts";
import { h, toast } from "./dom.ts";
import { qrMatrix } from "./qr.ts";

type Ask = <T extends RequestType>(
  type: T,
  fields?: Omit<RequestOf<T>, "type">,
) => Promise<DataOf<T> | undefined>;

export interface ClaudeSection {
  /** The part of the accounts screen about the subscription. */
  section(view: AccountsView): HTMLElement;
  /** Forget a sign-in under way (the screen changed hands). */
  reset(): void;
}

/** A QR code as a picture: whole pixels per square, with the white edge scanners need. */
function qrPicture(text: string): HTMLElement {
  const squares = qrMatrix(text);
  const edge = 4;
  const size = squares.length + edge * 2;
  const px = Math.max(3, Math.floor(400 / size));
  const canvas = h("canvas", {
    width: String(size * px),
    height: String(size * px),
    "aria-label": "QR code of the sign-in address",
  });
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#000";
  squares.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) g.fillRect((x + edge) * px, (y + edge) * px, px, px);
    }),
  );
  return canvas;
}

const SAYS: Record<AccountsView["claude"], string> = {
  none: "Not signed in.",
  "signed-in": "Signed in. Games can be made with your Claude plan.",
  ended: "Your Claude sign-in has ended. Sign in again.",
};

export function createClaudeSection(deps: {
  readonly ask: Ask;
  readonly redraw: () => Promise<void>;
}): ClaudeSection {
  const { ask, redraw } = deps;
  let url: string | undefined;
  let busy = false;

  const start = async () => {
    if (busy) return;
    busy = true;
    toast("Starting Claude's sign-in…", true);
    const out = await ask("claude.start");
    busy = false;
    if (!out) return;
    url = out.url;
    await redraw();
  };

  function signingIn(address: string): HTMLElement {
    const code = h("input", {
      placeholder: "The code from the page",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
    });
    const finish = h("button", { class: "primary" }, "Finish");
    const send = async () => {
      if (busy || !code.value.trim()) return;
      busy = true;
      finish.textContent = "Signing in…";
      const view = await ask("claude.code", { code: code.value.trim() });
      busy = false;
      finish.textContent = "Finish";
      if (!view) return;
      url = undefined;
      toast("Signed in to Claude.", true);
      await redraw();
    };
    finish.addEventListener("click", () => void send());
    code.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") void send();
    });
    return h(
      "div",
      { class: "signin" },
      qrPicture(address),
      h(
        "div",
        { class: "grow" },
        h(
          "ol",
          {},
          h("li", {}, "Scan the code with your phone."),
          h("li", {}, "Sign in with your own Claude account, on Claude's page."),
          h("li", {}, "Type the code that page shows, all of it."),
        ),
        h("div", { class: "row" }, code, finish),
        h(
          "div",
          { class: "row" },
          h("button", { onclick: () => void start() }, "Start again"),
          h(
            "button",
            {
              onclick: async () => {
                url = undefined;
                await ask("claude.cancel");
                await redraw();
              },
            },
            "Cancel",
          ),
        ),
        h("p", { class: "muted address" }, address),
      ),
    );
  }

  return {
    reset() {
      url = undefined;
    },
    section(view) {
      const root = h("div", {}, h("h3", {}, "Claude subscription"));
      if (url) {
        root.append(signingIn(url));
        return root;
      }
      root.append(
        h(
          "div",
          { class: "card" },
          h("div", { class: "grow" }, SAYS[view.claude]),
          h(
            "button",
            {
              class: view.claude === "signed-in" ? "" : "primary",
              onclick: () => void start(),
            },
            view.claude === "none" ? "Sign in to Claude" : "Sign in again",
          ),
          view.claude !== "none" &&
            h(
              "button",
              {
                class: "danger",
                onclick: async () => {
                  if (await ask("claude.signOut")) {
                    toast("Signed out.", true);
                    await redraw();
                  }
                },
              },
              "Sign out",
            ),
        ),
      );
      return root;
    },
  };
}
