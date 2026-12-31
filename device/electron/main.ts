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
 *  - the AI service in its own process, and RetroArch as a native process for retro games
 *
 * The same sandbox as the simulator, from the same code (`@forge/shell/host`).
 *
 * In the OS image this app is one of two sessions, one per mode, each its own Linux user with no
 * network (`FORGE_GUARD_SOCKET` is set). Which mode it is comes from the root helper, by the
 * socket this user could open; the PIN, the adult's records and the AI keys stay with the helper,
 * the AI service is another user's process behind a socket, a kid session sees the adult's games
 * only through the helper's approved view, and RetroArch always runs in its sandbox. On a PC
 * (`pnpm device`) none of that exists and the app keeps everything itself, like the simulator.
 *
 * Not here yet: the mic and speech to text (Phase 1).
 */
import { existsSync, readFileSync, readdirSync, writeSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  BrowserWindow,
  Menu,
  WebContentsView,
  app,
  ipcMain,
  protocol,
  session,
  utilityProcess,
} from "electron";
import {
  type AiProcess,
  accessDataOf,
  aiProcess,
  remoteAi,
  remoteAiStatus,
  remoteClaude,
  remoteHome,
  remoteMaker,
} from "@forge/ai-service/remote";
import { type RunningRetro, createRetro } from "@forge/emulator";
import {
  type ShellOptions,
  type SpeechOutcome,
  approvedGamesStore,
  createRemoteGuard,
  createShell,
  fakeAi,
  fakeClaude,
  fakeMaker,
} from "@forge/shell";
import {
  GAME_BLOCKED_URLS,
  GAME_SCHEME,
  GAME_WEB_PREFERENCES,
  gameCsp,
  testHookAllowed,
  LAUNCHER_WEB_PREFERENCES,
  createPlayRegistry,
  createShellDoor,
  gamePermissionAllowed,
  routePackagedGameRequest,
} from "@forge/shell/host";
import { readBuiltinCovers } from "@forge/shell/covers";
import { shotsWindowSnapshotter } from "./shots-window.ts";
import { READY_FILE_ENV, markReady } from "../src/health.ts";
import { createLinuxPlatform } from "../src/linux-platform.ts";
import { contentType, insideDir } from "../src/paths.ts";
import { retroOptionsFromEnv } from "../src/retro.ts";
import { importHost } from "@forge/shell/import";
import { type Channel, connectChannel } from "../src/socket-channel.ts";
import { DEVICE_SCALE_FACTOR, deviceWindowOptions, isWindowed } from "../src/window.ts";

const APP_SCHEME = "forge-app";
const LAUNCHER_URL = `${APP_SCHEME}://launcher/`;
const STATUS_POLL_MS = 10_000;

// The built app: this file's folder holds launcher/, game/, library/ and the two preloads.
const appDir = import.meta.dirname;
const launcherDir = join(appDir, "launcher");
const gameDir = join(appDir, "game");
const libraryDir = join(appDir, "library");
const gamesDir = join(appDir, "games");
const dataDir = process.env.FORGE_DATA ?? "/data/forge";
// A release build says so here and has no test preload file at all (see `pnpm device:build --release`).
const releaseBuild = process.env.FORGE_RELEASE === "1";

