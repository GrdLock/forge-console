/**
 * The row of button hints at the bottom of the creation screens (the mockups' "B Back", "A Next"):
 * a round key and what it does. Each is a real button, so the D-pad can reach it and a tap acts.
 */
import { h } from "./dom.ts";

export interface Hint {
  readonly key: "A" | "B" | "X" | "Y";
  readonly text: string;
  readonly on: () => void;
  /** The one that goes on: the accent key. */
  readonly go?: boolean;
  readonly disabled?: boolean;
  readonly dataKey?: string;
}

export function hintButton(x: Hint): HTMLElement {
  return h(
    "button",
    {
      class: `keyhint hintbtn ${x.go ? "go" : ""}`,
      ...(x.dataKey ? { "data-key": x.dataKey } : {}),
      disabled: !!x.disabled,
      onclick: x.on,
    },
    h("span", { class: "k" }, x.key),
    x.text,
  );
}

/** A tip on the left and the hints on the right. */
export function hintRow(tip: string, ...hints: (Hint | false)[]): HTMLElement {
  return h(
    "div",
    { class: "mkfoot" },
    h("span", { class: "tip" }, tip),
    h("span", { class: "grow" }),
    h("div", { class: "hintbar" }, ...hints.flatMap((x) => (x ? [hintButton(x)] : []))),
  );
}
