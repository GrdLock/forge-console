<p align="center">
  <img src="docs/images/readme/banner.png" alt="Forge" width="720">
</p>

<p align="center">
  <b>A handheld game console where you make the games.</b><br>
  Describe a game out loud, play it a minute later, and keep changing it by talking to the device.
</p>

<p align="center">
  <a href="https://github.com/GrdLock/forge-console/actions/workflows/ci.yml"><img src="https://github.com/GrdLock/forge-console/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/status-early%20prototype-orange" alt="Status: early prototype">
  <img src="https://img.shields.io/badge/hobby-project-555" alt="Hobby project">
</p>

<p align="center">
  <img src="docs/images/readme/device-orange.png" alt="A 3D concept render of the Forge handheld, showing the home screen" width="820">
</p>

## What is Forge?

Forge is a pocket console built around one idea: **the best game is the one you thought of yourself.**

Hold the big talk button and say *"a dog racing go-karts against other dogs, collecting bones for turbo boosts."* Forge asks a couple of quick questions, shows you the plan, then builds the game while you watch the characters get drawn. A minute or two later you're playing it. Don't like something? *"Make the jumps higher." "Add a boss." "Give my dog a top hat."* The game changes in place.

No PC, no code, no app store. Kids and adults each get their own mode, and it also plays your own retro game backups and Android games.

It's a personal hobby project, built in the open.

## Highlights

