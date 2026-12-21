/**
 * `pnpm helper`: builds the preload (a sandboxed preload must be one CommonJS file) and starts
 * Forge Home on Electron from source, like the simulator. `FORGE_BUILD_ONLY=1` stops after the
 * build (the screenshot script starts Electron itself).
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { build } from "vite";

const dir = resolve(import.meta.dirname, "..");
const root = resolve(dir, "..");

await build({
  configFile: false,
  logLevel: "warn",
  root: dir,
  build: {
    outDir: join(dir, "dist"),
    emptyOutDir: true,
    minify: false,
    target: "node24",
    lib: {
      entry: { preload: join(dir, "electron", "preload.ts") },
      formats: ["cjs"],
      fileName: (_f, name) => `${name}.cjs`,
    },
    rollupOptions: { external: ["electron"] },
  },
});

if (process.env.FORGE_BUILD_ONLY !== "1") {
  const electron = createRequire(join(dir, "package.json"))("electron") as string;
  const child = spawn(electron, [join(dir, "electron", "main.ts"), ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, FORGE_ROOT: root },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}
