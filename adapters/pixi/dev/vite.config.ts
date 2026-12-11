/** The 2D game page: `pnpm play:2d` from the repo root. Kept in dev/ so Vitest ignores it. */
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
  plugins: [gamePackages()],
  worker: { format: "es" },
  // The built-in asset library, served at /library.
  publicDir: resolve(root, "assets"),
  server: { port: 5176, strictPort: true },
});
