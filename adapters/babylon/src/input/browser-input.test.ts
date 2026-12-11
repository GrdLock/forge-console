import { NO_INPUT } from "@forge/game-kit";
import { describe, expect, it } from "vitest";
import { type BrowserLike, createBrowserInput } from "./browser-input.ts";

type Listener = (e: KeyboardEvent) => void;

function fakeBrowser(pad: Partial<Gamepad> | null = null) {
  const listeners = new Map<string, Listener[]>();
  const browser: BrowserLike = {
    addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type, fn) =>
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((f) => f !== fn),
      ),
    navigator: { getGamepads: () => [pad ? ({ connected: true, ...pad } as Gamepad) : null] },
  };
  const key = (type: "keydown" | "keyup", code: string) =>
    listeners.get(type)?.forEach((fn) => fn({ code, preventDefault: () => {} } as KeyboardEvent));
  return { browser, key, listeners };
}

const buttons = (...down: number[]) =>
  Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), touched: false, value: 0 }));

describe("browser input", () => {
  it("nothing held reads as no input", () => {
    expect(createBrowserInput(fakeBrowser().browser).read()).toEqual(NO_INPUT);
  });

  it("keyboard: WASD/arrows move, Space/J/K/L are A/B/X/Y, Q/E are L/R, Enter is Start", () => {
    const { browser, key } = fakeBrowser();
    const input = createBrowserInput(browser);
    for (const code of [
      "KeyW",
      "ArrowRight",
      "Space",
      "KeyJ",
      "KeyK",
      "KeyL",
      "KeyQ",
      "KeyE",
      "Enter",
    ])
      key("keydown", code);
    expect(input.read()).toEqual({
      stick: { x: 1, y: 1 },
      a: true,
      b: true,
      x: true,
      y: true,
      l: true,
      r: true,
    });
    expect(input.start).toBe(true);
    key("keyup", "Space");
    key("keyup", "KeyW");
    expect(input.read()).toMatchObject({ stick: { x: 1, y: 0 }, a: false });
  });

  it("gamepad: face buttons, shoulders, Start, and stick up is forward", () => {
    const { browser } = fakeBrowser({
      buttons: buttons(0, 1, 2, 3, 4, 5, 9),
      axes: [0.5, -1, 0, 0],
    });
    const input = createBrowserInput(browser);
    expect(input.read()).toEqual({
      stick: { x: 0.5, y: 1 },
      a: true,
      b: true,
      x: true,
      y: true,
      l: true,
      r: true,
    });
    expect(input.start).toBe(true);
  });

  it("gamepad: the D-pad moves and a resting stick inside the dead zone is ignored", () => {
    const { browser } = fakeBrowser({ buttons: buttons(13, 14), axes: [0.1, 0.1, 0, 0] });
    expect(createBrowserInput(browser).read().stick).toEqual({ x: -1, y: -1 });
  });

  it("dispose stops listening", () => {
    const { browser, listeners } = fakeBrowser();
    createBrowserInput(browser).dispose();
    expect([...listeners.values()].flat()).toEqual([]);
  });
});
