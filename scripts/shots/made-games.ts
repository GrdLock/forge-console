/**
 * A Vite plugin that serves made game bundles (`<id>.forge.json` in FORGE_MADE_DIR) at a dev
 * page's game route, ahead of the page's own: the snapshotter's way to show an AI-made game on
 * the unchanged dev pages (session 14).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface Req {
  url?: string;
}
interface Res {
  setHeader(k: string, v: string): void;
  end(body: string): void;
}
interface Server {
  middlewares: { use(fn: (req: Req, res: Res, next: () => void) => void): void };
}

export function madeGames(route: string) {
  const dir = process.env.FORGE_MADE_DIR ?? "";
  return {
    name: "forge-made-games",
    configureServer(server: Server) {
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? "/", "http://x").pathname;
        if (!path.startsWith(`${route}/`)) return next();
        const id = decodeURIComponent(path.slice(route.length + 1));
        const file = join(dir, `${id}.forge.json`);
        if (!dir || !/^[a-z0-9-]+$/.test(id) || !existsSync(file)) return next();
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        res.end(readFileSync(file, "utf8"));
      });
    },
  };
}
