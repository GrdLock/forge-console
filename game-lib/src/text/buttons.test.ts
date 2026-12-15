import { describe, expect, it } from "vitest";
import { BUTTONS } from "../core/input.ts";
import { BUTTON_NAMES, HINT_BUTTONS, INPUT_KINDS, KEYBOARD_KEYS } from "../core/buttons.ts";
import { checkFrameScene } from "../scene/check.ts";
import { formatText, textButtonProblems } from "./table.ts";

const TABLE = {
  back: "Press {btn:back} to go back",
  run: "Hold {btn:b} to run",
  arg: "Press {0} now",
};

describe("button names in hints", () => {
  it("name the key on a keyboard and the button on a pad or the device", () => {
    expect(formatText(TABLE, "back", [], "keyboard")).toBe("Press J to go back");
    expect(formatText(TABLE, "back", [], "gamepad")).toBe("Press B to go back");
    expect(formatText(TABLE, "back", [], "device")).toBe("Press B to go back");
    expect(formatText(TABLE, "run", [], "keyboard")).toBe("Hold J to run");
    expect(formatText(TABLE, "arg", [{ button: "start" }], "keyboard")).toBe("Press Enter now");
    expect(formatText(TABLE, "arg", [{ button: "start" }], "device")).toBe("Press Start now");
  });

  it("every button has a name on every input, and at least one key on a keyboard", () => {
    for (const kind of INPUT_KINDS)
      for (const b of HINT_BUTTONS) expect(BUTTON_NAMES[kind][b], `${kind} ${b}`).toBeTruthy();
    for (const b of BUTTONS) expect(KEYBOARD_KEYS[b].length, b).toBeGreaterThan(0);
    expect(KEYBOARD_KEYS.select.length).toBeGreaterThan(0);
    // a key is one button only
    const seen = new Map<string, string>();
    for (const b of HINT_BUTTONS)
      for (const k of KEYBOARD_KEYS[b]) {
        expect(seen.get(k), k).toBeUndefined();
        seen.set(k, b);
      }
    // Back is the B button: no keys of its own, and named as B is
    expect(KEYBOARD_KEYS.back).toEqual([]);
    for (const kind of INPUT_KINDS) expect(BUTTON_NAMES[kind].back).toBe(BUTTON_NAMES[kind].b);
    expect(BUTTONS).not.toContain("back");
  });

  it("text may not name a button by a fixed name, or name a button that doesn't exist", () => {
    expect(textButtonProblems(TABLE)).toEqual([]);
    expect(textButtonProblems({ a: "Press B to go back" })[0]).toMatch(/fixed name/);
    expect(textButtonProblems({ a: "Hold A to flutter" })[0]).toMatch(/fixed name/);
    expect(textButtonProblems({ a: "press start" })[0]).toMatch(/fixed name/);
    expect(textButtonProblems({ a: "Press {btn:B} or {btn:Start}" })).toEqual([]);
    expect(formatText({ a: "Press {btn:B}" }, "a")).toBe(formatText({ a: "Press {btn:b}" }, "a"));
    expect(textButtonProblems({ a: "Press {btn:zz}" })[0]).toMatch(/names no button/);
    expect(textButtonProblems({ a: "A bird in a tree", b: "Use the map" })).toEqual([]);
  });

  it("the scene check passes button arguments and drops anything else", () => {
    const vocab = {
      text: { hello: "Press {0}" },
      looks: new Set<string>(),
      themes: new Set<string>(),
      backgrounds: new Set<string>(),
      sounds: new Set<string>(),
      music: new Set<string>(),
    };
    const frame = (args: unknown[]) => ({
      type: "frame",
      tick: 1,
      camera: { x: 0, y: 0, zoom: 1, shake: 0 },
      sprites: [],
      tileEdits: [],
      texts: [{ key: "hello", x: 0, y: 0, space: "screen", anchor: "c", size: 20, args }],
      hud: [],
      effects: [],
      sounds: [],
      overlay: { fade: 0, dim: 0 },
    });
    const ok = checkFrameScene(frame([{ button: "back" }]), vocab as never);
    expect(ok.faults).toEqual([]);
    expect(ok.scene?.texts).toHaveLength(1);
    for (const bad of [{ button: "teleport" }, { button: "a", key: "hello" }, { button: 3 }]) {
      const r = checkFrameScene(frame([bad]), vocab as never);
      expect(r.faults.length, JSON.stringify(bad)).toBeGreaterThan(0);
      expect(r.scene?.texts ?? []).toHaveLength(0);
    }
  });
});