What Forge is being built to do. Parts of it work today in the PC simulator and parts are still planned: see [where it is today](#where-it-is-today).

- 🎙️ **Make a game by talking.** Speech is turned into text on the device; your voice never leaves it.
- 🕹️ **2D and 3D, many kinds of game.** Platformers, adventures, racers, shooters, puzzles, horror and more, or describe something completely new.
- 🎨 **Art made for your game.** Characters, levels and backgrounds drawn to fit your idea, or draw your own character on the touchscreen and watch it come to life.
- 🧩 **Games with depth.** Many levels, rising difficulty, unlocks, secrets and saves, not just a single screen.
- 🛡️ **A real kid mode.** PIN-locked, with per-child content settings, time limits and parent-approved games, enforced by the operating system itself.
- 👾 **Plays more than its own games.** Retro games through RetroArch and Android games through Waydroid, with kid mode showing only what an adult approved.
- 🔌 **Works offline too.** A cloud AI model when online; a bigger model on your home PC or a small one on the device when not.
- 🔓 **Open and hackable.** Custom Linux, open designs for the board and shell, and a game format anyone can read.

## A look at the interface

These are design mockups for the next version of the launcher, at the device's real 1280×720 resolution. The covers and characters are placeholders; on the device they're generated for each game.

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme/home.png" alt="Home screen with a 3D carousel of game covers"><br><b>Home.</b> Every game gets its own cover. "Make a game" is always first, and 2D and 3D games sit side by side.</td>
    <td width="50%"><img src="docs/images/readme/create.png" alt="Choosing 2D or 3D and a game type"><br><b>Pick a kind of game.</b> 2D or 3D, then a game type, or "Something else" for anything at all.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/readme/questions.png" alt="Quick questions and the game plan"><br><b>A few quick questions, then the plan.</b> Forge checks the details before building and never copies characters from existing shows: it makes original ones, or brings your own drawing to life.</td>
    <td width="50%"><img src="docs/images/readme/making.png" alt="Progress screen while a game is being made"><br><b>Watch it being made.</b> Real progress, the art appears as it's drawn, and a mini-game to play while you wait.</td>
  </tr>
</table>

## The hardware

<p align="center">
  <img src="docs/images/readme/device-dark.png" alt="3D concept render of the Forge handheld in charcoal" width="49%">
  <img src="docs/images/readme/device-inside.png" alt="See-through render showing the board, fan and battery cells" width="49%">
</p>

A first concept, close in size to a Nintendo Switch Lite but a little thicker to fit a fan. Every dimension is still a placeholder.

| | |
| --- | --- |
| **Processor** | Rockchip RK3588S compute module, 16 GB RAM, Mali-G610 GPU, NPU for on-device AI |
| **Screen** | 5 inch IPS, 1280×720, capacitive touch (for drawing) |
| **Controls** | D-pad, A/B/X/Y, Start/Select, L/R shoulders, and a large talk button with two microphones |
| **Storage** | 64 GB eMMC plus microSD |
| **Power** | Two Li-ion cells in the grips (about 5000 mAh), USB-C charging |
| **Also** | Wi-Fi and Bluetooth, speaker and headphone jack, fan cooling, rumble, motion sensor |
| **Size** | About 200 × 92 × 26.5 mm |

<p align="center">
  <img src="hardware/concept/Forge-drawing.png" alt="Concept drawing sheet: top, front and side views" width="49%">
  <img src="hardware/concept/Forge-board-concept.png" alt="Concept layout of the main board, front and back" width="49%">
</p>

The concept model (STEP and STL), the drawing sheet, the board sketch and an interactive 3D viewer are in [`hardware/concept/`](hardware/concept/).

## How a game gets made

```mermaid
flowchart LR
  A["🎙️ Describe it"] --> B["❓ Quick questions"]
  B --> C["📋 Approve the plan"]
  C --> D["🛠️ Build: code, levels, art"]
  D --> E["🤖 Playtest and fix"]
  E --> F["🎮 Play"]
  F -- "Make it harder!" --> D
```

The AI doesn't write a whole game from scratch each time. Forge has a library of tested game systems (enemies and rivals, levels, puzzles, saves, unlocks, menus, cameras), and the AI mostly writes the parts that make *your* game different: its levels, characters, rules and story. That keeps games reliable, makes them deeper, and keeps the AI cost per game low. Every game is played by a test bot before you see it, and runs in a locked-down sandbox with no network and no file access.

## Safe for kids, by design

- **Adult and kid mode** are separate Linux users on the device. Kid mode can't read the adult's games, settings or AI keys, and the operating system enforces it, not just the app.
- **Leaving kid mode needs the adult's PIN**, with a lockout after wrong tries. Factory reset will ask for it too (planned).
- **Per-child content settings** (planned): start from an age preset, then set scariness, jump scares, violence, blood, dark themes and language separately. Strict is the default.
- **Approved games only:** kid mode shows games the child made and games an adult approved, including retro and Android games.
- **Time limits** per day, and a history of what was played and made.

## Where it is today

| | Phase | Status |
| --- | --- | --- |
| ✅ | **Phase 0: the software on a PC.** Launcher with adult and kid modes, AI game pipeline with several AI providers, game kit and auto-test bot, PC simulator with controller and voice, RetroArch, and the Linux image with signed updates and rollback, tested in virtual machines | Done |
| 🔨 | **Better games.** 2D next to 3D, the game library, reference games for each game type, generated art, guided creation and the new launcher | In progress: see [the plan](docs/game-quality-plan.md) |
| ⬜ | **Phase 1: a dev board.** Real speed on the RK3588, the on-device AI model, Waydroid, flashing and recovery | Next |
| ⬜ | **Phases 2 to 4: custom hardware.** Schematic and board, 3D-printed shell, first units | Later |

Honest note: the games Phase 0 makes are still very simple. Making them worth playing comes before buying any hardware.

This is what the current launcher looks like, running in the Linux image in a virtual machine:

<p align="center">
  <img src="docs/images/os-image-launcher.png" alt="The current launcher running in the x86-64 virtual machine" width="640">
</p>

## Under the hood

| Part | What it uses |
| --- | --- |
| Operating system | Custom Linux built with Buildroot: read-only system, signed A/B updates with automatic rollback, boots straight into the app |
| App | Electron, full screen under a kiosk compositor; the same app runs in the PC simulator |
| Games | Babylon.js for 3D today, each game in its own sandboxed renderer |
| AI | Claude (subscription sign-in or API key), OpenAI, xAI, or a local model through Ollama; main plus fallback |
| Retro and Android | RetroArch in a bubblewrap sandbox with no network; Waydroid |
| Code | TypeScript, pnpm workspaces, Vitest, ESLint, Prettier |

More detail: [design](docs/design.md) · [architecture](docs/architecture.md) · [decisions](docs/decisions.md).

## Try it

You need Node.js 24 or newer and pnpm.

```sh
pnpm install
pnpm simulator     # the device simulator: frame, on-screen buttons, gamepad and mic
```

`FORGE_FAKE_AI=1 pnpm simulator` uses a built-in stand-in AI, so you can try it without an AI account. To use a real one, copy `.env.example` to `.env` and add a key, or sign in with a Claude subscription from the launcher.

Other handy commands:

```sh
pnpm play          # play the sample games in a browser at http://localhost:5173
pnpm make "Make a cat platformer"   # make a game from the command line
pnpm check         # format, lint, typecheck and tests (what CI runs)
```

Building and testing the Linux image in a VM: [docs/os-image.md](docs/os-image.md).

## Repository map

| Folder | What's in it |
| --- | --- |
| `simulator/` | The PC app that looks and acts like the handheld |
| `device/` | The app as it runs on the handheld |
| `shell/` | Launcher, adult and kid modes, settings, AI accounts |
| `game-kit/` | Game format, kit parts and the auto-test bot |
| `adapters/babylon/` | Runs games on Babylon.js |
| `ai-service/` | The AI pipeline, safety filter and AI providers |
| `benchmark/` | Fixed game requests used to measure quality and cost |
| `emulator/` | RetroArch integration |
| `android/` | Waydroid integration |
| `platform/` | The device interface: buttons, mic, battery, storage |
| `os/` | The Linux image build and its VM tests |
| `hardware/` | Concept model, drawings and board files |
| `assets/` | The built-in models, sounds and music, and the logo |

## Docs

| Doc | What it covers |
| --- | --- |
| [Design](docs/design.md) | The whole system: vision, hardware, software, AI pipeline, modes, roadmap |
| [Game quality plan](docs/game-quality-plan.md) | Deeper 2D and 3D games, reference games and the next sessions |
| [Architecture](docs/architecture.md) | How the modules fit together and how kid mode is enforced |
| [Decisions](docs/decisions.md) | Every decision so far, with dates |
| [OS image](docs/os-image.md) | The Linux image, updates and rollback, and its tests |
| [Install and recovery](docs/install-and-recovery.md) | Flashing, updating, factory reset and recovering a broken device |
| [AI providers](docs/ai-providers.md) | Claude subscription sign-in, API keys and offline models |
| [Retro and Android](docs/android-and-emulation.md) | RetroArch and Waydroid |
| [Testing without hardware](docs/testing-without-hardware.md) | The simulator and VM plan before buying hardware |
| [Game format](docs/recipe-format.md) | How games are described today |
| [Benchmark](docs/benchmark.md) | Results of the fixed game requests |
| [Engine comparison](docs/engine-comparison.md) | Babylon.js vs Three.js vs Godot |
| [Board fabrication](docs/hardware/board-fab-process.md) | How the board gets made and checked |
| [Similar projects](docs/research/competitors.md) | Other devices and projects in this space |

## Credits

The built-in 3D models, sounds and music are CC0 work by Quaternius, Kay Lousberg, Kenney, Zane Little Music, MintoDog and pmiller. Details in [assets/library/LICENSES.md](assets/library/LICENSES.md).

Forge is an independent hobby project and isn't affiliated with Nintendo, Rockchip or any other company named here.
