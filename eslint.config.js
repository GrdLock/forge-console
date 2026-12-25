// @ts-check
import { builtinModules } from "node:module";
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

/*
 * Module boundaries (docs/architecture.md, "Module map and allowed dependencies").
 * Each area lists the imports it may NOT use; later areas override earlier ones.
 * tests/architecture.test.ts proves every rule fires.
 */

const ENGINE = {
  group: [
    "@babylonjs/*",
    "babylonjs",
    "babylonjs-*",
    "three",
    "three/*",
    "@dimforge/*",
    "pixi.js",
    "pixi.js/*",
    "@pixi/*",
    "phaser",
    "phaser/*",
  ],
  message:
    "Engine imports live only in adapters/ (CLAUDE.md rule 2). Use game-kit recipes instead.",
};
const SIMULATOR = {
  group: ["@forge/simulator", "@forge/simulator/*"],
  message: "Only tests may import the simulator. Depend on @forge/platform instead.",
};
const NODE_BUILTINS = {
  group: ["node:*", ...builtinModules, ...builtinModules.map((m) => `${m}/*`)],
  message: "game-kit must run anywhere (sandboxed game, auto-test bot): no Node built-ins.",
};
const ANY_FORGE = {
  group: ["@forge/*"],
  message: "game-kit is the bottom layer: it may not import other Forge modules.",
};
const PROVIDER_SDKS = {
  group: ["@anthropic-ai/*", "openai", "openai/*", "@ai-sdk/*", "ollama", "groq-sdk"],
  message:
    "Only ai-service talks to AI providers and holds keys (docs/architecture.md). Call the AI service instead.",
};
const AI_SERVICE_BANNED = {
  group: [
    "@forge/shell",
    "@forge/shell/*",
    "@forge/adapter-*",
    "@forge/emulator",
    "@forge/emulator/*",
  ],
  message: "ai-service must not depend on the shell, adapters or emulator.",
};
const SHELL_BANNED = {
  group: ["@forge/adapter-*", "@forge/benchmark", "@forge/benchmark/*"],
  message:
    "The shell may not import adapters or the benchmark: games run in their own sandboxed renderer.",
};
const EMULATOR_BANNED = {
  group: [
    "@forge/shell",
    "@forge/shell/*",
    "@forge/adapter-*",
    "@forge/ai-service",
    "@forge/ai-service/*",
    "@forge/game-kit",
    "@forge/game-kit/*",
    "@forge/benchmark",
    "@forge/benchmark/*",
  ],
  message:
    "emulator may import only @forge/platform: it finds ROMs and runs RetroArch, nothing else.",
};
const DEVICE_BANNED = {
  group: ["@forge/benchmark", "@forge/benchmark/*"],
  message: "The device app hosts the shell and games; the benchmark is a PC tool.",
};
const ROOT_HELPER_BANNED = {
  group: [
    "electron",
    "@forge/ai-service",
    "@forge/ai-service/*",
    "@forge/game-kit",
    "@forge/game-kit/*",
    "@forge/adapter-*",
  ],
  message:
    "The root helper stays small: the guard, the platform's file storage and the emulator's ROM list. No Electron, AI service, game kit or adapters.",
};
const ART_KIT = {
  group: ["@forge/art-kit", "@forge/art-kit/*"],
  message:
    "Only ai-service (and dev scripts) paint pictures: everything else gets finished, checked files.",
};
const HOME_LINK_BANNED = {
  group: ["@forge/*"],
  message:
    "home-link is the shared helper protocol: plain TypeScript on Node's crypto and sockets, no Forge imports.",
};
const PC_HELPER_BANNED = {
  group: [
    "@forge/*",
    "!@forge/home-link",
    "!@forge/home-link/*",
    "!@forge/platform",
    "!@forge/platform/*",
  ],
  message:
    "The PC helper (Forge Home) may import only @forge/home-link and @forge/platform until Forge Studio (session 24).",
};
const PC_HELPER = {
  group: ["@forge/pc-helper", "@forge/pc-helper/*"],
  message: "The PC helper is its own app on the home PC: nothing in Forge imports it.",
};
const SPIKES = {
  group: ["@forge/spike-*"],
  message: "Spikes are throwaway experiments: nothing imports them.",
};
const SPIKE_BANNED = {
  group: ["@forge/*"],
  message: "A spike stands alone: it may not import Forge modules.",
};
const ADAPTER_BANNED = {
  group: [
    "@forge/*",
    "!@forge/game-kit",
    "!@forge/game-kit/*",
    "!@forge/game-lib",
    "!@forge/game-lib/*",
  ],
  message: "Adapters may import only @forge/game-kit, @forge/game-lib and their own engine.",
};
const OTHER_ENGINES_FOR_BABYLON = {
  group: ["pixi.js", "pixi.js/*", "@pixi/*", "phaser", "phaser/*", "three", "three/*"],
  message: "adapters/babylon may import only Babylon.js: each adapter has its own engine.",
};
const OTHER_ENGINES_FOR_PIXI = {
  group: [
    "@babylonjs/*",
    "babylonjs",
    "babylonjs-*",
    "@dimforge/*",
    "phaser",
    "phaser/*",
    "three",
    "three/*",
  ],
  message: "adapters/pixi may import only PixiJS: each adapter has its own engine.",
};
const GAME_CODE_BANNED = {
  regex: "^(?!forge:lib(/|$)|\\.{1,2}/)",
  message:
    "A game's code may import only forge:lib and its own modules (docs/plans/session-10.md, safety layer 5).",
};

