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
import { type KeyValueStore, type Platform, type StoreId, memoryStore } from "@forge/platform";
import { createServer } from "vite";
import { createShell } from "../src/shell.ts";
import { accessDataOf, remoteMaker } from "@forge/ai-service/remote";
import { serveAi, trustedResolver } from "@forge/ai-service/remote/server";
import { fakeAi, fakeMaker } from "../src/testing.ts";

const shellDir = resolve(import.meta.dirname, "..");
const dataDir = process.env.FORGE_SHELL_DEV_DATA ?? join(shellDir, "..", ".forge", "shell-dev");
mkdirSync(dataDir, { recursive: true });

/** A key/value store that keeps itself in one JSON file. */
function fileStore(id: StoreId): KeyValueStore {
  const file = join(dataDir, `${id}.json`);
  let initial: Map<string, string>;
  try {
    initial = new Map(
      Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>),
    );
  } catch {
    initial = new Map();
  }
  const mem = memoryStore(initial);
  const flush = () => writeFileSync(file, JSON.stringify(Object.fromEntries(mem.data)));
  return {
    get: mem.get,
    keys: mem.keys,
    set: async (k, v) => {
      await mem.set(k, v);
      flush();
    },
    delete: async (k) => {
      await mem.delete(k);
      flush();
    },
  };
}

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

const stores = { adult: fileStore("adult"), kid: fileStore("kid"), system: fileStore("system") };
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
const shell = await createShell({
  platform,
  retro: createRomCatalog({ romsDir }),
  createAi: process.env.FORGE_REAL_AI ? createAiService : () => fake.service,
  // game packages: the real AI service in this process (as it would answer over its socket), or
  // the canned maker
  ...(process.env.FORGE_REAL_AI
    ? {
        createMaker: (config: Parameters<typeof accessDataOf>[0]) => {
          const server = serveAi(trustedResolver());
          return remoteMaker(server, () => ({ access: accessDataOf(config) }));
        },
      }
    : { maker: fakeMaker(), buildWait: () => new Promise<void>((r) => setTimeout(r, 1500)) }),
});
void shell.resumeBuilds();

const server = await createServer({
  root: join(shellDir, "ui"),
  server: { port: 5174, strictPort: true, fs: { allow: [join(shellDir, "..")] } },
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
