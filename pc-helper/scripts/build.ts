/**
 * `pnpm helper:build`: Forge Home as a folder that runs on its own, in pc-helper/dist/Forge Home/
 * (Windows first; an installer and signing come later). It is Electron's own folder with the
 * program renamed and the app in resources/app/:
 *
 *   Forge Home.exe            Electron, renamed (electron on Linux, unchanged)
 *   resources/app/main.mjs    the main process, one file with the core and home-link in it
 *   resources/app/preload.cjs the window's bridge to main
 *   resources/app/ui/         the window's page, with the launcher's theme and library fonts
 *   resources/app/brand/      the tray and window icons
 *   resources/app/package.json
 *
 * Data goes to %APPDATA%\Forge Home\, not the repo. Nothing from the web is fetched: Electron
 * comes from node_modules.
 */
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { build } from "vite";

const dir = resolve(import.meta.dirname, "..");
const root = resolve(dir, "..");
const out = join(dir, "dist", "Forge Home");
const app = join(out, "resources", "app");
const common = { configFile: false, logLevel: "warn", publicDir: false } as const;

rmSync(out, { recursive: true, force: true });

// Electron's own folder, from the installed package
const electronExe = createRequire(join(dir, "package.json"))("electron") as string;
cpSync(dirname(electronExe), out, { recursive: true });
rmSync(join(out, "resources", "default_app.asar"), { force: true });
if (process.platform === "win32")
  renameSync(join(out, "electron.exe"), join(out, "Forge Home.exe"));
mkdirSync(app, { recursive: true });

// the main process: one ES module (Electron stays outside; vite is only for the dev run)
await build({
  ...common,
  root,
  ssr: { noExternal: true },
  build: {
    ssr: join(dir, "electron", "main.ts"),
    outDir: app,
    emptyOutDir: false,
    minify: false,
    target: "node24",
    rollupOptions: {
      external: ["electron", "vite"],
      output: { format: "es", entryFileNames: "main.mjs", codeSplitting: false },
    },
  },
});

// the preload: a sandboxed preload must be one CommonJS file
await build({
  ...common,
  root: dir,
  build: {
    outDir: app,
    emptyOutDir: false,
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

// the page, with relative links so it loads from file://
await build({
  ...common,
  root: join(dir, "ui"),
  base: "./",
  build: { outDir: join(app, "ui"), emptyOutDir: true },
});

mkdirSync(join(app, "brand"), { recursive: true });
for (const f of ["forge-mark-32.png", "forge-mark-256.png"])
  cpSync(join(root, "assets", "brand", f), join(app, "brand", f));

writeFileSync(
  join(app, "package.json"),
  JSON.stringify(
    { name: "forge-home", productName: "Forge Home", type: "module", main: "main.mjs" },
    null,
    2,
  ),
);

for (const f of ["main.mjs", "preload.cjs", join("ui", "index.html")])
  if (!existsSync(join(app, f))) throw new Error(`the build is missing ${f}`);
console.log(`Forge Home built into ${out}`);
