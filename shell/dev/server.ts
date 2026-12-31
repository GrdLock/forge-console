/**
 * The launcher dev page: `pnpm launcher`, then open http://localhost:5174.
 *
 * Runs the real shell core in Node, with data in .forge/shell-dev/ (gitignored), and serves the
 * launcher UI over Vite. The UI reaches the shell through POST /ipc, which is the same typed
 * request/response contract Electron will carry in session 6. Games don't run here yet (the
 * simulator hosts game windows); "Play" shows a stand-in screen that still counts kid play time.
 *
 * The AI is a canned fake by default so the page works offline and costs nothing. To use the real
 * AI service with the providers set in the AI accounts screen: FORGE_REAL_AI=1 pnpm launcher
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { createAiService } from "@forge/ai-service";
import { createRomCatalog } from "@forge/emulator";
import type { Platform } from "@forge/platform";
import { fileStore } from "@forge/platform/node";
import { createServer } from "vite";
import { importHost } from "../src/import/importer.ts";
import { createShell } from "../src/shell.ts";
import { standInUpdates } from "../src/updates/stand-in.ts";
import { readBuiltinCovers } from "../src/builtin-covers.ts";
import { accessDataOf, remoteHome, remoteMaker } from "@forge/ai-service/remote";
import { serveAi, trustedResolver } from "@forge/ai-service/remote/server";
import { fakeAi, fakeClaude, fakeMaker } from "../src/testing.ts";

const shellDir = resolve(import.meta.dirname, "..");
const dataDir = process.env.FORGE_SHELL_DEV_DATA ?? join(shellDir, "..", ".forge", "shell-dev");
mkdirSync(dataDir, { recursive: true });

function secret(): Uint8Array {
  const file = join(dataDir, "secret.hex");
  try {
    return Uint8Array.from(Buffer.from(readFileSync(file, "utf8").trim(), "hex"));
  } catch {
    const s = randomBytes(32);
    writeFileSync(file, s.toString("hex"));
    return Uint8Array.from(s);
  }
}

const stores = {
  adult: fileStore(dataDir, "adult"),
  kid: fileStore(dataDir, "kid"),
  system: fileStore(dataDir, "system"),
};
const platform: Platform = {
  store: (id) => stores[id],
  secret: async () => secret(),
  clock: {
    now: () => Date.now(),
    localDate: () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    },
  },
};

const fake = fakeAi();
// Retro games are listed from the ROM folder (one folder per console, e.g. emulator/roms/snes).
// RetroArch itself runs only in the simulator; here "Play" shows the stand-in screen.
const romsDir = process.env.FORGE_ROMS ?? join(shellDir, "..", "emulator", "roms");
// FORGE_DEV_BUILTINS=1 lists the games that ship with the device too (for looking at the shelf).
const builtinGames: unknown[] = [];
if (process.env.FORGE_DEV_BUILTINS) {
  const { findGameFolders, readGameFolder } = await import("../../scripts/game-folder.ts");
  const { buildBundle } = await import("@forge/game-lib/build");
  for (const dir of findGameFolders(join(shellDir, "..", "games"))) {
    const built = await buildBundle(readGameFolder(dir));
    if (built.bundle) builtinGames.push(built.bundle);
  }
}
// Updates: a stand-in that installs and restarts nothing. A `.raucb` file in FORGE_CARD is offered.
const updatesDir = join(dataDir, "updates");
const shell = await createShell({
  updates: {
    dir: updatesDir,
    card: async () => process.env.FORGE_CARD || undefined,
    control: standInUpdates({ dir: updatesDir, installMs: 4000 }),
  },
  // Factory reset (session 22): a stand-in that erases nothing, so the screen can be tried here.
  reset: {
    request: async () => console.log("factory reset asked (a stand-in here: nothing is erased)"),
  },
  platform,
  builtinGames,
  builtinCovers: readBuiltinCovers(join(shellDir, "..", "assets", "covers")),
  retro: createRomCatalog({ romsDir }),
  // FORGE_CARD=<folder> stands in for a microSD card
  imports: importHost({
    romsDir,
    card: async () => process.env.FORGE_CARD || undefined,
  }),
  createAi: process.env.FORGE_REAL_AI ? createAiService : () => fake.service,
  // game packages: the real AI service in this process (as it would answer over its socket), or
  // the canned maker
  ...(process.env.FORGE_REAL_AI
    ? {
        createMaker: (config: Parameters<typeof accessDataOf>[0]) => {
          const server = serveAi(trustedResolver());
          return remoteMaker(server, () => ({ access: accessDataOf(config) }));
        },
        createHome: (config: Parameters<typeof accessDataOf>[0]) =>
          remoteHome(serveAi(trustedResolver()), () => ({ access: accessDataOf(config) })),
      }
    : {
        maker: fakeMaker(),
        claude: fakeClaude(),
        buildWait: () => new Promise<void>((r) => setTimeout(r, 1500)),
      }),
});
void shell.resumeBuilds();

const server = await createServer({
  root: join(shellDir, "ui"),
  server: {
    port: Number(process.env.FORGE_LAUNCHER_PORT ?? 5174),
    strictPort: true,
    fs: { allow: [join(shellDir, "..")] },
  },
  plugins: [
    {
      name: "forge-shell-ipc",
      configureServer(s) {
        s.middlewares.use("/ipc", (req, res) => {
          if (req.method !== "POST") {
            res.statusCode = 405;
            res.end();
            return;
          }
          const chunks: Buffer[] = [];
          req.on("data", (c: Buffer) => chunks.push(c));
          req.on("end", () => {
            void (async () => {
              let body: unknown;
              try {
                body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              } catch {
                body = undefined;
              }
              const out = await shell.handle(body);
              res.setHeader("content-type", "application/json");
              res.end(JSON.stringify(out));
            })();
          });
        });
      },
    },
  ],
});
await server.listen();
server.printUrls();
console.log(
  process.env.FORGE_REAL_AI
    ? "AI: real service"
    : "AI: canned fake (set FORGE_REAL_AI=1 for the real one)",
);
