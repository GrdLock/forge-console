/**
 * The on-screen keyboard (session 23b). The handheld has none of its own, so pressing a text field
 * (a touch, or A on the D-pad) opens this panel. It only types into a field the screen already
 * has, within that field's length, and sends nothing: the screen's own button does that. A key
 * typed on a real keyboard closes it and goes into the field, which keeps PC testing as it was.
 */
import { h } from "./dom.ts";
import { openLayer, type Extra } from "./nav.ts";

export type Page = "letters" | "symbols" | "digits";

const ROWS: Readonly<Record<Page, readonly string[]>> = {
  letters: ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm,."],
  symbols: ["!@#$%^&*()", "-_=+[]{}\\|", ";:'\"`~<>", "/?,."],
  digits: ["123", "456", "789", "0"],
};

/** The character keys of a page, row by row. */
export function keyRows(page: Page, capitals = false): string[][] {
  return ROWS[page].map((row) => [...(capitals && page === "letters" ? row.toUpperCase() : row)]);
}

export interface Edit {
  readonly value: string;
  readonly caret: number;
}

/** Type over the selection (`text` of "" deletes it, or else the character before the caret). */
export function edit(
  value: string,
  start: number,
  end: number,
  text: string,
  maxLength = Infinity,
): Edit {
  if (!text && start === end) start = Math.max(0, start - 1);
  const room = Math.max(0, maxLength - (value.length - (end - start)));
  const typed = text.slice(0, room);
  if (text && !typed) return { value, caret: end };
  return { value: value.slice(0, start) + typed + value.slice(end), caret: start + typed.length };
}

const TYPABLE = new Set(["", "text", "password", "search", "url", "email", "tel"]);

function typable(el: EventTarget | null): el is HTMLInputElement {
  return (
    el instanceof HTMLInputElement &&
    TYPABLE.has(el.getAttribute("type") ?? "") &&
    !el.disabled &&
    !el.readOnly
  );
}

let close: (() => void) | undefined;

function open(input: HTMLInputElement): void {
  close?.();
  const digitsOnly = input.getAttribute("inputmode") === "numeric";
  const secret = input.type === "password";
  let page: Page = digitsOnly ? "digits" : "letters";
  // a field that wants capitals (the home PC's code) starts locked in them
  let capitals: "off" | "once" | "locked" =
    input.getAttribute("autocapitalize") === "characters" ? "locked" : "off";
  const max = input.maxLength >= 0 ? input.maxLength : Infinity;

  const shown = h("div", { class: "osk-shown" });
  const keys = h("div", { class: "osk-keys" });
  const panel = h(
    "div",
    { class: `osk ${digitsOnly ? "digits" : ""}`, role: "group", "aria-label": "Keyboard" },
    // which field this is, once typing has hidden its hint
    h("div", { class: "osk-line" }, shown, h("small", { class: "muted" }, input.placeholder)),
    keys,
  );

  const show = () => {
    const value = secret ? "•".repeat(input.value.length) : input.value;
    const at = input.selectionStart ?? value.length;
    const caret = h("i", { class: "caret" });
    shown.replaceChildren(
      ...(value
        ? [h("bdi", {}, value.slice(0, at)), caret, h("bdi", {}, value.slice(at))]
        : [caret, h("span", { class: "muted" }, input.placeholder)]),
    );
    // keep the caret in sight in a long value
    shown.querySelector("i")!.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const type = (text: string) => {
    const length = input.value.length;
    const next = edit(
      input.value,
      input.selectionStart ?? length,
      input.selectionEnd ?? length,
      text,
      max,
    );
    if (next.value !== input.value) {
      input.value = next.value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    input.setSelectionRange(next.caret, next.caret);
    if (text && capitals === "once") {
      capitals = "off";
      draw();
    }
    show();
  };

  const shift = () => {
    if (page !== "letters") return;
    capitals = capitals === "off" ? "once" : capitals === "once" ? "locked" : "off";
    draw();
  };
  const turn = () => {
    if (digitsOnly) return;
    page = page === "letters" ? "symbols" : "letters";
    draw();
  };

  const key = (label: string, id: string, press: () => void, kind = "") =>
    h(
      "button",
      { type: "button", class: `osk-key ${kind}`, "data-osk": id, onclick: press },
      label,
    );

  function draw(): void {
    const had = (document.activeElement as HTMLElement | null)?.dataset["osk"];
    const rows = keyRows(page, capitals !== "off").map((row) =>
      h("div", { class: "osk-row" }, ...row.map((c) => key(c, c.toLowerCase(), () => type(c)))),
    );
    const del = key("⌫  X", "del", () => type(""), "wide");
    const done = key("Done", "done", () => shut(), "wide primary");
    if (digitsOnly) rows[3]!.prepend(del);
    if (digitsOnly) rows[3]!.append(done);
    else {
      const caps = capitals === "locked" ? "⇪  L" : "⇧  L";
      rows.push(
        h(
          "div",
          { class: "osk-row" },
          page === "letters" && key(caps, "shift", shift, `wide ${capitals === "off" ? "" : "on"}`),
          key(page === "letters" ? "#+=  R" : "abc  R", "page", turn, "wide"),
          key("space  Y", "space", () => type(" "), "space"),
          del,
          done,
        ),
      );
    }
    keys.replaceChildren(...rows);
    if (had !== undefined) {
      const same = keys.querySelector<HTMLElement>(`[data-osk="${CSS.escape(had)}"]`);
      (same ?? keys.querySelector<HTMLElement>("button"))?.focus();
    }
  }

  const typedOnAKeyboard = (e: KeyboardEvent) => {
    const writes = (e.key.length === 1 && e.key !== " ") || e.key === "Backspace";
    if (!writes) return;
    // not one of the launcher's own keys (x, y, m...): it is text for the field
    e.stopImmediatePropagation();
    // closing first puts the focus back, so the character (or a paste) lands in the field
    shut();
  };

  const extras: Partial<Record<Extra, () => void>> = {
    x: () => type(""),
    y: () => type(" "),
    l: shift,
    r: turn,
    start: () => shut(),
  };
  const release = openLayer({
    root: panel,
    back: () => shut(),
    extra: (which) => extras[which]?.(),
  });

  // the screen can be redrawn under the keyboard; a field that is gone takes no more typing
  const watcher = new MutationObserver(() => {
    if (!input.isConnected) shut();
  });

  function shut(): void {
    if (close !== shut) return;
    close = undefined;
    watcher.disconnect();
    document.removeEventListener("keydown", typedOnAKeyboard, true);
    release();
    panel.remove();
    if (input.isConnected) input.focus();
  }
  close = shut;

  draw();
  const screen = document.getElementById("screen")!;
  screen.append(panel);
  watcher.observe(screen, { childList: true, subtree: true });
  document.addEventListener("keydown", typedOnAKeyboard, true);
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  show();
  keys.querySelector<HTMLElement>(digitsOnly ? '[data-osk="5"]' : '[data-osk="g"]')?.focus();
}

/** Open the keyboard whenever a text field is pressed. */
export function startKeyboard(): void {
  document.addEventListener("click", (e) => {
    if (typable(e.target)) open(e.target);
  });
}
