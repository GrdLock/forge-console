import { describe, expect, it } from "vitest";
import { deviceWindowOptions, isWindowed } from "./window.ts";

describe("device window", () => {
  it("is a kiosk on the device: full screen, no frame, can't be closed or moved", () => {
    expect(deviceWindowOptions(false)).toMatchObject({
      fullscreen: true,
      kiosk: true,
      frame: false,
      closable: false,
      movable: false,
    });
  });

  it("lets the compositor size the kiosk window, so it fills any screen", () => {
    expect(deviceWindowOptions(false)).not.toHaveProperty("resizable");
  });

  it("is an ordinary 1280x720 window when tried on a PC", () => {
    const w = deviceWindowOptions(true);
    expect(w).toMatchObject({ width: 1280, height: 720, resizable: false });
    expect(w).not.toHaveProperty("kiosk");
  });

  it("runs in a window only when asked for by name", () => {
    expect(isWindowed({})).toBe(false);
    expect(isWindowed({ FORGE_WINDOWED: "0" })).toBe(false);
    expect(isWindowed({ FORGE_WINDOWED: "true" })).toBe(false);
    expect(isWindowed({ FORGE_WINDOWED: "1" })).toBe(true);
  });
});
