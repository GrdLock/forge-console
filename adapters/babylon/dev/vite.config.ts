/** The browser dev page: `pnpm play` from the repo root. Kept in dev/ so Vitest ignores it. */
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { findGameFolders } from "../../../scripts/game-folder.ts";

/** Names of the 2D game packages in games/, so the picker can link to the 2D page. */
function gameNames(): Plugin {
  return {
    name: "forge-2d-game-names",
    configureServer(server) {
      server.middlewares.use("/api/games2d", (_req, res) => {
        res.setHeader("content-type", "application/json");
        const root = resolve(import.meta.dirname, "../../..", "games");
        res.end(JSON.stringify(findGameFolders(root).map((f) => f.replace(/^.*[\\/]/, ""))));
      });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [gameNames()],
  // Havok ships its own wasm next to its JS; pre-bundling would separate them.
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  // The built-in asset library, served at /library (the shell serves it as approved assets).
  publicDir: "../../../assets",
  server: { port: 5173, strictPort: true },
});
