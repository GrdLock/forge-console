/**
 * `pnpm device:build`: builds the device app into device/dist/app/, the folder the OS image
 * installs as /opt/forge/app and Electron runs as it is.
 *
 *   main.mjs               what Electron runs: starts the launcher, or the recovery screen in recovery
 *   launcher-main.mjs      the main process, one file with every Forge module and dependency in it
 *   recovery-screen.mjs    the recovery screen's main process (session 22)
 *   ai.mjs                 the AI service: its own process, and the only file with provider code
 *   guard.mjs              the OS image's root helper (PIN, mode, adult records, AI keys)
 *   update.mjs             the OS image's root update helper (install, restart)
 *   recovery.mjs           the recovery system's root helper (erase, reinstall, the PIN's lock)
 *   guardctl.mjs           a test tool for the image's VM tests; release images leave it out
 *   launcher-preload.cjs   the launcher's bridge to main
 *   recovery-preload.cjs   the recovery screen's bridge to its main
 *   game-preload.cjs       the narrow game API
 *   game-test-preload.cjs  the bot's test hook for a game page (left out by --release)
 *   game-shots-preload.cjs the look check's hidden picture window
 *   games/                 the built-in game packages (checked bundles)
 *   launcher/              the launcher page (shell/ui)
 *   recovery/              the recovery screen's page (device/recovery)
 *   game/                  the game page: index.html and assets/ (adapter, game kit, Havok)
 *   library/               the built-in models, sounds and music
 *   icon.png               the window icon (the logo's mark)
 *   package.json           tells Electron where main is
 */
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { build } from "vite";
import { buildBundle } from "@forge/game-lib/build";
import { findGameFolders, readGameFolder } from "../../scripts/game-folder.ts";

const device = resolve(import.meta.dirname, "..");
const root = resolve(device, "..");
const out = join(device, "dist", "app");
// `--release` leaves out everything only a test needs (the game test preload).
const release = process.argv.includes("--release");
const common = { configFile: false, logLevel: "warn", publicDir: false } as const;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Programs that run on Node: each one file, so the image needs no node_modules. `main` runs in
// Electron; the helpers are run by the same Electron binary as plain Node (ELECTRON_RUN_AS_NODE).
const programs: { name: string; entry: string; alias?: Record<string, string> }[] = [
  { name: "main", entry: join(device, "electron", "entry.ts") },
  { name: "launcher-main", entry: join(device, "electron", "main.ts") },
  { name: "recovery-screen", entry: join(device, "electron", "recovery-main.ts") },
  {
    name: "ai",
    entry: join(device, "helper", "ai.ts"),
    // Claude sign-in needs Claude Code's own program, which the image doesn't carry yet.
    alias: { "@anthropic-ai/claude-agent-sdk": join(device, "src", "agent-sdk-stub.ts") },
  },
  { name: "guard", entry: join(device, "helper", "guard.ts") },
  { name: "guardctl", entry: join(device, "helper", "guardctl.ts") },
  { name: "update", entry: join(device, "helper", "update.ts") },
  { name: "recovery", entry: join(device, "helper", "recovery.ts") },
];
for (const program of programs) {
  await build({
    ...common,
    root,
    resolve: { alias: program.alias ?? {} },
    ssr: { noExternal: true },
    build: {
      ssr: program.entry,
      outDir: out,
      emptyOutDir: false,
      minify: false,
      target: "node24",
      rollupOptions: {
        external: ["electron"],
        output: { format: "es", entryFileNames: `${program.name}.mjs`, codeSplitting: false },
      },
    },
  });
}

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
        "recovery-preload": join(device, "electron", "recovery-preload.ts"),
        "game-preload": join(device, "electron", "game-preload.ts"),
        "game-shots-preload": join(device, "electron", "game-shots-preload.ts"),
        ...(release
          ? {}
          : { "game-test-preload": join(device, "electron", "game-test-preload.ts") }),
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

// Recovery screen's page (session 22), on forge-app://recovery/. Its stand-in helper is dev only.
await build({
  ...common,
  root: join(device, "recovery"),
  base: "./",
  build: { outDir: join(out, "recovery"), emptyOutDir: true },
});

// Game page. Its script is named from the repo root (the simulator's dev server needs that), so
// build from the root and then lift index.html out of device/game/.
await build({
  ...common,
  root,
  base: "/",
  // The game worker is its own file, assets/worker-<hash>.js (the one file served with eval's CSP).
  worker: { format: "es" },
  build: {
    outDir: join(out, "game"),
    emptyOutDir: true,
    rollupOptions: { input: join(device, "game", "index.html") },
  },
});
renameSync(join(out, "game", "device", "game", "index.html"), join(out, "game", "index.html"));
rmSync(join(out, "game", "device"), { recursive: true });

cpSync(join(root, "assets", "library"), join(out, "library"), { recursive: true });
if (existsSync(join(root, "assets", "covers")))
  cpSync(join(root, "assets", "covers"), join(out, "covers"), { recursive: true });
// The window icon (the logo's mark).
cpSync(join(root, "assets", "brand", "forge-mark-256.png"), join(out, "icon.png"));

// The built-in games (game packages under games/), as checked bundles the shell lists.
mkdirSync(join(out, "games"), { recursive: true });
for (const dir of findGameFolders(join(root, "games"))) {
  const built = await buildBundle(readGameFolder(dir));
  if (!built.bundle) throw new Error(`${dir} did not build: ${built.errors.join("; ")}`);
  writeFileSync(
    join(out, "games", `${built.bundle.manifest.id}.forge.json`),
    JSON.stringify(built.bundle),
  );
}

const electron = (
  createRequire(join(device, "package.json"))("electron/package.json") as { version: string }
).version;
writeFileSync(
  join(out, "package.json"),
  `${JSON.stringify({ name: "forge", private: true, type: "module", main: "main.mjs", electron }, null, 2)}\n`,
);
console.log(`Built the device app for Electron ${electron}: ${out}`);
