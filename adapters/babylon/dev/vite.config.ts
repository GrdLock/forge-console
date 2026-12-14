/** The browser dev page: `pnpm play` from the repo root. Kept in dev/ so Vitest ignores it. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { buildBundle } from "@forge/game-lib/build";
import { findGameFolders, readGameFolder } from "../../../scripts/game-folder.ts";

const root = resolve(import.meta.dirname, "../../..");
const folderId = (f: string): string => f.replace(/^.*[\\/]/, "");

/** Names of the 2D game packages in games/, so the picker can link to the 2D page. */
function gameNames(): Plugin {
  return {
    name: "forge-2d-game-names",
    configureServer(server) {
      server.middlewares.use("/api/games2d", (_req, res) => {
        res.setHeader("content-type", "application/json");
        const games = resolve(root, "games");
        const ids = findGameFolders(games)
          .filter((f) => readGameFolder(f).manifest.dimension !== "3d")
          .map(folderId);
        res.end(JSON.stringify(ids));
      });
    },
  };
}

/**
 * The 3D game packages under games/, built fresh on each request: `/api/games3d` lists them and
 * `/api/games3d/<id>` is one bundle. `/?game=<id>` opens the 3D game page for one.
 */
function games3d(): Plugin {
  return {
    name: "forge-3d-game-packages",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        // /?game=whizzwood is the game page; everything else is untouched
        if (req.url && /^\/\?(.*&)?game=/.test(req.url))
          req.url = `/game3d.html${req.url.slice(1)}`;
        next();
      });
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://x");
        if (!url.pathname.startsWith("/api/games3d")) return next();
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        try {
          const folders = findGameFolders(resolve(root, "games")).filter(
            (f) => readGameFolder(f).manifest.dimension === "3d",
          );
          if (url.pathname === "/api/games3d") {
            res.end(JSON.stringify(folders.map(folderId)));
            return;
          }
          const id = decodeURIComponent(url.pathname.slice("/api/games3d/".length));
          const dir = folders.find((f) => folderId(f) === id);
          if (!dir) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: "no such game" }));
            return;
          }
          const built = await buildBundle(readGameFolder(dir));
          if (!built.bundle) {
            res.statusCode = 422;
            res.end(JSON.stringify({ error: built.errors }));
            return;
          }
          res.end(JSON.stringify(built.bundle));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

/** Dev only: `POST /api/shot?name=x` with a PNG body saves it to .forge/shots/scene3d/x.png. */
function shots(): Plugin {
  return {
    name: "forge-3d-shots",
    configureServer(server) {
      server.middlewares.use("/api/shot", (req, res) => {
        const name = new URL(req.url ?? "/", "http://x").searchParams.get("name") ?? "shot";
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const dir = resolve(root, ".forge/shots/scene3d");
          mkdirSync(dir, { recursive: true });
          const file = resolve(dir, `${name.replace(/[^\w.-]/g, "_")}.png`);
          writeFileSync(file, Buffer.concat(chunks));
          res.end(file);
        });
      });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [gameNames(), games3d(), shots()],
  worker: { format: "es" },
  // Havok ships its own wasm next to its JS; pre-bundling would separate them.
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  // The built-in asset library, served at /library (the shell serves it as approved assets).
  publicDir: "../../../assets",
  server: {
    port: Number(process.env.FORGE_DEV_PORT ?? 5173),
    strictPort: true,
    // the dev page is served from `dev/`, the library sources and the packages live above it
    fs: { allow: [root] },
    // scripted runs (shots, frame times) on a tree others are editing: no reloads mid-run
    ...(process.env.FORGE_NO_HMR ? { hmr: false, watch: null } : {}),
  },
});
