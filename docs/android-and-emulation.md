# Retro emulation and Android games

## Retro games: RetroArch

- Free, open source, one front end for many emulator cores.
- Expected on the RK3588: PS1, N64, Dreamcast and PSP run well; PS2 and GameCube vary by game.
- Load your own game backups (from a PC or microSD).
- Available in **both modes**. In kid mode, only games an adult has approved show up.
- Lives in `emulator/`: ROM catalog, controller mapping, the per-mode RetroArch config and the runner. The approved-games list is the shell's (`approved/roms`, adult-owned).

### How it works in Forge (session 8)

- **ROM folder:** one folder per console under `emulator/roms/` in development (a folder on the microSD or the adult's home on the device): `snes`, `nes`, `gb`, `gbc`, `gba`, `genesis`, `mastersystem`, `gamegear`, `pce`, `n64`, `psx`, `dreamcast`, `psp`. The folder names the system; files of other types are ignored. BIOS files go in `emulator/bios/`. Never commit either.
- **Launcher:** "Retro games" on the home screen lists them. An adult sees all and approves or hides each for kids. A kid sees only approved ones, and the kid time limit counts the play.
- **Process:** RetroArch is started with `-L <core> --config <generated cfg> <rom>` for the mode that is playing. Kid mode gets a config with no RetroArch menu. Esc quits, or Start+Select on a pad. Adults open the menu with F1.
- **Controls:** by position (Forge A, the south button, is RetroPad B). Keyboard: arrows, Space, J, K, L, Q, E, Enter, Right Shift. USB pads use RetroArch's own profiles; the device's own pad gets a generated "Forge Console" profile.
- **Not covered yet:** PS2 and GameCube; RetroArch in the OS image, with the sandbox and network wall around it (session 9b); the device pad's real button codes (Phase 1).

### Trying it on the PC simulator

RetroArch isn't bundled. Install it from retroarch.com (or your package manager), download the cores you want (Online Updater), and put a game you own in `emulator/roms/<system>/`. Then:

```powershell
$env:FORGE_RETROARCH = "C:\RetroArch-Win64\retroarch.exe"
$env:FORGE_RETRO_CORES = "C:\RetroArch-Win64\cores"
pnpm simulator
```

Defaults: cores in a `cores` folder next to `retroarch`, BIOS in `emulator/bios/`. `FORGE_ROMS` and `FORGE_BIOS` move the folders. In the simulator RetroArch opens in its own window and takes the keyboard or a USB pad; the on-screen buttons don't reach it.

## Android games: Waydroid (checked 2026-12-10)

Waydroid runs a full Android system in a container on the same Linux, sharing the chip and graphics. Android games appear in the launcher like any other game, with buttons and touch passed through.

### Stores

| Store | Notes |
| --- | --- |
| Google Play | Use the Waydroid image with Google apps, then self-register the device on your Google account (one-time, per device). Some games, especially online games with anti-cheat, check device integrity and may refuse to run; registration does not always take effect the first time |
| Aurora Store | Open-source client that downloads apps from Google Play without Google services; good backup when Play is fussy |
| F-Droid | Free, open-source games and apps only |
| Developer websites | Some publishers offer the game file directly |
| Amazon Appstore | Not an option: discontinued on Android devices on 2025-08-20 |

Docs: https://docs.waydro.id/faq/google-play-certification

### Kid mode

Android apps get around the device's own AI filters and can carry ads and in-app purchases, so in kid mode only adult-approved apps appear and Play purchases need the adult's password.

### Performance and effort

- The RK3588 with 16 GB RAM should handle most mobile games; the heaviest 3D titles may struggle.
- Moderate effort: Waydroid is mature; the work is launcher integration, control mapping and the approval list.
- Can only be properly tested on the dev board in Phase 1 (a PC can't run the ARM version at real speed).
- Lives in `android/`.
