/**
 * A RetroArch joypad profile for the device's own gamepad ("Forge Console"), made from the same
 * mapping table as the keyboard binds. PC pads use RetroArch's own profiles instead.
 *
 * NOT YET CHECKED ON HARDWARE: the codes are the Linux evdev ones the firmware is meant to
 * report (`DEVICE_EVDEV`); confirm them on the dev board in Phase 1.
 */
import { DEVICE_EVDEV, FORGE_TO_RETROPAD } from "./controls.ts";

export const DEVICE_PAD_NAME = "Forge Console";
export const AUTOCONFIG_FILE = `${DEVICE_PAD_NAME}.cfg`;

export function deviceAutoconfig(): string {
  const lines: [string, string][] = [
    ["input_driver", "udev"],
    ["input_device", DEVICE_PAD_NAME],
    ["input_device_display_name", DEVICE_PAD_NAME],
  ];
  for (const [forge, code] of Object.entries(DEVICE_EVDEV) as [keyof typeof DEVICE_EVDEV, number][])
    lines.push([`input_${FORGE_TO_RETROPAD[forge]}_btn`, String(code)]);
  lines.push(
    ["input_up_btn", "h0up"],
    ["input_down_btn", "h0down"],
    ["input_left_btn", "h0left"],
    ["input_right_btn", "h0right"],
  );
  return `${lines.map(([k, v]) => `${k} = "${v}"`).join("\n")}\n`;
}
