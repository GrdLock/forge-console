/** The 2D game page: `pnpm play:2d` from the repo root. Kept in dev/ so Vitest ignores it. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { buildBundle } from "@forge/game-lib/build";
import { findGameFolders, readGameFolder } from "../../../scripts/game-folder.ts";

const root = resolve(import.meta.dirname, "../../..");

/** Serves the game packages under games/ as freshly built bundles: /api/games and /api/games/<id>. */
function gamePackages(): Plugin {
  return {
    name: "forge-game-packages",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://x");
        // raw JSON files of a game folder, for the look page (/api/raw/<id>/<path>)
        if (url.pathname.startsWith("/api/raw/")) {
          const [id, ...rest] = decodeURIComponent(url.pathname.slice("/api/raw/".length)).split(
            "/",
          );
          const dir = id && /^[a-z0-9-]+$/.test(id) ? resolve(root, "games", id) : null;
          const path = rest.join("/");
          if (!dir || !/^[a-z0-9/_.-]+\.json$/.test(path) || path.includes("..")) {
            res.statusCode = 404;
            res.end("{}");
            return;
          }
          res.setHeader("content-type", "application/json");
          res.setHeader("cache-control", "no-store");
          res.end(readFileSync(resolve(dir, path), "utf8"));
          return;
        }
        if (!url.pathname.startsWith("/api/games")) return next();
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        try {
          const folders = findGameFolders(resolve(root, "games"));
          if (url.pathname === "/api/games") {
            res.end(JSON.stringify(folders.map((f) => f.replace(/^.*[\\/]/, ""))));
            return;
          }
          const id = decodeURIComponent(url.pathname.slice("/api/games/".length));
          const dir = folders.find((f) => f.replace(/^.*[\\/]/, "") === id);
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

export default defineConfig({
  root: import.meta.dirname,
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        looks: resolve(import.meta.dirname, "looks.html"),
        fx: resolve(import.meta.dirname, "fx.html"),
      },
    },
  },
  plugins: [gamePackages()],
  worker: { format: "es" },
  // The built-in asset library, served at /library.
  publicDir: resolve(root, "assets"),
  server: { port: 5176, strictPort: true },
});
