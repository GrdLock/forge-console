/** The 3D dev page's own config with made games in front (scripts/shots/made-games.ts). */
import base from "../../adapters/babylon/dev/vite.config.ts";
import { madeGames } from "./made-games.ts";

export default { ...base, plugins: [madeGames("/api/games3d"), ...(base.plugins ?? [])] };
