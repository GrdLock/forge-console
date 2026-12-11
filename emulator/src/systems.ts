/**
 * The systems Forge knows. The ROM folder has one sub-folder per system, named by `id`
 * (`roms/snes/Game.sfc`), which settles what a file is: `.bin`, `.iso` and `.chd` mean different
 * things on different consoles. PS2 and GameCube are left out: they vary by game on the RK3588
 * (docs/android-and-emulation.md).
 */

export interface SystemInfo {
  /** The folder name under the ROM folder. */
  readonly id: string;
  readonly name: string;
  /** libretro core, without the platform's library extension. */
  readonly core: string;
  /** Lower case, no dot. Only these files are listed. */
  readonly extensions: readonly string[];
}

export const SYSTEMS: readonly SystemInfo[] = [
  { id: "nes", name: "NES", core: "fceumm_libretro", extensions: ["nes", "zip"] },
  { id: "snes", name: "Super NES", core: "snes9x_libretro", extensions: ["sfc", "smc", "zip"] },
  { id: "gb", name: "Game Boy", core: "gambatte_libretro", extensions: ["gb", "zip"] },
  { id: "gbc", name: "Game Boy Color", core: "gambatte_libretro", extensions: ["gbc", "zip"] },
  { id: "gba", name: "Game Boy Advance", core: "mgba_libretro", extensions: ["gba", "zip"] },
  {
    id: "genesis",
    name: "Mega Drive",
    core: "genesis_plus_gx_libretro",
    extensions: ["md", "gen", "smd", "bin", "zip"],
  },
  {
    id: "mastersystem",
    name: "Master System",
    core: "genesis_plus_gx_libretro",
    extensions: ["sms", "zip"],
  },
  {
    id: "gamegear",
    name: "Game Gear",
    core: "genesis_plus_gx_libretro",
    extensions: ["gg", "zip"],
  },
  { id: "pce", name: "PC Engine", core: "mednafen_pce_fast_libretro", extensions: ["pce", "zip"] },
  {
    id: "n64",
    name: "Nintendo 64",
    core: "mupen64plus_next_libretro",
    extensions: ["z64", "n64", "v64"],
  },
  {
    id: "psx",
    name: "PlayStation",
    core: "pcsx_rearmed_libretro",
    extensions: ["cue", "chd", "pbp", "m3u"],
  },
  {
    id: "dreamcast",
    name: "Dreamcast",
    core: "flycast_libretro",
    extensions: ["gdi", "cdi", "chd"],
  },
  { id: "psp", name: "PSP", core: "ppsspp_libretro", extensions: ["iso", "cso", "pbp"] },
];

const BY_ID = new Map(SYSTEMS.map((s) => [s.id, s]));

/** The system for a folder name (case-insensitive), or undefined. */
export const systemByFolder = (folder: string): SystemInfo | undefined =>
  BY_ID.get(folder.toLowerCase());

export const systemById = (id: string): SystemInfo | undefined => BY_ID.get(id);

/** The shared-library extension a libretro core has on this platform. */
export function coreExtension(platform: string = process.platform): string {
  return platform === "win32" ? ".dll" : platform === "darwin" ? ".dylib" : ".so";
}
