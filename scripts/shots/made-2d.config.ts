/** The 2D dev page's own config with made games in front (scripts/shots/made-games.ts). */
import base from "../../adapters/pixi/dev/vite.config.ts";
import { madeGames } from "./made-games.ts";

export default { ...base, plugins: [madeGames("/api/games"), ...(base.plugins ?? [])] };