/** @type {{ dir: string | null, banned: { group?: string[], regex?: string, message: string }[] }[]} */
const BASE_AREAS = [
  { dir: null, banned: [ENGINE, SIMULATOR, PROVIDER_SDKS] },
  { dir: "art-kit", banned: [ENGINE, SIMULATOR, NODE_BUILTINS, ANY_FORGE, PROVIDER_SDKS] },
  { dir: "home-link", banned: [ENGINE, SIMULATOR, HOME_LINK_BANNED, PROVIDER_SDKS] },
  { dir: "pc-helper", banned: [ENGINE, SIMULATOR, PC_HELPER_BANNED, PROVIDER_SDKS] },
  { dir: "game-kit", banned: [ENGINE, SIMULATOR, NODE_BUILTINS, ANY_FORGE, PROVIDER_SDKS] },
  { dir: "ai-service", banned: [ENGINE, SIMULATOR, AI_SERVICE_BANNED] },
  { dir: "shell", banned: [ENGINE, SIMULATOR, SHELL_BANNED, ART_KIT, PROVIDER_SDKS] },
  { dir: "emulator", banned: [ENGINE, SIMULATOR, EMULATOR_BANNED, ART_KIT, PROVIDER_SDKS] },
  { dir: "adapters", banned: [SIMULATOR, ADAPTER_BANNED, PROVIDER_SDKS] },
  {
    dir: "adapters/babylon",
    banned: [SIMULATOR, ADAPTER_BANNED, PROVIDER_SDKS, OTHER_ENGINES_FOR_BABYLON],
  },
  {
    dir: "adapters/pixi",
    banned: [SIMULATOR, ADAPTER_BANNED, PROVIDER_SDKS, OTHER_ENGINES_FOR_PIXI],
  },
  { dir: "game-lib", banned: [ENGINE, SIMULATOR, NODE_BUILTINS, ANY_FORGE, PROVIDER_SDKS] },
  { dir: "games/*/src", banned: [GAME_CODE_BANNED] },
  { dir: "simulator", banned: [ENGINE, ART_KIT, PROVIDER_SDKS] },
  { dir: "device", banned: [ENGINE, SIMULATOR, DEVICE_BANNED, ART_KIT, PROVIDER_SDKS] },
];

// Spikes (docs/plans/session-10.md): engine-neutral, except one render/ folder per spike that
// may draw with an engine. They never ship, and nothing else may import them.
const SPIKE_AREAS = [
  { dir: "spikes", banned: [ENGINE, SIMULATOR, SPIKE_BANNED, PROVIDER_SDKS] },
  { dir: "spikes/*/render", banned: [SIMULATOR, SPIKE_BANNED, PROVIDER_SDKS] },
];

const AREAS = [
  ...BASE_AREAS.map((a) => ({
    ...a,
    banned: [...a.banned, SPIKES, ...(a.dir === "pc-helper" ? [] : [PC_HELPER])],
  })),
  ...SPIKE_AREAS,
];

// The one program that runs as root in the OS image, and the file that does its work.
const ROOT_HELPER_FILES = ["device/helper/guard.ts", "device/src/guard-host.ts"];

const TEST_FILES = ["**/*.test.ts", "tests/**/*.ts"];

/** @param {{ group?: string[], regex?: string, message: string }[]} banned */
const restrict = (banned) =>
  banned.length
    ? /** @type {const} */ (["error", { patterns: banned }])
    : /** @type {const} */ ("off");

// Source files get the full list; test files may also import the simulator.
const boundaryBlocks = AREAS.flatMap(({ dir, banned }) => [
  {
    files: dir ? [`${dir}/**/*.{ts,js}`] : ["**/*.{ts,js}"],
    ignores: TEST_FILES,
    rules: { "no-restricted-imports": restrict(banned) },
  },
  {
    files: dir ? [`${dir}/**/*.test.ts`] : TEST_FILES,
    rules: { "no-restricted-imports": restrict(banned.filter((b) => b !== SIMULATOR)) },
  },
]);

export default defineConfig(
  {
    ignores: [
      "**/node_modules/**",
      ".forge/**",
      "**/dist/**",
      "**/coverage/**",
      "hardware/**",
      "os/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  boundaryBlocks,
  {
    files: ROOT_HELPER_FILES,
    rules: {
      "no-restricted-imports": restrict([
        ENGINE,
        SIMULATOR,
        DEVICE_BANNED,
        PROVIDER_SDKS,
        ROOT_HELPER_BANNED,
        SPIKES,
        PC_HELPER,
      ]),
    },
  },
  prettier,
);
