/**
 * What a game renderer may load from forge-game://<playId>/. Everything else is refused, so a
 * game can read only its own recipe, the approved asset library and the bundled game runtime.
 */
export type GameRoute =
  | { readonly kind: "page" }
  | { readonly kind: "recipe" }
  /** The checked game bundle of a package play (a recipe play has none: 404). */
  | { readonly kind: "package" }
  /** The game's save data from the last play, which the shell handed out with the play. */
  | { readonly kind: "saved" }
  /** The play's settings from the shell (`{ gentle }`), which the page passes on to the game. */
  | { readonly kind: "settings" }
  | { readonly kind: "library"; readonly path: string }
  /** `worker` marks the game worker's script: the only response that may carry eval's CSP. */
  | { readonly kind: "app"; readonly path: string; readonly worker: boolean }
  | { readonly kind: "denied" };

const SAFE_SEGMENT = /^[A-Za-z0-9._@-]+$/;

/** Splits a path and rejects traversal, encoded slashes, backslashes and odd characters. */
export function safeSegments(path: string): string[] | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  if (decoded.includes("\\") || decoded.includes("\0")) return undefined;
  const parts = decoded.split("/").filter((p) => p !== "");
  if (parts.some((p) => p === "." || p === ".." || !SAFE_SEGMENT.test(p))) return undefined;
  return parts;
}

/** The game worker's script: a fixed file in the dev bundler, a flat hashed name when packaged. */
const isWorkerPath = (path: string): boolean =>
  path === "/device/game/worker.ts" || /^\/?assets\/worker-[A-Za-z0-9_-]+\.js$/.test(path);

/**
 * What a game page and its worker may do. The page never gets `eval`; the worker (SES needs it
 * to run a game's code in a compartment) gets it but no connections. Only package plays get
 * these: recipe plays keep their existing behaviour.
 */
export const GAME_PAGE_CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; " +
  "connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'";
export const GAME_WORKER_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'; base-uri 'none'";

/** The CSP header for a response of a package play; undefined for a recipe play. */
export function gameCsp(route: GameRoute, kind: "recipe" | "package"): string | undefined {
  if (kind !== "package") return undefined;
  return route.kind === "app" && route.worker ? GAME_WORKER_CSP : GAME_PAGE_CSP;
}

/** Where the game page's own files live in the dev bundler. */
const GAME_PAGE = "/device/game/";

/** Files the bundler may serve to a game: its page, and packages or kit/adapter sources. */
function isRuntimePath(path: string): boolean {
  if (path.includes("..") || path.includes("\\") || path.includes("%") || path.includes("\0")) {
    return false;
  }
  if (/(^|\/)(\.env[^/]*|\.forge|\.git|\.claude)(\/|$)/i.test(path)) return false;
  if (path.startsWith("/@fs/")) return /\/(node_modules|adapters|game-kit|game-lib)\//.test(path);
  if (path.startsWith(GAME_PAGE)) return /^[A-Za-z0-9._\-/]+$/.test(path);
  // Kit and adapter sources, only their src folders (never package files or anything else).
  if (/^\/(adapters\/[a-z-]+\/src|game-lib\/src|game-kit\/(src|samples|templates))\//.test(path))
    return /^[A-Za-z0-9._\-/]+$/.test(path);
  return /^\/(@id|@vite|node_modules)\/[A-Za-z0-9._@+\-/]+$/.test(path);
}

export function routeGameRequest(pathname: string): GameRoute {
  if (pathname === "/" || pathname === "/index.html") return { kind: "page" };
  if (pathname === "/recipe.json") return { kind: "recipe" };
  if (pathname === "/package.json") return { kind: "package" };
  if (pathname === "/saved.json") return { kind: "saved" };
  if (pathname === "/settings.json") return { kind: "settings" };
  if (pathname.startsWith("/library/")) {
    const parts = safeSegments(pathname.slice("/library/".length));
    return parts?.length ? { kind: "library", path: parts.join("/") } : { kind: "denied" };
  }
  return isRuntimePath(pathname)
    ? { kind: "app", path: pathname, worker: isWorkerPath(pathname) }
    : { kind: "denied" };
}

/**
 * The same door for a packaged app (the device), where the game page and its bundled files are
 * built ahead of time into one folder: the only app files are flat names under /assets/.
 */
export function routePackagedGameRequest(pathname: string): GameRoute {
  if (pathname === "/" || pathname === "/index.html") return { kind: "page" };
  if (pathname === "/recipe.json") return { kind: "recipe" };
  if (pathname === "/package.json") return { kind: "package" };
  if (pathname === "/saved.json") return { kind: "saved" };
  if (pathname.startsWith("/library/")) {
    const parts = safeSegments(pathname.slice("/library/".length));
    return parts?.length ? { kind: "library", path: parts.join("/") } : { kind: "denied" };
  }
  if (pathname.startsWith("/assets/")) {
    const parts = safeSegments(pathname.slice("/assets/".length));
    const name = parts?.length === 1 ? parts[0] : undefined;
    return name && !name.startsWith(".")
      ? { kind: "app", path: `assets/${name}`, worker: isWorkerPath(`assets/${name}`) }
      : { kind: "denied" };
  }
  return { kind: "denied" };
}

export const GAME_SCHEME = "forge-game";

/** Only a play id the shell issued may be a host. */
export function isPlayHost(host: string, active: ReadonlySet<string>): boolean {
  return active.has(host);
}
