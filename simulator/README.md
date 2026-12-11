# simulator

Electron app that mimics the Forge handheld on a PC. Phase 0, session 6. Run it with `pnpm simulator`.

- **Frame** (`frame/`): the 1280×720 screen in a device frame, on-screen D-pad, ABXY, Start, Select, L, R and a Hold to talk button, plus sliders for the fake battery, heat and Wi-Fi. Keyboard and any standard gamepad map to the same buttons (`shell/src/host/input-map.ts`).
- **Launcher** (`../shell/ui`): the real launcher in a view over the screen, talking to shell main through one IPC door that only it may use (`shell/src/host/ipc.ts`).
- **Games** (`../device/game/`): each game runs in its own sandboxed renderer on the Babylon adapter, loading only from `forge-game://game/` (`shell/src/host/game-paths.ts`, `window-options.ts`).
- **Talk button** (`stt/`): the PC mic is recorded in the launcher and turned into text by Whisper tiny.en running locally. The first use downloads the model (about 40 MB, needs the internet once). Audio is never saved or sent anywhere.
- **Data**: `.forge/simulator/` (gitignored), one file per profile.

Test hooks: `FORGE_FAKE_AI=1` (canned AI), `FORGE_FAKE_SPEECH="make a cat game|yes"` (scripted talk results). `pnpm simulator -- --remote-debugging-port=9333` allows driving it over the Chrome DevTools protocol.

The host logic the device app also needs lives in `shell/src/host/` (`@forge/shell/host`), and the game page and preloads in `device/`; the simulator adds the frame, the fake sensors and speech.

See docs/testing-without-hardware.md and docs/architecture.md.
