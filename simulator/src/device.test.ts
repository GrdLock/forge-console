import { describe, expect, it, vi } from "vitest";
import { createFakeDevice, fanFor, noticesFor } from "./device.ts";

describe("fake device", () => {
  it("changes battery, heat and Wi-Fi and tells listeners", () => {
    const d = createFakeDevice();
    const seen = vi.fn();
    d.onStatusChange(seen);
    d.setBattery(12, true);
    d.setTemperature(82);
    d.setWifi(false);
    expect(seen).toHaveBeenCalledTimes(3);
    expect(d.battery()).toEqual({ percent: 12, charging: true });
    expect(d.thermal()).toEqual({ celsius: 82, fanPercent: fanFor(82) });
    expect(d.wifi().connected).toBe(false);
  });

  it("clamps values and stops telling an unsubscribed listener", () => {
    const d = createFakeDevice();
    const seen = vi.fn();
    const off = d.onStatusChange(seen);
    d.setBattery(250);
    expect(d.battery().percent).toBe(100);
    off();
    d.setBattery(-5);
    expect(d.battery().percent).toBe(0);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("delivers button events", () => {
    const d = createFakeDevice();
    const got = vi.fn();
    d.onInput(got);
    d.emit({ type: "button", button: "a", pressed: true });
    expect(got).toHaveBeenCalledWith({ type: "button", button: "a", pressed: true });
  });

  it("fan ramps from 50 to 85 C", () => {
    expect([fanFor(40), fanFor(50), fanFor(67.5), fanFor(85), fanFor(100)]).toEqual([
      0, 0, 50, 100, 100,
    ]);
  });

  it("warns about low battery, heat and no Wi-Fi, but not while charging", () => {
    const d = createFakeDevice({ percent: 10, celsius: 85 });
    d.setWifi(false);
    expect(noticesFor(d.state()).map((n) => n.id)).toEqual(["battery-low", "hot", "offline"]);
    d.setBattery(3);
    expect(noticesFor(d.state())[0]?.id).toBe("battery-critical");
    d.setBattery(3, true);
    expect(noticesFor(d.state()).map((n) => n.id)).toEqual(["hot", "offline"]);
  });
});
