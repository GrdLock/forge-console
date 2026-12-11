# device

The Electron app that runs on the handheld: the launcher full screen, with each game in its own sandboxed view over it. The same shell, game kit, adapter and AI service as the simulator, without the device frame and fake sensors. Phase 0, session 9.

- `pnpm device:build` packages it into `device/dist/app/` (main process, preloads, the launcher and game pages, the asset library). The OS image (`os/`) installs that folder as `/opt/forge/app`.
- `pnpm device` builds it and runs it in a window on the PC, with data in `.forge/device/`. `FORGE_FAKE_AI=1` uses the canned AI.

Parts:

- `electron/main.ts`: the kiosk window, the shell door (only the launcher may use it), the game view and its `forge-game://game/` handler serving built files only. Everything the launcher or a game could ask the browser for (camera, mic, location and so on) is denied.
- `electron/*-preload.ts`: the launcher and game bridges, shared with the simulator.
- `game/`: the game renderer page (Babylon adapter), shared with the simulator.
- `src/linux-platform.ts`: battery, heat and network read from Linux; data under `FORGE_DATA` (`/data/forge/store` on the device), readable only by the app's user.
- `src/health.ts`: writes the ready file once the launcher has answered; the OS uses it to mark an update good.

Not here yet: the talk button and speech, Claude sign-in (the app says it isn't available) and retro games. They work in the simulator; the device versions come with session 9b and the dev board.

See [docs/os-image.md](../docs/os-image.md) and [docs/architecture.md](../docs/architecture.md).
