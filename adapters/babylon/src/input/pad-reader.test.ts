import { describe, expect, it } from "vitest";
import { createPadReader } from "./pad-reader.ts";

function fakeWindow() {
  const handlers = new Map<string, ((e: unknown) => void)[]>();
  const target = {
    addEventListener: (type: string, fn: (e: unknown) => void) =>
      handlers.set(type, [...(handlers.get(type) ?? []), fn]),
  };
  const fire = (type: string, e: object = {}) =>
    handlers.get(type)?.forEach((fn) => fn({ preventDefault() {}, isTrusted: true, ...e }));
  return { target: target as unknown as Window, fire };
}

describe("the keyboard pad reader", () => {
  it("reads a key that is held", () => {
    const w = fakeWindow();
    const pad = createPadReader(w.target);
    w.fire("keydown", { code: "Space" });
    expect(pad.read().a).toBe(true);
    expect(pad.read().a).toBe(true);
    w.fire("keyup", { code: "Space" });
    expect(pad.read().a).toBe(false);
  });

  it("still sees a key pressed and released between two frames, exactly once", () => {
    const w = fakeWindow();
    const pad = createPadReader(w.target);
    w.fire("keydown", { code: "KeyJ" });
    w.fire("keyup", { code: "KeyJ" });
    expect(pad.read().b).toBe(true); // the frame after the tap sees it
    expect(pad.read().b).toBe(false); // and the next one does not
  });

  it("forgets a tap when the window loses focus", () => {
    const w = fakeWindow();
    const pad = createPadReader(w.target);
    w.fire("keydown", { code: "KeyJ" });
    w.fire("keyup", { code: "KeyJ" });
    w.fire("blur");
    expect(pad.read().b).toBe(false);
  });
});
