/**
 * The Forge device app: what runs on the handheld, full screen under the `cage` compositor, and
 * in the OS image's virtual machines.
 *
 *  - one window, the launcher, with the game view laid over it while a game runs
 *  - shell main (the real `createShell`) behind one IPC channel that only the launcher may use
 *  - each game in its own sandboxed renderer: own session, no network, only the gamepad, content
 *    only from forge-game://game/ (its recipe, the approved asset library and the game bundle)
 *  - everything is served from files built ahead of time (`pnpm device:build`); nothing is
 *    compiled or downloaded on the device
 *
 * The same sandbox as the simulator, from the same code (`@forge/shell/host`). Not here yet:
 * RetroArch, the mic and speech to text, and the AI service in its own process (session 9b and
 * Phase 1).
 */
import { writeSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BrowserWindow, Menu, WebContentsView, app, ipcMain, protocol, session } from "electron";
import { createAiService } from "@forge/ai-service";
import { type SpeechOutcome, createShell, fakeAi } from "@forge/shell";
import {
  GAME_BLOCKED_URLS,
  GAME_SCHEME,
  GAME_WEB_PREFERENCES,
  LAUNCHER_WEB_PREFERENCES,
  createPlayRegistry,
  createShellDoor,
  gamePermissionAllowed,
  routePackagedGameRequest,
} from "@forge/shell/host";
import { READY_FILE_ENV, markReady } from "../src/health.ts";
import { createLinuxPlatform } from "../src/linux-platform.ts";
import { contentType, insideDir } from "../src/paths.ts";
import { DEVICE_SCALE_FACTOR, deviceWindowOptions, isWindowed } from "../src/window.ts";

const APP_SCHEME = "forge-app";
const LAUNCHER_URL = `${APP_SCHEME}://launcher/`;
const STATUS_POLL_MS = 10_000;