/** The games that ship with the device: checked bundles built into the app (the shell checks them). */
function readBuiltinGames(): unknown[] {
  if (!existsSync(gamesDir)) return [];
  const out: unknown[] = [];
  for (const file of readdirSync(gamesDir)) {
    if (!file.endsWith(".forge.json")) continue;
    try {
      out.push(JSON.parse(readFileSync(join(gamesDir, file), "utf8")));
    } catch {
      console.warn(`forge: ${file} is not readable`);
    }
  }
  return out;
}
// Set by the OS image's session units, and only there: this app is behind the wall.
const guardSocket = process.env.FORGE_GUARD_SOCKET || undefined;
const aiSocket = process.env.FORGE_AI_SOCKET ?? "/run/forge-ai/unknown.sock";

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
  const walled = guardSocket !== undefined;
  const fake = fakeAi();
  /** Getting games on (session 20): into the same ROM folder RetroArch lists. */
  const imports = () =>
    importHost({
      romsDir: retroOptions.romsDir,
      ...(platform.card ? { card: () => platform.card!() } : {}),
    });
  let aiChild: AiProcess | undefined;
  let aiChannel: Channel | undefined;
  let online = false;
  const card = walled
    ? { dir: "/run/forge-card/sd", mounts: "/proc/mounts" }
    : process.env.FORGE_CARD
      ? { dir: resolve(process.env.FORGE_CARD) }
      : undefined;
  const retroOptions = retroOptionsFromEnv(process.env, { dataDir, walled });
  const retro = createRetro(retroOptions);
  const platform = createLinuxPlatform({
    dataDir,
    ...(card ? { card } : {}),
    // In the image the kid's games are in the kid user's folder, which the adult's session
    // shares through a group. This app has no network there; the AI service says if there is one.
    ...(walled
      ? {
          stores: { kid: { dir: process.env.FORGE_KID_DATA ?? dataDir, shared: true } },
          online: () => online,
        }
      : {}),
  });

  let shellOptions: ShellOptions;
  if (guardSocket) {
    // Who this session is: the root helper's answer on the one socket this user can open.
    const { role, guard, approvedGames } = await createRemoteGuard(
      connectChannel(guardSocket).send,
    );
    if (role !== "adult" && role !== "kid") throw new Error("this is not an app session");
    console.log(`forge: ${role} session`);
    const channel = connectChannel(aiSocket);
    aiChannel = channel;
    shellOptions = {
      platform,
      retro: retro.catalog,
      guard,
      // Another user's process: it asks the helper for the keys itself, so none ever come here.
      ai: process.env.FORGE_FAKE_AI ? fake.service : remoteAi(channel.send),
      maker: process.env.FORGE_FAKE_AI ? fakeMaker() : remoteMaker(channel.send),
      // a kid's session can't reach the ROM folder or the card at all
      ...(role === "adult" ? { imports: imports() } : {}),
      // updating is the adult's too; the download stays in the adult's own folder
      ...(role === "adult"
        ? {
            updates: {
              dir: join(dataDir, "updates"),
              ...(platform.card ? { card: () => platform.card!() } : {}),
            },
          }
        : {}),
      // signing in to Claude is the AI service's to do: it keeps the result in the guard itself
      claude: process.env.FORGE_FAKE_AI ? fakeClaude() : remoteClaude(channel.send),
      ...(process.env.FORGE_FAKE_AI ? {} : { home: remoteHome(channel.send) }),
      // The adult's games are in a folder the kid's user can't read. The helper hands over the
      // approved ones, one at a time, and nothing else of the adult's.
      ...(role === "kid"
        ? { stores: { adult: approvedGamesStore(approvedGames), kid: platform.store("kid") } }
        : {}),
    };
  } else {
    // On a PC: the AI service is a child of this app, started on first use. This app holds the
    // keys (encrypted) and passes them, with the mode, on each call.
    const child = aiProcess(
      () => utilityProcess.fork(join(appDir, "ai.mjs"), [], { serviceName: "Forge AI service" }),
      (event) => {
        if (event.event === "claude.changed") void shell.signInChanged(event);
      },
    );
    aiChild = child;
    shellOptions = {
      platform,
      retro: retro.catalog,
      imports: imports(),
      createAi: process.env.FORGE_FAKE_AI
        ? () => fake.service
        : (config) => remoteAi(child.send, () => ({ access: accessDataOf(config) })),
      ...(process.env.FORGE_FAKE_AI
        ? { maker: fakeMaker(), claude: fakeClaude() }
        : {
            createClaude: (config: Parameters<typeof accessDataOf>[0]) =>
              remoteClaude(child.send, () => ({ access: accessDataOf(config) })),
            createMaker: (config: Parameters<typeof accessDataOf>[0]) =>
              remoteMaker(child.send, () => ({ access: accessDataOf(config) })),
            createHome: (config: Parameters<typeof accessDataOf>[0]) =>
              remoteHome(child.send, () => ({ access: accessDataOf(config) })),
          }),
    };
  }
  // the look check's hidden picture window, set up once the game sessions are (below)
  const shots: { take?: ReturnType<typeof shotsWindowSnapshotter> } = {};
  const shell = await createShell({
    ...shellOptions,
    builtinGames: readBuiltinGames(),
    builtinCovers: readBuiltinCovers(join(appDir, "covers")),
    snapshot: (bundle, list, gentle) =>
      shots.take ? shots.take(bundle, list, gentle) : Promise.resolve(null),
  });
  void shell.resumeBuilds();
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
    icon: join(appDir, "icon.png"),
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
  const pollStatus = async () => {
    if (aiChannel) online = (await remoteAiStatus(aiChannel.send)).online;
    platform.poll();
  };
  void pollStatus();
  setInterval(() => void pollStatus(), STATUS_POLL_MS).unref();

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

  /** The sandboxed session a play's game page runs in: its own files only, no network. */
  const gameSession = (playId: string) => {
    const ses = session.fromPartition(`forge-game-${playId}`);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(gamePermissionAllowed(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => gamePermissionAllowed(permission));
    ses.webRequest.onBeforeRequest({ urls: GAME_BLOCKED_URLS }, (_d, cb) => cb({ cancel: true }));
    ses.protocol.handle(GAME_SCHEME, (req) => {
      const url = new URL(req.url);
      const kind = plays.kindFor(playId);
      if (url.host !== "game" || kind === undefined) return forbidden();
      const route = routePackagedGameRequest(url.pathname);
      const serve = async (): Promise<Response> => {
        switch (route.kind) {
          case "page":
            return serveFile(join(gameDir, "index.html"));
          case "recipe":
            return kind === "recipe" ? Response.json(plays.recipeFor(playId)) : notFound();
          case "package":
            return kind === "package" ? Response.json(plays.packageFor(playId)) : notFound();
          case "saved":
            return Response.json(plays.savedFor(playId));
          case "settings":
            return Response.json(plays.settingsFor(playId));
          case "app":
            return serveFile(insideDir(gameDir, route.path));
          case "library":
            return serveFile(insideDir(libraryDir, route.path));
          default:
            console.warn(`[game] refused ${url.pathname}`);
            return forbidden();
        }
      };
      return serve().then((res) => {
        const csp = gameCsp(route, kind);
        if (csp) res.headers.set("content-security-policy", csp);
        return res;
      });
    });
    return ses;
  };
  shots.take = shotsWindowSnapshotter({
    plays,
    gameSession,
    pageUrl: `${GAME_SCHEME}://game/`,
    preload: join(appDir, "game-shots-preload.cjs"),
  });

  const openGame = (playId: string): boolean => {
    if (plays.kindFor(playId) === undefined) return false;
    closeGame();
    const ses = gameSession(playId);

    // The bot's test hook: only when shell main allows it, and only if the build has the file.
    const testPreload = join(appDir, "game-test-preload.cjs");
    const testHook =
      testHookAllowed({ packaged: app.isPackaged, release: releaseBuild, mode: shell.mode() }) &&
      existsSync(testPreload);

    const view = new WebContentsView({
      webPreferences: {
        ...GAME_WEB_PREFERENCES,
        session: ses,
        preload: testHook ? testPreload : join(appDir, "game-preload.cjs"),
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

  // --- RetroArch: a native process, one at a time, only for a retro play the shell issued ------
  let retroRun: { playId: string; run: RunningRetro } | undefined;
  const stopRetro = () => {
    const current = retroRun;
    retroRun = undefined; // First, so its exit isn't reported as if the player had left.
    current?.run.stop();
  };
  ipcMain.handle("forge:retro-open", async (e, playId: unknown) => {
    if (e.sender !== launcher || typeof playId !== "string") return false;
    // The shell re-checks the ROM and, in kid mode, the approval; nothing else names a file.
    const launch = await shell.retroLaunch(playId);
    if (!launch) return false;
    closeGame();
    stopRetro();
    try {
      const run = await retro.runner.launch(launch.rom, launch.mode, {
        fullscreen: !isWindowed(process.env),
        ...(launch.legacy ? {} : { child: launch.child }),
      });
      retroRun = { playId, run };
      void run.done.then((reason) => {
        if (retroRun?.run !== run) return;
        retroRun = undefined;
        // RetroArch's own output is not kept (it names the game file); this much is.
        if (reason === "crashed") console.warn("[retro] the game stopped by itself");
        if (launcher.isDestroyed()) return;
        launcher.send("forge:game-closed", { playId, reason });
        win.focus();
        launcher.focus();
      });
      return true;
    } catch (error) {
      console.warn(`[retro] ${error instanceof Error ? error.message : "could not start"}`);
      return false;
    }
  });

  ipcMain.handle("forge:game-open", (e, playId: unknown) =>
    e.sender === launcher && typeof playId === "string" ? openGame(playId) : false,
  );
  ipcMain.handle("forge:game-close", (e) => {
    if (e.sender === launcher) {
      closeGame();
      stopRetro();
    }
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
  ipcMain.handle("forge:transcribe", (): SpeechOutcome => ({ ok: false, reason: "failed" }));

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    stopRetro();
    aiChild?.stop();
  });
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
