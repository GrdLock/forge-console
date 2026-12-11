# device

The Electron app that runs on the handheld: the launcher full screen, with each game in its own sandboxed view over it. The same shell, game kit, adapter and AI service as the simulator, without the device frame and fake sensors. Phase 0, sessions 9 and 9b.

- `pnpm device:build` packages it into `device/dist/app/` (main process, preloads, the launcher and game pages, the asset library, and the helpers `ai.mjs`, `guard.mjs` and `guardctl.mjs`). The OS image (`os/`) installs that folder as `/opt/forge/app`.
- `pnpm device` builds it and runs it in a window on the PC, with data in `.forge/device/`. `FORGE_FAKE_AI=1` uses the canned AI. Retro games work here as in the simulator (`FORGE_RETROARCH`, `FORGE_RETRO_CORES`).

Parts:

- `electron/main.ts`: the kiosk window, the shell door (only the launcher may use it), the game view and its `forge-game://game/` handler serving built files only. Everything the launcher or a game could ask the browser for (camera, mic, location and so on) is denied.
- `electron/*-preload.ts`: the launcher and game bridges, shared with the simulator.
- `game/`: the game renderer page (Babylon adapter), shared with the simulator.
- `src/linux-platform.ts`: battery, heat and network read from Linux; data under `FORGE_DATA` (`/data/forge/<mode>/store` on the device), readable only by that mode's user. The kid store is shared with the adult's user through the kid's group.
- `helper/guard.ts` and `src/guard-host.ts`: the root helper of the OS image. It serves the shell's guard (`@forge/shell/guard`) on three sockets systemd hands it, one per caller, keeps its records in a root-only folder, keeps the kid's ROM folder in step with the approved list (`src/rom-mirror.ts`) and starts and stops the two app sessions (`src/sessions.ts`). It may not import Electron, the AI service or the game kit (lint).
- `helper/ai.ts`: the AI service as its own process. Started by the app as a utility process on a PC; in the image a systemd service of its own user, serving one socket per mode and asking the guard for the keys.
- `helper/guardctl.ts`: sends one request to a socket and prints the answer. For the VM tests; left out of release images.
- `src/socket-channel.ts`, `src/listen-fds.ts`: one JSON message per line over a Unix socket, with size and queue limits, and the sockets systemd passes in.
- `src/retro.ts`: where RetroArch is. In the image it is always run in its bubblewrap sandbox.
- `src/health.ts`: writes the ready file once the launcher has answered; the OS uses it to mark an update good.

How the app runs depends on `FORGE_GUARD_SOCKET`. Set (the OS image): it is one of the two sessions, asks the guard which, and uses the guard and the AI service over its sockets. Not set (`pnpm device` on a PC): the guard runs inside the app and the AI service is a utility process it starts.

Not here yet: the talk button and speech, and Claude sign-in (the app says it isn't available). They work in the simulator; the device versions come with the dev board.

See [docs/os-image.md](../docs/os-image.md) and [docs/architecture.md](../docs/architecture.md).
