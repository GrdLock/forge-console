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
- **Not covered yet:** PS2 and GameCube; the device pad's real button codes and sound (Phase 1).

### In the OS image (session 9b)

RetroArch 1.22.2 is built from source for the image (`os/package/forge-retroarch`) with `--disable-networking`, so netplay, the online updater, achievements and remote commands are not in the program at all. It draws on Wayland with OpenGL ES, plays through ALSA and reads pads through udev. Only the program is installed; Forge writes its config before every launch.

| System | Core | Licence |
| --- | --- | --- |
| NES | FCEUmm | GPL-2.0+ |
| Super NES | Snes9x | Snes9x licence (non-commercial) |
| Game Boy, Game Boy Color | Gambatte | GPL-2.0 |
| Game Boy Advance | mGBA | MPL-2.0 |
| Mega Drive, Master System, Game Gear | Genesis Plus GX | Non-commercial |
| PC Engine | Beetle PCE Fast | GPL-2.0 |
| PlayStation | PCSX ReARMed | GPL-2.0+ |

Each core is its own package (`os/package/forge-libretro-*`), pinned to one commit of the libretro repository with a sha256, and installed to `/usr/lib/libretro`. N64, Dreamcast and PSP need the real GPU driver and come with the dev board. The two non-commercial licences are fine for a personal device and need another look before anything is ever sold.

- **The wall:** the app starts RetroArch only inside bubblewrap (`emulator/src/sandbox.ts`): no network, the system read-only, and of the data only the game being played, the BIOS folder and that mode's own saves. The other mode's saves aren't in the sandbox. Without `bwrap` the launcher shows no playable retro games.
- **Folders on the device:** game files in `/data/forge/roms/<console>/` and BIOS files in `/data/forge/bios/`, both the adult's. There is no screen for copying them yet (Phase 1); in a dev image they are copied by hand.
- **Kid mode:** the kid's Linux user can't see the ROM folder. For each approved game the root guard puts a hard link in `/data/forge/kid-roms`, and takes it away when the approval goes. The kid's sandbox holds exactly that one file, so kid mode plays single-file games: for PlayStation a `.chd` or `.pbp`, not a `.cue` with separate tracks. Adult mode plays everything.
- **Proved in both VMs** (`pnpm os:test <target> wall`) with a tiny NES program the test writes itself: RetroArch runs as the kid's user, in a network namespace with only loopback, sees one game, and the picture reaches the screen. Sound and a real pad can't be checked in a VM.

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
