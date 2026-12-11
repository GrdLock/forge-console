/**
 * `pnpm device:build`: builds the device app into device/dist/app/, the folder the OS image
 * installs as /opt/forge/app and Electron runs as it is.
 *
 *   main.mjs               the main process, one file with every Forge module and dependency in it
 *   launcher-preload.cjs   the launcher's bridge to main
 *   game-preload.cjs       the narrow game API
 *   launcher/              the launcher page (shell/ui)
 *   game/                  the game page: index.html and assets/ (adapter, game kit, Havok)
 *   library/               the built-in models, sounds and music
 *   package.json           tells Electron where main is
 */
import { cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { build } from "vite";

const device = resolve(import.meta.dirname, "..");
const root = resolve(device, "..");
const out = join(device, "dist", "app");
const common = { configFile: false, logLevel: "warn", publicDir: false } as const;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Main: everything in one file, so the image needs no node_modules.
await build({
  ...common,
  root,
  resolve: {
    alias: {
      // Claude sign-in needs Claude Code's own program, which the image doesn't carry yet.
      "@anthropic-ai/claude-agent-sdk": join(device, "src", "agent-sdk-stub.ts"),
    },
  },
  ssr: { noExternal: true },
  build: {
    ssr: join(device, "electron", "main.ts"),
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "node24",
    rollupOptions: {
      external: ["electron"],
      output: { format: "es", entryFileNames: "main.mjs", codeSplitting: false },
    },
  },
});

// Preloads: a sandboxed preload must be one plain CommonJS file.
await build({
  ...common,
  root: device,
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "node24",
    lib: {
      entry: {
        "launcher-preload": join(device, "electron", "launcher-preload.ts"),
        "game-preload": join(device, "electron", "game-preload.ts"),
      },
      formats: ["cjs"],
      fileName: (_format, name) => `${name}.cjs`,
    },
    rollupOptions: { external: ["electron"] },
  },
});

// Launcher page, with relative links so it works from forge-app://launcher/.
await build({
  ...common,
  root: join(root, "shell", "ui"),
  base: "./",
  build: { outDir: join(out, "launcher"), emptyOutDir: true },
});

// Game page. Its script is named from the repo root (the simulator's dev server needs that), so
// build from the root and then lift index.html out of device/game/.
await build({
  ...common,
  root,
  base: "/",
  build: {
    outDir: join(out, "game"),
    emptyOutDir: true,
    rollupOptions: { input: join(device, "game", "index.html") },
  },
});
renameSync(join(out, "game", "device", "game", "index.html"), join(out, "game", "index.html"));
rmSync(join(out, "game", "device"), { recursive: true });

cpSync(join(root, "assets", "library"), join(out, "library"), { recursive: true });

const electron = (
  createRequire(join(device, "package.json"))("electron/package.json") as { version: string }
).version;
writeFileSync(
  join(out, "package.json"),
  `${JSON.stringify({ name: "forge", private: true, type: "module", main: "main.mjs", electron }, null, 2)}\n`,
);
console.log(`Built the device app for Electron ${electron}: ${out}`);
