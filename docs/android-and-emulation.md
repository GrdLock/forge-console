# Retro emulation and Android games

## Retro games: RetroArch

- Free, open source, one front end for many emulator cores.
- Expected on the RK3588: PS1, N64, Dreamcast and PSP run well; PS2 and GameCube vary by game.
- Load your own game backups (from a PC or microSD).
- Available in **both modes**. In kid mode, only games an adult has approved show up.
- Lives in `emulator/`: RetroArch integration, controller mapping, the approved-games list.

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
