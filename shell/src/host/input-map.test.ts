import { describe, expect, it } from "vitest";
import type { InputEvent } from "@forge/platform";
import { createInputMerger, keyToButton, readPad } from "./input-map.ts";

const pad = (pressed: number[], axes: number[] = [0, 0]) => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })),
  axes,
});

describe("input map", () => {
  it("maps keys and ignores unknown ones", () => {
    expect(keyToButton("Space")).toBe("a");
    expect(keyToButton("ArrowLeft")).toBe("left");
    expect(keyToButton("Backquote")).toBe("talk");
    expect(keyToButton("KeyZ")).toBeUndefined();
  });

  it("reads a gamepad: face buttons, D-pad, talk and a dead-zoned stick", () => {
    const r = readPad(pad([0, 12, 7], [0.1, 0.1]));
    expect([...r.buttons].sort()).toEqual(["a", "talk", "up"]);
    expect(r.stick).toEqual({ x: 0, y: 0 });
    expect(readPad(pad([], [0.9, -0.5])).stick).toEqual({ x: 0.9, y: -0.5 });
  });

  it("reports changes once, even when two sources hold the same button", () => {
    const events: InputEvent[] = [];
    const m = createInputMerger((e) => events.push(e));
    m.set("keyboard", ["a"]);
    m.set("pad", ["a", "b"]);
    m.set("keyboard", []);
    m.set("pad", ["b"]);
    expect(events).toEqual([
      { type: "button", button: "a", pressed: true },
      { type: "button", button: "b", pressed: true },
      { type: "button", button: "a", pressed: false },
    ]);
  });

  it("releases everything when focus is lost", () => {
    const events: InputEvent[] = [];
    const m = createInputMerger((e) => events.push(e));
    m.set("keyboard", ["left", "x"], { x: 1, y: 0 });
    events.length = 0;
    m.releaseAll();
    expect(events.map((e) => e.type)).toEqual(["button", "button", "stick"]);
    expect(m.held().size).toBe(0);
  });
});
