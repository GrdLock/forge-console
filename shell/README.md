# shell

The launcher (Creator OS home), adult and kid modes, settings and the AI accounts screen. Phase 0, session 5. See docs/design.md#adult-and-kid-modes and docs/architecture.md.

- `src/shell.ts`: the one request handler. Kid mode is default-deny (`ACCESS` table); the mode comes from the shell, never the request.
- `src/protocol.ts`: the typed IPC contract (browser-safe).
- `src/pin.ts`, `time-limits.ts`, `library.ts`, `adult-data.ts` (settings, approvals, history), `accounts.ts` (AI providers and encrypted keys).
- Retro games: `retro.list` and `retro.play` (kid mode sees and plays only approved ROMs), and `Shell.retroLaunch(playId)` for the host to start RetroArch. The ROM catalog comes from `@forge/emulator` through `ShellOptions.retro`.
- `ui/`: the launcher screens (vanilla TypeScript, keyboard and gamepad navigation). `dev/server.ts` runs them against the real shell core: `pnpm launcher`.
- Electron main, the game sandbox renderer and `forge-game://` arrive in session 6 with the simulator.

Tests: `src/*.test.ts` (kid-mode restrictions, PIN lockout, time limits, approvals, key store).
