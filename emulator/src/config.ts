/**
 * The RetroArch settings Forge writes before every launch (`retroarch.cfg`, one per mode).
 *
 * Kid mode is the strict one. RetroArch's own menu can load any file on the device, so in kid
 * mode the menu can't be opened (no key, no button combo, kiosk mode on) and the menu entries
 * that load content, change cores or go online are hidden. Without that, an approved list would
 * only guard the launcher, not the emulator. The real wall against network access is the OS
 * (session 9); these settings just don't offer it.
 */
import { join } from "node:path";
import { FORGE_TO_RETROPAD, KEYBOARD_BINDS, type PlayButton } from "./controls.ts";
import type { RetroMode } from "./types.ts";

export interface RetroDirs {
  /** Where the libretro cores live. */
  readonly cores: string;
  /** BIOS files (shared by both modes, never written by RetroArch). */
  readonly bios: string;
  /** Forge's RetroArch data: one folder per mode, and the shared `autoconfig`. */
  readonly data: string;
}

/** The unbound marker RetroArch uses in its config. */
export const UNBOUND = "nul";

/** RetroArch's quit combo "Start + Select", and its menu combo "L1 + R1 + Start + Select". */
const QUIT_COMBO_START_SELECT = "1";
const MENU_COMBO_L1_R1_START_SELECT = "2";
const COMBO_NONE = "0";

/** Where one mode keeps its config, saves and save states. Kid and adult never share these. */
export function modeDirs(data: string, mode: RetroMode, child?: string) {
  // a child's own folder inside kid mode's; the id is checked, so it can't name another place
  const own = mode === "kid" && child !== undefined && /^[a-z0-9]{3,16}$/.test(child);
  const root = own ? join(data, mode, `child-${child}`) : join(data, mode);
  return {
    root,
    config: join(root, "retroarch.cfg"),
    saves: join(root, "saves"),
    states: join(root, "states"),
    screenshots: join(root, "screenshots"),
  };
}

export const autoconfigDir = (data: string) => join(data, "autoconfig");

export interface ConfigOptions {
  readonly mode: RetroMode;
  readonly fullscreen: boolean;
  readonly dirs: RetroDirs;
}

/** RetroArch's config format is `key = "value"`; a value can't carry a quote or a line break. */
const quote = (value: string) => `"${value.replace(/["\r\n]/g, "")}"`;

export function retroConfig({ mode, fullscreen, dirs }: ConfigOptions): string {
  const kid = mode === "kid";
  const d = modeDirs(dirs.data, mode);
  const lines: [string, string][] = [
    // Where things live.
    ["libretro_directory", dirs.cores],
    ["system_directory", dirs.bios],
    ["savefile_directory", d.saves],
    ["savestate_directory", d.states],
    ["screenshot_directory", d.screenshots],
    ["joypad_autoconfig_dir", autoconfigDir(dirs.data)],
    // Never write settings back, so nothing a player changes in the menu sticks.
    ["config_save_on_exit", "false"],
    ["video_fullscreen", String(fullscreen)],
    ["pause_nonactive", "true"],
    ["quit_press_twice", "false"],
    ["confirm_on_exit", "false"],
    // Nothing that talks to the network.
    ["network_cmd_enable", "false"],
    ["network_remote_enable", "false"],
    ["cheevos_enable", "false"],
    // Input: the pad uses its autoconfig profile; the keyboard binds come from the same table.
    ["input_autodetect_enable", "true"],
    ["input_quit_gamepad_combo", QUIT_COMBO_START_SELECT],
    ["input_exit_emulator", "escape"],
  ];

  for (const [forge, key] of Object.entries(KEYBOARD_BINDS) as [PlayButton, string][])
    lines.push([`input_player1_${FORGE_TO_RETROPAD[forge]}`, key]);

  if (kid) {
    lines.push(
      ["input_menu_toggle", UNBOUND],
      ["input_menu_toggle_btn", UNBOUND],
      ["input_menu_toggle_gamepad_combo", COMBO_NONE],
      ["kiosk_mode_enable", "true"],
      ["menu_show_load_content", "false"],
      ["menu_show_load_core", "false"],
      ["menu_show_online_updater", "false"],
      ["menu_show_core_updater", "false"],
      ["menu_show_configurations", "false"],
      ["menu_show_advanced_settings", "false"],
    );
  } else {
    lines.push(
      ["input_menu_toggle", "f1"],
      ["input_menu_toggle_gamepad_combo", MENU_COMBO_L1_R1_START_SELECT],
      ["kiosk_mode_enable", "false"],
    );
  }

  return `${lines.map(([k, v]) => `${k} = ${quote(v)}`).join("\n")}\n`;
}
