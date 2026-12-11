# Forge

Forge is a handheld game console where you describe a game out loud or in text, play it seconds later, and keep refining it by talking to the device. No PC, no code, no app store. It also plays retro games through RetroArch and Android games through Waydroid.

This is a personal hobby project.

## Status

Phase 0: building the PC simulator and the core software. No hardware has been ordered yet.

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/design.md](docs/design.md) | Full system design: vision, hardware, software, AI pipeline, modes, roadmap |
| [docs/architecture.md](docs/architecture.md) | How the software modules fit together: processes, allowed imports, contracts, kid-mode enforcement |
| [docs/decisions.md](docs/decisions.md) | Every decision made so far, with dates |
| [docs/engine-comparison.md](docs/engine-comparison.md) | Babylon.js vs Three.js vs Godot (and the others considered) |
| [docs/ai-providers.md](docs/ai-providers.md) | Claude subscription sign-in, API keys, offline models |
| [docs/android-and-emulation.md](docs/android-and-emulation.md) | RetroArch and Waydroid plans |
| [docs/testing-without-hardware.md](docs/testing-without-hardware.md) | Simulator, QEMU and VM plan before buying hardware |
| [docs/os-image.md](docs/os-image.md) | The Linux image: what is in it, updates and rollback, how to build and test it |
| [docs/hardware/board-fab-process.md](docs/hardware/board-fab-process.md) | How the board gets made, and how to check it first |
| [docs/claude-workflow.md](docs/claude-workflow.md) | How this project is built with Claude: sessions, models, rules |
| [docs/research/competitors.md](docs/research/competitors.md) | Similar devices and projects |

Concept hardware files (3D model, drawing sheet, board layout sketch) are in [hardware/concept/](hardware/concept/).

## Repo layout

| Folder | Purpose |
| --- | --- |
| `platform/` | The device interface (buttons, mic, battery, Wi-Fi, storage, profile) |
| `simulator/` | Desktop app that mimics the device on a PC |
| `device/` | The app as it runs on the handheld, packaged for the OS image |
| `shell/` | Launcher, adult and kid modes, settings, AI accounts |
| `game-kit/` | Recipe schema, kit parts, auto-test bot |
| `adapters/babylon/` | Runs game recipes on Babylon.js |
| `ai-service/` | Request pipeline, safety filter, AI providers |
| `benchmark/` | The 20 fixed game requests and scoring |
| `emulator/` | RetroArch integration and approved-games list |
| `android/` | Waydroid integration and approved-apps list |
| `os/` | Linux image build (Buildroot; ARM64 and x86-64, tested in QEMU), A/B updates |
| `hardware/` | KiCad, CAD and concept files |

## Credits

The built-in models, sounds and music are CC0 work by Quaternius, Kay Lousberg, Kenney, Zane Little Music, MintoDog and pmiller. Details in [assets/library/LICENSES.md](assets/library/LICENSES.md).

## Development

Needs Node.js 24+ and pnpm.

```
pnpm install
pnpm check   # format, lint, typecheck and tests (what CI runs)
```
