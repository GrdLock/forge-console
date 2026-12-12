/**
 * The keyboard is for testing on a PC, and it must mean the same thing everywhere: the 2D game
 * page reads keys from the library's table, the simulator and the device app from the shell's
 * map. A hint that says "Press J" is only right if J is B in both.
 */
import { BUTTONS, KEYBOARD_KEYS } from "@forge/game-lib";
import { KEY_MAP } from "../shell/src/host/input-map.ts";
import { describe, expect, it } from "vitest";

describe("keyboard keys", () => {
  it("the 2D page's keys are the simulator's keys for every button (J is B)", () => {
    for (const b of [...BUTTONS, "select"] as const)
      for (const code of KEYBOARD_KEYS[b]) expect(KEY_MAP[code], `${code} is ${b}`).toBe(b);
    expect(KEYBOARD_KEYS.b).toContain("KeyJ");
    expect(KEY_MAP.KeyJ).toBe("b");
  });

  it("the simulator has no game key the 2D page doesn't know", () => {
    const page = new Set([...BUTTONS, "select"].flatMap((b) => KEYBOARD_KEYS[b as "a"]));
    for (const [code, button] of Object.entries(KEY_MAP))
      if (button !== "talk") expect(page.has(code), `${code} (${button})`).toBe(true);
  });

  it("Esc and Backspace are not game buttons: Esc leaves a game on a PC", () => {
    expect(KEY_MAP.Escape).toBeUndefined();
    expect(KEY_MAP.Backspace).toBeUndefined();
    for (const keys of Object.values(KEYBOARD_KEYS)) {
      expect(keys).not.toContain("Escape");
      expect(keys).not.toContain("Backspace");
    }
  });
});
