import { describe, expect, it } from "vitest";
import { deviceAutoconfig } from "./autoconfig.ts";
import { type RetroDirs, UNBOUND, modeDirs, retroConfig } from "./config.ts";
import {
  DEVICE_EVDEV,
  FORGE_TO_RETROPAD,
  KEYBOARD_BINDS,
  RETROPAD_BUTTONS,
  type PlayButton,
} from "./controls.ts";

const dirs: RetroDirs = { cores: "/cores", bios: "/bios", data: "/data" };

/** The settings in a config, as a map. */
function parse(cfg: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of cfg.trim().split("\n")) {
    const m = /^(\S+) = "(.*)"$/.exec(line);
    if (!m) throw new Error(`bad line: ${line}`);
    out[m[1]!] = m[2]!;
  }
  return out;
}

describe("controller mapping", () => {
  it("maps every play button to a different RetroPad button, covering all of them", () => {
    const mapped = Object.values(FORGE_TO_RETROPAD);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect([...mapped].sort()).toEqual([...RETROPAD_BUTTONS].sort());
  });

  it("maps by position: the south Forge A is RetroPad B", () => {
    expect(FORGE_TO_RETROPAD.a).toBe("b");
    expect(FORGE_TO_RETROPAD.b).toBe("a");
    expect(FORGE_TO_RETROPAD.x).toBe("y");
    expect(FORGE_TO_RETROPAD.y).toBe("x");
  });

  it("binds one distinct key per button, matching the simulator's keys", () => {
    const keys = Object.values(KEYBOARD_BINDS);
    expect(new Set(keys).size).toBe(keys.length);
    expect(KEYBOARD_BINDS).toMatchObject({ a: "space", start: "enter", select: "rshift", l: "q" });
  });
});

describe("retroarch.cfg", () => {
  const kid = parse(retroConfig({ mode: "kid", fullscreen: true, dirs }));
  const adult = parse(retroConfig({ mode: "adult", fullscreen: true, dirs }));

  it("keeps kid mode out of RetroArch's own menu", () => {
    expect(kid.input_menu_toggle).toBe(UNBOUND);
    expect(kid.input_menu_toggle_btn).toBe(UNBOUND);
    expect(kid.input_menu_toggle_gamepad_combo).toBe("0");
    expect(kid.kiosk_mode_enable).toBe("true");
    for (const entry of [
      "menu_show_load_content",
      "menu_show_load_core",
      "menu_show_online_updater",
      "menu_show_core_updater",
      "menu_show_configurations",
    ])
      expect(kid[entry]).toBe("false");
  });

  it("lets an adult open the menu", () => {
    expect(adult.input_menu_toggle).toBe("f1");
    expect(adult.input_menu_toggle_gamepad_combo).not.toBe("0");
    expect(adult.kiosk_mode_enable).toBe("false");
  });

  it("lets both modes quit with Escape or Start + Select", () => {
    for (const cfg of [kid, adult]) {
      expect(cfg.input_exit_emulator).toBe("escape");
      expect(cfg.input_quit_gamepad_combo).toBe("1");
      expect(cfg.confirm_on_exit).toBe("false");
    }
  });

  it("turns the network features off and never saves settings back, in both modes", () => {
    for (const cfg of [kid, adult]) {
      expect(cfg.network_cmd_enable).toBe("false");
      expect(cfg.network_remote_enable).toBe("false");
      expect(cfg.cheevos_enable).toBe("false");
      expect(cfg.config_save_on_exit).toBe("false");
    }
  });

  it("keeps saves and states apart per mode", () => {
    expect(kid.savefile_directory).not.toBe(adult.savefile_directory);
    expect(kid.savestate_directory).not.toBe(adult.savestate_directory);
    expect(kid.savefile_directory).toBe(modeDirs("/data", "kid").saves);
    expect(adult.savestate_directory).toBe(modeDirs("/data", "adult").states);
    expect(kid.system_directory).toBe(adult.system_directory);
  });

  it("writes the keyboard binds from the mapping table", () => {
    for (const [forge, key] of Object.entries(KEYBOARD_BINDS) as [PlayButton, string][])
      expect(kid[`input_player1_${FORGE_TO_RETROPAD[forge]}`]).toBe(key);
  });

  it("follows the full-screen flag", () => {
    const window = parse(retroConfig({ mode: "kid", fullscreen: false, dirs }));
    expect(window.video_fullscreen).toBe("false");
    expect(kid.video_fullscreen).toBe("true");
  });

  it("can't be broken out of by a quote or line break in a path", () => {
    const cfg = retroConfig({
      mode: "kid",
      fullscreen: true,
      dirs: { ...dirs, bios: '/b"\nkiosk_mode_enable = "false' },
    });
    expect(parse(cfg).kiosk_mode_enable).toBe("true");
  });
});

describe("device gamepad profile", () => {
  it("assigns each RetroPad button the evdev code of its Forge button", () => {
    const cfg = parse(deviceAutoconfig());
    expect(cfg.input_device).toBe("Forge Console");
    for (const [forge, code] of Object.entries(DEVICE_EVDEV))
      expect(cfg[`input_${FORGE_TO_RETROPAD[forge as keyof typeof DEVICE_EVDEV]}_btn`]).toBe(
        String(code),
      );
    expect(cfg.input_up_btn).toBe("h0up");
  });
});

describe("per-child folders (session 18)", () => {
  it("gives each child their own saves and states, and the first child keeps the old folder", () => {
    const old = modeDirs("/data", "kid");
    const a = modeDirs("/data", "kid", "c1a2b3c4d");
    const b = modeDirs("/data", "kid", "c5e6f7a8b");
    expect(a.saves).not.toBe(old.saves);
    expect(a.saves).not.toBe(b.saves);
    expect(a.states).not.toBe(b.states);
    // an id that could name another place is ignored
    expect(modeDirs("/data", "kid", "../adult").saves).toBe(old.saves);
    // adults have no children: the id changes nothing
    expect(modeDirs("/data", "adult", "c1a2b3c4d").saves).toBe(modeDirs("/data", "adult").saves);
  });
});
