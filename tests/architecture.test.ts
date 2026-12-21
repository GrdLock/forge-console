/**
 * Proves the module-boundary lint rules in eslint.config.js actually fire,
 * so a config change can't silently drop CLAUDE.md rule 2 or the layering in
 * docs/architecture.md.
 */
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

/** Lint one line of code as if it lived at `filePath`; return the boundary violations. */
async function boundaryErrors(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\nexport {};\n`, { filePath });
  return (result?.messages ?? [])
    .filter((m) => m.ruleId === "no-restricted-imports")
    .map((m) => m.message);
}

const cases: { file: string; code: string; allowed: boolean; why: string }[] = [
  // The home PC helper and its protocol (session 19)
  {
    file: "home-link/src/client.ts",
    code: 'import "node:tls";',
    allowed: true,
    why: "home-link talks TLS and UDP with Node's own modules",
  },
  {
    file: "home-link/src/client.ts",
    code: 'import "@forge/platform";',
    allowed: false,
    why: "home-link imports nothing from Forge",
  },
  {
    file: "pc-helper/src/server/server.ts",
    code: 'import "@forge/home-link";',
    allowed: true,
    why: "the helper serves the shared protocol",
  },
  {
    file: "pc-helper/src/server/server.ts",
    code: 'import "@forge/ai-service";',
    allowed: false,
    why: "the helper proxies to Ollama; it doesn't run the make pipeline until Studio (session 24)",
  },
  {
    file: "pc-helper/electron/main.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "the helper is not the handheld's app",
  },
  {
    file: "pc-helper/src/ollama/manager.ts",
    code: 'import "openai";',
    allowed: false,
    why: "the helper forwards bytes to Ollama; it has no provider SDK",
  },
  {
    file: "ai-service/src/providers/home.ts",
    code: 'import "@forge/home-link";',
    allowed: true,
    why: "the AI service is the handheld's one program with a network: it pairs and fetches",
  },
  {
    file: "ai-service/src/providers/home.ts",
    code: 'import "@forge/pc-helper";',
    allowed: false,
    why: "nothing in Forge imports the helper app",
  },
  {
    file: "device/helper/guard.ts",
    code: 'import "@forge/pc-helper";',
    allowed: false,
    why: "nothing in Forge imports the helper app",
  },
  // The painting kit (session 15)
  {
    file: "art-kit/src/kit.ts",
    code: 'import "@forge/game-lib";',
    allowed: false,
    why: "the painting kit stands alone",
  },
  {
    file: "art-kit/src/kit.ts",
    code: 'import "node:zlib";',
    allowed: false,
    why: "the painting kit runs anywhere, with no Node built-ins",
  },
  {
    file: "ai-service/src/art/core.ts",
    code: 'import "@forge/art-kit";',
    allowed: true,
    why: "the AI service paints",
  },
  {
    file: "shell/src/library.ts",
    code: 'import "@forge/art-kit";',
    allowed: false,
    why: "the shell only checks finished pictures",
  },
  {
    file: "adapters/pixi/src/images.ts",
    code: 'import "@forge/art-kit";',
    allowed: false,
    why: "an adapter draws files, it doesn't paint them",
  },
  // Engine imports (CLAUDE.md rule 2)
  {
    file: "adapters/babylon/src/scene.ts",
    code: 'import "@babylonjs/core";',
    allowed: true,
    why: "the adapter owns the engine",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "game-kit is engine-neutral",
  },
  {
    file: "shell/src/launcher.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "only adapters touch the engine",
  },
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "three";',
    allowed: false,
    why: "only adapters touch the engine",
  },
  {
    file: "simulator/src/frame.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "only adapters touch the engine",
  },
  {
    file: "game-kit/src/kit.test.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "tests keep the engine ban",
  },
  {
    file: "device/game/main.ts",
    code: 'import "@babylonjs/core/scene.js";',
    allowed: false,
    why: "the game page reaches the engine only through the adapter",
  },
  {
    file: "device/game/main.ts",
    code: 'import "@forge/adapter-babylon/browser";',
    allowed: true,
    why: "the game page composes the adapter and the kit",
  },
  {
    file: "device/electron/main.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "only adapters touch the engine",
  },
  {
    file: "simulator/electron/main.ts",
    code: 'import "@forge/shell";',
    allowed: true,
    why: "the simulator hosts the shell",
  },
  {
    file: "simulator/electron/main.ts",
    code: 'import "@anthropic-ai/sdk";',
    allowed: false,
    why: "only ai-service talks to AI providers",
  },

  // PixiJS draws 2D games, and only adapters (and a spike's render/ folder) may import it
  {
    file: "adapters/pixi/src/renderer.ts",
    code: 'import "pixi.js";',
    allowed: true,
    why: "the 2D adapter owns PixiJS",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "pixi.js";',
    allowed: false,
    why: "game-kit is engine-neutral",
  },
  {
    file: "device/game/main.ts",
    code: 'import "pixi.js";',
    allowed: false,
    why: "the game page reaches an engine only through an adapter",
  },
  {
    file: "shell/src/launcher.ts",
    code: 'import "@pixi/tilemap";',
    allowed: false,
    why: "only adapters touch an engine",
  },
  {
    file: "spikes/dog-race/src/race.ts",
    code: 'import "pixi.js";',
    allowed: false,
    why: "a spike's simulation is engine-neutral, as the library will be",
  },
  {
    file: "spikes/dog-race/render/renderer.ts",
    code: 'import "pixi.js";',
    allowed: true,
    why: "a spike's render folder may draw with an engine",
  },
  {
    file: "spikes/dog-race/render/renderer.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "a spike stands alone",
  },
  {
    file: "shell/src/shell.ts",
    code: 'import "@forge/spike-dog-race";',
    allowed: false,
    why: "nothing imports a spike",
  },
  {
    file: "device/helper/guard.ts",
    code: 'import "@forge/spike-dog-race";',
    allowed: false,
    why: "nothing imports a spike",
  },

  // game-lib is engine-neutral and runs in a worker, the bot and the shell
  {
    file: "game-lib/src/platformer/player.ts",
    code: 'import "pixi.js";',
    allowed: false,
    why: "game-lib is engine-neutral",
  },
  {
    file: "game-lib/src/host/worker.ts",
    code: 'import "node:fs";',
    allowed: false,
    why: "game-lib runs in a worker: no Node built-ins",
  },
  {
    file: "game-lib/src/host/worker.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "game-lib imports no Forge modules",
  },
  {
    file: "game-lib/src/host/worker.ts",
    code: 'import "ses";',
    allowed: true,
    why: "the worker host hardens the worker with SES",
  },
  {
    file: "adapters/pixi/src/index.ts",
    code: 'import "@forge/game-lib";',
    allowed: true,
    why: "the 2D adapter draws game-lib scenes",
  },
  {
    file: "adapters/pixi/src/index.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "each adapter has only its own engine",
  },
  {
    file: "adapters/babylon/src/scene.ts",
    code: 'import "pixi.js";',
    allowed: false,
    why: "each adapter has only its own engine",
  },
  {
    file: "adapters/pixi/src/index.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "adapters import only game-kit and game-lib",
  },
  {
    file: "shell/src/library.ts",
    code: 'import "@forge/game-lib";',
    allowed: true,
    why: "the shell checks game packages with the library",
  },
  {
    file: "device/game/main.ts",
    code: 'import "@forge/adapter-pixi";',
    allowed: true,
    why: "the game page composes an adapter and the library",
  },
  {
    file: "games/lumi/src/main.ts",
    code: 'import "forge:lib";',
    allowed: true,
    why: "a game's code uses the library",
  },
  {
    file: "games/lumi/src/boss.ts",
    code: 'import "./main.ts";',
    allowed: true,
    why: "a game's modules import each other",
  },
  {
    file: "games/lumi/src/main.ts",
    code: 'import "node:fs";',
    allowed: false,
    why: "a game's code may import only the library and its own modules",
  },
  {
    file: "games/lumi/src/main.ts",
    code: 'import "pixi.js";',
    allowed: false,
    why: "a game's code may import only the library and its own modules",
  },
  {
    file: "games/lumi/src/main.ts",
    code: 'import "@forge/game-lib";',
    allowed: false,
    why: "a game's code reaches the library only as forge:lib",
  },

  // game-kit is the bottom layer and must run anywhere
  {
    file: "shell/src/shell.ts",
    code: 'import "@forge/adapter-babylon";',
    allowed: false,
    why: "games run in their own sandboxed renderer, not in the shell",
  },
  {
    file: "shell/src/shell.ts",
    code: 'import "@forge/game-kit";',
    allowed: true,
    why: "the shell validates recipes with the kit",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "node:fs";',
    allowed: false,
    why: "no Node built-ins in game-kit",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "path";',
    allowed: false,
    why: "no Node built-ins in game-kit",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "@forge/ai-service";',
    allowed: false,
    why: "game-kit imports no Forge modules",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "@forge/platform";',
    allowed: false,
    why: "game-kit imports no Forge modules",
  },

  // ai-service
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "ai-service doesn't depend on the shell",
  },
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "@forge/adapter-babylon";',
    allowed: false,
    why: "ai-service doesn't depend on adapters",
  },
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "@forge/game-kit";',
    allowed: true,
    why: "ai-service validates recipes with game-kit",
  },
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "@forge/game-lib";',
    allowed: true,
    why: "ai-service builds, checks and playtests game packages with game-lib",
  },
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "node:crypto";',
    allowed: true,
    why: "ai-service runs in Node",
  },

  {
    file: "ai-service/src/providers/claude.ts",
    code: 'import "@anthropic-ai/sdk";',
    allowed: true,
    why: "ai-service is the only process that talks to AI providers",
  },
  {
    file: "ai-service/src/providers/openai-compatible.ts",
    code: 'import "openai";',
    allowed: true,
    why: "ai-service is the only process that talks to AI providers",
  },
  {
    file: "shell/src/launcher.ts",
    code: 'import "@anthropic-ai/sdk";',
    allowed: false,
    why: "only ai-service holds keys and calls providers",
  },
  {
    file: "adapters/babylon/src/scene.ts",
    code: 'import "openai";',
    allowed: false,
    why: "games never talk to AI providers",
  },
  {
    file: "game-kit/src/kit.ts",
    code: 'import "@anthropic-ai/claude-agent-sdk";',
    allowed: false,
    why: "game-kit never talks to AI providers",
  },

  // adapters
  {
    file: "adapters/babylon/src/scene.ts",
    code: 'import "@forge/game-kit";',
    allowed: true,
    why: "adapters run recipes",
  },
  {
    file: "adapters/babylon/src/scene.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "adapters import only game-kit",
  },
  {
    file: "adapters/babylon/src/scene.ts",
    code: 'import "@forge/platform";',
    allowed: false,
    why: "adapters import only game-kit",
  },

  // emulator (RetroArch): finds ROMs and runs a native process, nothing more
  {
    file: "emulator/src/runner.ts",
    code: 'import "@forge/platform";',
    allowed: true,
    why: "the emulator may use the device interface",
  },
  {
    file: "emulator/src/runner.ts",
    code: 'import "node:child_process";',
    allowed: true,
    why: "the emulator starts RetroArch as a process",
  },
  {
    file: "emulator/src/runner.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "the shell uses the emulator, not the other way round",
  },
  {
    file: "emulator/src/runner.ts",
    code: 'import "@forge/game-kit";',
    allowed: false,
    why: "the emulator has nothing to do with recipes",
  },
  {
    file: "emulator/src/runner.ts",
    code: 'import "@forge/ai-service";',
    allowed: false,
    why: "the emulator never calls the AI service",
  },
  {
    file: "emulator/src/runner.ts",
    code: 'import "@babylonjs/core";',
    allowed: false,
    why: "only adapters touch the engine",
  },
  {
    file: "emulator/src/runner.test.ts",
    code: 'import "@forge/shell";',
    allowed: false,
    why: "tests keep the layering",
  },
  {
    file: "shell/src/shell.ts",
    code: 'import type { RomCatalog } from "@forge/emulator";',
    allowed: true,
    why: "the shell lists and approves ROMs through the emulator's catalog",
  },
  {
    file: "ai-service/src/pipeline.ts",
    code: 'import "@forge/emulator";',
    allowed: false,
    why: "ai-service doesn't depend on the emulator",
  },

  // simulator
  {
    file: "shell/src/launcher.ts",
    code: 'import "@forge/simulator";',
    allowed: false,
    why: "the shell depends on platform, not the simulator",
  },
  {
    file: "shell/src/launcher.ts",
    code: 'import "@forge/platform";',
    allowed: true,
    why: "the shell talks to the device through platform",
  },
  {
    file: "device/electron/main.ts",
    code: 'import "@forge/simulator";',
    allowed: false,
    why: "the device app is production code: it depends on platform, not the simulator",
  },
  {
    file: "device/src/linux-platform.ts",
    code: 'import "@forge/simulator";',
    allowed: false,
    why: "the device's platform is the real one, not the simulator's",
  },
  {
    file: "device/electron/main.ts",
    code: 'import "@forge/shell/host";',
    allowed: true,
    why: "the device app hosts the shell with the same sandbox code as the simulator",
  },
  {
    file: "device/electron/main.ts",
    code: 'import "@anthropic-ai/sdk";',
    allowed: false,
    why: "only ai-service talks to AI providers",
  },
  {
    file: "device/electron/main.ts",
    code: 'import "@forge/benchmark";',
    allowed: false,
    why: "the benchmark is a PC tool",
  },
  {
    file: "device/src/rom-mirror.ts",
    code: 'import "@forge/emulator";',
    allowed: true,
    why: "the device app runs retro games and keeps the kid's ROM folder",
  },
  {
    file: "device/helper/ai.ts",
    code: 'import "openai";',
    allowed: false,
    why: "the device's AI process hosts ai-service; only ai-service imports provider SDKs",
  },
  {
    file: "device/helper/ai.ts",
    code: 'import "@forge/ai-service/remote/server";',
    allowed: true,
    why: "the device's AI process hosts ai-service",
  },
  // The root helper (OS image)
  {
    file: "device/helper/guard.ts",
    code: 'import "@forge/shell/guard";',
    allowed: true,
    why: "the root helper runs the shell's guard",
  },
  {
    file: "device/helper/guard.ts",
    code: 'import "electron";',
    allowed: false,
    why: "the root helper is plain Node: no Electron",
  },
  {
    file: "device/src/guard-host.ts",
    code: 'import "@forge/ai-service";',
    allowed: false,
    why: "the root helper holds the keys but never talks to a provider",
  },
  {
    file: "device/src/guard-host.ts",
    code: 'import "@forge/game-kit";',
    allowed: false,
    why: "the root helper stays small",
  },
  {
    file: "device/helper/guard.ts",
    code: 'import "@forge/simulator";',
    allowed: false,
    why: "the root helper keeps the device bans too",
  },
  {
    file: "device/src/guard-host.ts",
    code: 'import "@anthropic-ai/sdk";',
    allowed: false,
    why: "the root helper keeps the device bans too",
  },
  {
    file: "shell/src/host/game-paths.ts",
    code: 'import "@forge/simulator";',
    allowed: false,
    why: "host code is shared by the simulator and the device, so it can't depend on either",
  },
  {
    file: "shell/src/launcher.test.ts",
    code: 'import "@forge/simulator";',
    allowed: true,
    why: "tests may drive the simulator",
  },
  {
    file: "tests/end-to-end.test.ts",
    code: 'import "@forge/simulator";',
    allowed: true,
    why: "tests may drive the simulator",
  },
];

describe("module boundaries", () => {
  it.each(cases)("$file: $code → $why", async ({ file, code, allowed }) => {
    const errors = await boundaryErrors(file, code);
    if (allowed) expect(errors).toEqual([]);
    else expect(errors).not.toEqual([]);
  });
});
