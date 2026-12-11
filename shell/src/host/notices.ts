/** The warnings the launcher shows for what the hardware reports (battery, heat, Wi-Fi). */
import type { BatteryStatus, ThermalStatus, WifiStatus } from "@forge/platform";

export interface DeviceState {
  readonly battery: BatteryStatus;
  readonly thermal: ThermalStatus;
  readonly wifi: WifiStatus;
}

export interface Notice {
  readonly id: "battery-low" | "battery-critical" | "hot" | "offline";
  readonly text: string;
}

export function noticesFor(s: DeviceState): Notice[] {
  const out: Notice[] = [];
  if (!s.battery.charging && s.battery.percent <= 5) {
    out.push({ id: "battery-critical", text: "Battery almost empty. Plug in now." });
  } else if (!s.battery.charging && s.battery.percent <= 15) {
    out.push({ id: "battery-low", text: "Battery is low. Time to charge." });
  }
  if (s.thermal.celsius >= 80) out.push({ id: "hot", text: "Forge is hot. Let it rest." });
  if (!s.wifi.connected)
    out.push({ id: "offline", text: "No Wi-Fi. Making games needs internet." });
  return out;
}