// The built app: this file's folder holds launcher/, game/, library/ and the two preloads.
const appDir = import.meta.dirname;
const launcherDir = join(appDir, "launcher");
const gameDir = join(appDir, "game");
const libraryDir = join(appDir, "library");
const dataDir = process.env.FORGE_DATA ?? "/data/forge";

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  {
    scheme: GAME_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

if (!isWindowed(process.env)) {
  app.commandLine.appendSwitch("force-device-scale-factor", DEVICE_SCALE_FACTOR);
}

const forbidden = () => new Response("Forbidden", { status: 403 });
const notFound = () => new Response("Not found", { status: 404 });

async function serveFile(file: string | undefined): Promise<Response> {
  if (!file) return forbidden();
  try {
    return new Response(await readFile(file), { headers: { "content-type": contentType(file) } });
  } catch {
    return notFound();
  }
}

async function main(): Promise<void> {
  await app.whenReady();
  Menu.setApplicationMenu(null);

  // --- platform and shell --------------------------------------------------------------------
  const platform = createLinuxPlatform({ dataDir });
  const fake = fakeAi();
  const shell = await createShell({
    platform,
    createAi: process.env.FORGE_FAKE_AI ? () => fake.service : createAiService,
  });
  const plays = createPlayRegistry();

  // --- the launcher's own files, and nothing else, on forge-app://launcher/ --------------------
  protocol.handle(APP_SCHEME, (req) => {
    const url = new URL(req.url);
    if (url.host !== "launcher") return forbidden();
    let path: string;
    try {
      path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      return forbidden();
    }
    return serveFile(insideDir(launcherDir, path || "index.html"));
  });

  // Nothing in the default session gets a permission (the mic comes with the dev board).
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  // --- the window ------------------------------------------------------------------------------
  const win = new BrowserWindow({
    ...deviceWindowOptions(isWindowed(process.env)),
    webPreferences: {
      ...LAUNCHER_WEB_PREFERENCES,
      preload: join(appDir, "launcher-preload.cjs"),
    },
  });
  const launcher = win.webContents;
  launcher.setWindowOpenHandler(() => ({ action: "deny" }));
  launcher.on("will-navigate", (e, url) => url.startsWith(LAUNCHER_URL) || e.preventDefault());
  // A launcher that died is started again; the shell's state lives here in main, not in the page.
  launcher.on("render-process-gone", () => void win.loadURL(LAUNCHER_URL));
  void win.loadURL(LAUNCHER_URL);
  win.on("closed", () => app.quit());

  let gameView: WebContentsView | undefined;
  let gamePlayId: string | undefined;
  const layout = () => {
    const [width = 1, height = 1] = win.getContentSize();
    gameView?.setBounds({ x: 0, y: 0, width, height });
  };
  win.on("resize", layout);

  // --- device status -----------------------------------------------------------------------------
  ipcMain.handle("forge:device-status", () => platform.status());
  platform.onStatusChange?.(() => {
    if (!launcher.isDestroyed()) launcher.send("forge:status", platform.status());
  });
  setInterval(() => platform.poll(), STATUS_POLL_MS).unref();

  // --- shell IPC: only the launcher ------------------------------------------------------------
  const door = createShellDoor(shell, plays);
  let ready = false;
  ipcMain.handle("forge:shell", async (e, request: unknown) => {
    const response = await door(e.sender === launcher, request);
    // The first answer the launcher gets from the shell proves the whole app came up: tell the OS.
    if (!ready && (response as { ok?: unknown } | null)?.ok === true) {
      ready = true;
      const told = markReady(process.env[READY_FILE_ENV]);
      console.log(`forge: shell ready${told ? "" : " (no ready file)"}`);
    }
    return response;
  });

  // --- game windows ----------------------------------------------------------------------------
  const closeGame = (reason?: "quit" | "stopped" | "crashed" | "error") => {
    const view = gameView;
    const playId = gamePlayId;
    gameView = undefined;
    gamePlayId = undefined;
    if (!view) return;
    win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (reason && playId && !launcher.isDestroyed())
      launcher.send("forge:game-closed", { playId, reason });
    if (!launcher.isDestroyed()) launcher.focus();
  };

  const openGame = (playId: string): boolean => {
    const recipe = plays.recipeFor(playId);
    if (recipe === undefined) return false;
    closeGame();
    const ses = session.fromPartition(`forge-game-${playId}`);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(gamePermissionAllowed(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => gamePermissionAllowed(permission));
    ses.webRequest.onBeforeRequest({ urls: GAME_BLOCKED_URLS }, (_d, cb) => cb({ cancel: true }));
    ses.protocol.handle(GAME_SCHEME, (req) => {
      const url = new URL(req.url);
      if (url.host !== "game") return forbidden();
      const route = routePackagedGameRequest(url.pathname);
      switch (route.kind) {
        case "page":
          return serveFile(join(gameDir, "index.html"));
        case "recipe":
          return Response.json(recipe);
        case "saved":
          return Response.json(plays.savedFor(playId));
        case "app":
          return serveFile(insideDir(gameDir, route.path));
        case "library":
          return serveFile(insideDir(libraryDir, route.path));
        default:
          console.warn(`[game] refused ${url.pathname}`);
          return forbidden();
      }
    });

    const view = new WebContentsView({
      webPreferences: {
        ...GAME_WEB_PREFERENCES,
        session: ses,
        preload: join(appDir, "game-preload.cjs"),
      },
    });
    const wc = view.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", (e) => e.preventDefault());
    wc.on("render-process-gone", () => closeGame("crashed"));
    wc.on("unresponsive", () => closeGame("crashed"));
    gameView = view;
    gamePlayId = playId;
    win.contentView.addChildView(view);
    layout();
    void wc.loadURL(`${GAME_SCHEME}://game/`);
    wc.focus();
    return true;
  };

  ipcMain.handle("forge:game-open", (e, playId: unknown) =>
    e.sender === launcher && typeof playId === "string" ? openGame(playId) : false,
  );
  ipcMain.handle("forge:game-close", (e) => {
    if (e.sender === launcher) closeGame();
  });
  ipcMain.on("forge-game:exit", (e, v: { reason?: string }) => {
    if (gameView && e.sender === gameView.webContents) {
      closeGame(v?.reason === "error" ? "error" : "quit");
    }
  });
  ipcMain.on("forge-game:ready", () => undefined);
  ipcMain.on("forge-game:save", (e, data: unknown) => {
    // Only the open game, for its own play; the shell checks the play and the data again.
    if (gameView && gamePlayId && e.sender === gameView.webContents)
      void shell.saveGame(gamePlayId, data);
  });

  // --- not on this build yet ---------------------------------------------------------------------
  ipcMain.handle("forge:retro-open", () => false);
  ipcMain.handle("forge:transcribe", (): SpeechOutcome => ({ ok: false, reason: "failed" }));

  app.on("window-all-closed", () => app.quit());
}

// Anything unexpected ends the app; on the device systemd starts it again.
function fatal(message: string): void {
  // Written at once: a line still queued when the app exits would never reach the system log.
  try {
    writeSync(2, `forge: ${message}\n`);
  } catch {
    // Nowhere to say it.
  }
  app.exit(1);
}

process.on("uncaughtException", (error) => {
  fatal(error instanceof Error ? (error.stack ?? error.message) : String(error));
});

void main().catch((error: unknown) => {
  fatal(`could not start: ${error instanceof Error ? error.message : String(error)}`);
});
