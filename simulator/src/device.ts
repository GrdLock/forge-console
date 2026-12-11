/**
 * The simulator's fake hardware: battery, heat, fan and Wi-Fi you can change with sliders, and a
 * bus for button events. It implements the readable parts of the platform interface.
 */
import type {
  BatteryStatus,
  InputEvent,
  Platform,
  ThermalStatus,
  Unsubscribe,
  WifiStatus,
} from "@forge/platform";
import type { DeviceState } from "@forge/shell/host";

export { type DeviceState, type Notice, noticesFor } from "@forge/shell/host";

export interface FakeDevice extends Required<
  Pick<Platform, "battery" | "wifi" | "thermal" | "onInput" | "onStatusChange">
> {
  state(): DeviceState;
  setBattery(percent: number, charging?: boolean): void;
  setTemperature(celsius: number): void;
  setWifi(connected: boolean, ssid?: string): void;
  /** Send a button or stick event as if the hardware produced it. */
  emit(event: InputEvent): void;
}

/** The fan starts at 50 C and is flat out at 85 C. */
export function fanFor(celsius: number): number {
  return Math.round(Math.min(100, Math.max(0, ((celsius - 50) / 35) * 100)));
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function createFakeDevice(
  initial?: Partial<{ percent: number; celsius: number }>,
): FakeDevice {
  let battery: BatteryStatus = { percent: initial?.percent ?? 80, charging: false };
  let celsius = initial?.celsius ?? 45;
  let wifi: WifiStatus = { connected: true, ssid: "Home Wi-Fi" };
  const inputs = new Set<(e: InputEvent) => void>();
  const changes = new Set<() => void>();
  const changed = () => changes.forEach((fn) => fn());
  const thermal = (): ThermalStatus => ({ celsius, fanPercent: fanFor(celsius) });

  return {
    state: () => ({ battery, thermal: thermal(), wifi }),
    battery: () => battery,
    wifi: () => wifi,
    thermal,
    setBattery(percent, charging = battery.charging) {
      battery = { percent: clamp(Math.round(percent), 0, 100), charging };
      changed();
    },
    setTemperature(c) {
      celsius = clamp(Math.round(c), 20, 105);
      changed();
    },
    setWifi(connected, ssid = "Home Wi-Fi") {
      wifi = connected ? { connected, ssid } : { connected };
      changed();
    },
    onInput(listener): Unsubscribe {
      inputs.add(listener);
      return () => void inputs.delete(listener);
    },
    onStatusChange(listener): Unsubscribe {
      changes.add(listener);
      return () => void changes.delete(listener);
    },
    emit: (event) => inputs.forEach((fn) => fn(event)),
  };
}
