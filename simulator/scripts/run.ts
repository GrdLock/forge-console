/**
 * `pnpm simulator`: builds the four tiny preload scripts (a sandboxed preload must be one plain
 * CommonJS file) and starts Electron on the simulator's main process, which runs from source.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { build } from "vite";

const sim = resolve(import.meta.dirname, "..");
const root = resolve(sim, "..");
const entries = [
  "launcher-preload",
  "game-preload",
  "game-test-preload",
  "game-shots-preload",
  "frame-preload",
  "stt-preload",
];
// The launcher and game preloads are the device app's own; the simulator adds the frame and speech.
const shared = new Set([
  "launcher-preload",
  "game-preload",
  "game-test-preload",
  "game-shots-preload",
]);
const preloadDir = (name: string) =>
  join(shared.has(name) ? join(root, "device") : sim, "electron");

await build({
  configFile: false,
  logLevel: "warn",
  root: sim,
  build: {
    outDir: join(sim, "dist"),
    emptyOutDir: true,
    minify: false,
    target: "node24",
    lib: {
      entry: Object.fromEntries(entries.map((n) => [n, join(preloadDir(n), `${n}.ts`)])),
      formats: ["cjs"],
      fileName: (_format, name) => `${name}.cjs`,
    },
    rollupOptions: { external: ["electron"] },
  },
});

// `FORGE_BUILD_ONLY=1` builds the preloads and stops (the end-to-end run starts Electron itself).
if (process.env.FORGE_BUILD_ONLY === "1") process.exit(0);

const electron = createRequire(join(sim, "package.json"))("electron") as string;
const child = spawn(electron, [join(sim, "electron", "main.ts"), ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, FORGE_ROOT: root },
});
child.on("exit", (code) => process.exit(code ?? 0));
