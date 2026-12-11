# emulator

RetroArch integration. Phase 0, session 8. See docs/android-and-emulation.md. Never commit ROMs or BIOS files.

- `src/scan.ts`: the ROM catalog. The folder is the system (`roms/snes/Game.sfc`); ids are `system/relative/path`; symbolic links are skipped. `systems.ts` lists the consoles, their file types and cores.
- `src/controls.ts`: Forge buttons to RetroPad (by position), keyboard binds and the device's evdev codes. `autoconfig.ts` writes the "Forge Console" joypad profile (unchecked on hardware).
- `src/config.ts`: the `retroarch.cfg` for one mode. Kid mode has no RetroArch menu; saves and states are per mode.
- `src/sandbox.ts`: the bubblewrap arguments that wall RetroArch in on the device: no network, the system read-only, one game (kid) or the game's folder (adult), the BIOS folder and that mode's own saves.
- `src/runner.ts`: starts RetroArch with an argument list (no shell) and reports quit or crashed. With the `sandbox` option it runs only inside bubblewrap, and not at all when `bwrap` is missing. `createRetro` in `index.ts` joins the catalog and the runner.
- The approved list is not here: the shell owns it (`approved/roms`) and decides who may play what. This module may import only `@forge/platform` (lint).
