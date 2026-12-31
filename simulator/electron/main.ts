/**
 * The Forge simulator: an Electron app that looks and acts like the handheld on a PC.
 *
 *  - one device-frame window (frame page) with a launcher view and, while a game runs, a game view
 *    laid over the 1280x720 screen
 *  - shell main (the real `createShell`) behind one IPC channel that only the launcher may use
 *  - the AI service in its own process (a utility process), the only one that talks to providers
 *  - each game in its own sandboxed renderer: own session, no network, only the gamepad, content
 *    only from forge-game://game/ (its recipe, the approved asset library and the game runtime)
 *  - fake battery, heat and Wi-Fi, on-screen buttons and a PC mic with local speech to text
 *
 * Built by `pnpm simulator` (scripts/run.ts) and started with FORGE_ROOT set to the repo root.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import {
  BrowserWindow,
  Menu,
  WebContentsView,
  app,
  ipcMain,
  protocol,
  session,
  utilityProcess,
  type WebContents,
} from "electron";
import {
  accessDataOf,
  aiProcess,
  remoteAi,
  remoteClaude,
  remoteHome,
  remoteMaker,
} from "@forge/ai-service/remote";
import { type RunningRetro, createRetro } from "@forge/emulator";
import { DEVICE_BUTTONS, type Platform, type StoreId } from "@forge/platform";
import { fileSecret, fileStore, localDate } from "@forge/platform/node";
import {
  type DeviceStatus,
  type SpeechOutcome,
  createShell,
  fakeAi,
  fakeClaude,
  fakeMaker,
} from "@forge/shell";
import {
  GAME_BLOCKED_URLS,
  gameCsp,
  testHookAllowed,
  GAME_SCHEME,
  GAME_WEB_PREFERENCES,
  LAUNCHER_WEB_PREFERENCES,
  createPlayRegistry,
  createShellDoor,
  createSpeechSession,
  gamePermissionAllowed,
  noticesFor,
  routeGameRequest,
} from "@forge/shell/host";
import { readBuiltinCovers } from "@forge/shell/covers";
import { importHost } from "@forge/shell/import";
import { standInUpdates } from "@forge/shell/stand-in-updates";
import { buildBundle } from "@forge/game-lib/build";
import { checkPackage } from "@forge/game-lib";
import { createServer } from "vite";
import { findGameFolders, readGameFolder } from "../../scripts/game-folder.ts";
import { createFakeDevice } from "../src/device.ts";
import { shotsWindowSnapshotter } from "../../device/electron/shots-window.ts";

const root = resolve(process.env.FORGE_ROOT ?? process.cwd());
const dist = join(root, "simulator", "dist");
const dataDir = process.env.FORGE_SIM_DATA ?? join(root, ".forge", "simulator");
const libraryDir = join(root, "assets", "library");

/** The built-in games (game packages under games/), built from source at start-up. */
async function readBuiltinGames(): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const dir of findGameFolders(join(root, "games"))) {
    const built = await buildBundle(readGameFolder(dir));
    if (built.bundle) out.push(built.bundle);
    else console.warn(`[games] ${dir} did not build: ${built.errors.join("; ")}`);
  }
  return out;
}

// RetroArch (session 8). The ROM folder holds one folder per console (roms/snes/Game.sfc); none of
// it is ever committed. Without RetroArch the launcher still lists the games, but can't play them.
const retroExe = process.env.FORGE_RETROARCH || undefined;
const romsDir = process.env.FORGE_ROMS ?? join(root, "emulator", "roms");
// The fake microSD card: a folder, with the frame's "SD card" switch to put it in and out.
const cardDir = process.env.FORGE_CARD ?? join(dataDir, "sdcard");
let cardIn = true;
const retro = createRetro({
  romsDir,
  biosDir: process.env.FORGE_BIOS ?? join(root, "emulator", "bios"),
  coresDir:
    process.env.FORGE_RETRO_CORES ??
    (retroExe ? join(dirname(retroExe), "cores") : join(root, "emulator", "cores")),
  dataDir: join(dataDir, "retro"),
  executable: retroExe,
});

protocol.registerSchemesAsPrivileged([
  {
    scheme: GAME_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const MIME: Record<string, string> = {
  ".json": "application/json",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ttf": "font/ttf",
  ".md": "text/plain",
};

async function main(): Promise<void> {
  await app.whenReady();
  Menu.setApplicationMenu(null);

  // --- device, platform and shell ------------------------------------------------------------
  const device = createFakeDevice();
  const stores: Record<StoreId, ReturnType<typeof fileStore>> = {
    adult: fileStore(dataDir, "adult"),
    kid: fileStore(dataDir, "kid"),
    system: fileStore(dataDir, "system"),
  };
  const secret = fileSecret(dataDir);
  const platform: Platform = {
    store: (id) => stores[id],
    secret: async () => secret,
    clock: { now: () => Date.now(), localDate: () => localDate() },
    card: async () => {
      if (!cardIn) return undefined;
      await mkdir(cardDir, { recursive: true });
      return cardDir;
    },
    battery: device.battery,
    wifi: device.wifi,
    thermal: device.thermal,
    onInput: device.onInput,
    onStatusChange: device.onStatusChange,
  };
  // The AI service runs in its own process (started on first use). Shell main passes the mode
  // and, from its encrypted store, the keys with each call; nothing else in the app sees them.
  const ai = aiProcess(
    () =>
      utilityProcess.fork(join(root, "ai-service", "src", "remote", "process.ts"), [], {
        serviceName: "Forge AI service",
      }),
    (event) => {
      if (event.event === "claude.changed") void shell.signInChanged(event);
    },
  );
  const fake = fakeAi();
  // the look check's hidden picture window, set up once the game sessions are (below)
  const shots: { take?: ReturnType<typeof shotsWindowSnapshotter> } = {};
  const shell = await createShell({
    snapshot: (bundle, list, gentle) =>
      shots.take ? shots.take(bundle, list, gentle) : Promise.resolve(null),
    platform,
    retro: retro.catalog,
    imports: importHost({ romsDir, card: () => platform.card!() }),
    // updates: a stand-in that installs and restarts nothing (a `.raucb` on the card is offered)
    updates: {
      dir: join(dataDir, "updates"),
      card: () => platform.card!(),
      control: standInUpdates({ dir: join(dataDir, "updates"), installMs: 4000 }),
    },
    builtinGames: await readBuiltinGames(),
    builtinCovers: readBuiltinCovers(join(root, "assets", "covers")),
    createAi: process.env.FORGE_FAKE_AI
      ? () => fake.service
      : (config) => remoteAi(ai.send, () => ({ access: accessDataOf(config) })),
    // game packages are built in the background by the same process (session 14)
    ...(process.env.FORGE_FAKE_AI
      ? { maker: fakeMaker(), claude: fakeClaude() }
      : {
          createClaude: (config: Parameters<typeof accessDataOf>[0]) =>
            remoteClaude(ai.send, () => ({ access: accessDataOf(config) })),
          createMaker: (config: Parameters<typeof accessDataOf>[0]) =>
            remoteMaker(ai.send, () => ({ access: accessDataOf(config) })),
          createHome: (config: Parameters<typeof accessDataOf>[0]) =>
            remoteHome(ai.send, () => ({ access: accessDataOf(config) })),
        }),
  });
  void shell.resumeBuilds();
  const plays = createPlayRegistry();

  // --- the dev server that bundles the pages (frame, launcher, game, speech) ------------------
  const vite = await createServer({
    root,
    configFile: false,
    appType: "mpa",
    publicDir: false,
    logLevel: "warn",
    optimizeDeps: { exclude: ["@babylonjs/havok"] },
    server: { port: 5175, strictPort: false, hmr: false },
  });
  await vite.listen();
  const address = vite.httpServer?.address();
  const base = `http://localhost:${typeof address === "object" && address ? address.port : 5175}`;

  // --- windows --------------------------------------------------------------------------------
  const win = new BrowserWindow({
    width: 1520,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    title: "Forge simulator",
    icon: join(root, "assets", "brand", "forge-mark-256.png"),
    backgroundColor: "#0b0c10",
    webPreferences: {
      ...LAUNCHER_WEB_PREFERENCES,
      preload: join(dist, "frame-preload.cjs"),
    },
  });
  const launcher = new WebContentsView({
    webPreferences: { ...LAUNCHER_WEB_PREFERENCES, preload: join(dist, "launcher-preload.cjs") },
  });
  win.contentView.addChildView(launcher);

  let screen = { x: 0, y: 0, width: 1, height: 1 };
  let gameView: WebContentsView | undefined;
  let gamePlayId: string | undefined;
  const layout = () => {
    const b = {
      x: Math.round(screen.x),
      y: Math.round(screen.y),
      width: Math.max(1, Math.round(screen.width)),
      height: Math.max(1, Math.round(screen.height)),
    };
    launcher.setBounds(b);
    gameView?.setBounds(b);
  };

  const lockNavigation = (wc: WebContents, allowed: (url: string) => boolean) => {
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", (e, url) => allowed(url) || e.preventDefault());
  };
  lockNavigation(win.webContents, (u) => u.startsWith(base));
  lockNavigation(launcher.webContents, (u) => u.startsWith(base));

  // Only the launcher may use the microphone; everything else in the default session may not.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) =>
    cb(wc === launcher.webContents && permission === "media"),
  );
  session.defaultSession.setPermissionCheckHandler(
    (wc, permission) => wc === launcher.webContents && permission === "media",
  );

  void win.loadURL(`${base}/simulator/frame/index.html`);
  void launcher.webContents.loadURL(`${base}/shell/ui/index.html`);
  win.on("closed", () => app.quit());

  const target = () => (gameView && !gameView.webContents.isDestroyed() ? gameView : launcher);

  // --- fake hardware: status out, buttons in --------------------------------------------------
  const statusNow = (): DeviceStatus => {
    const s = device.state();
    return { ...s, notices: noticesFor(s) };
  };
  device.onStatusChange(() => {
    for (const wc of [win.webContents, launcher.webContents]) wc.send("forge:status", statusNow());
  });
  ipcMain.handle("forge:device-status", () => statusNow());

  const fromFrame = (e: { sender: WebContents }) => e.sender === win.webContents;
  ipcMain.on("forge-frame:screen", (e, rect: typeof screen) => {
    if (!fromFrame(e) || !rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite))
      return;
    screen = rect;
    layout();
  });
  ipcMain.on("forge-frame:battery", (e, v: { percent: number; charging: boolean }) => {
    if (fromFrame(e)) device.setBattery(Number(v.percent), Boolean(v.charging));
  });
  ipcMain.on("forge-frame:temperature", (e, c: number) => {
    if (fromFrame(e)) device.setTemperature(Number(c));
  });
  ipcMain.on("forge-frame:wifi", (e, on: boolean) => {
    if (fromFrame(e)) device.setWifi(Boolean(on));
  });
  ipcMain.on("forge-frame:card", (e, on: boolean) => {
    if (fromFrame(e)) cardIn = Boolean(on);
  });
  ipcMain.on("forge-frame:input", (e, ev: unknown) => {
    if (!fromFrame(e) || typeof ev !== "object" || ev === null) return;
    const v = ev as Record<string, unknown>;
    if (
      v.type === "button" &&
      typeof v.button === "string" &&
      (DEVICE_BUTTONS as readonly string[]).includes(v.button) &&
      typeof v.pressed === "boolean"
    ) {
      device.emit({
        type: "button",
        button: v.button as (typeof DEVICE_BUTTONS)[number],
        pressed: v.pressed,
      });
    } else if (v.type === "stick" && typeof v.stick === "object" && v.stick) {
      const s = v.stick as Record<string, unknown>;
      if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
        device.emit({ type: "stick", stick: { x: Number(s.x), y: Number(s.y) } });
      }
    }
  });
  device.onInput((event) => target().webContents.send("forge:input", event));

  // --- shell IPC: only the launcher ------------------------------------------------------------
  const door = createShellDoor(shell, plays);
  ipcMain.handle("forge:shell", (e, request: unknown) =>
    door(e.sender === launcher.webContents, request),
  );

  // --- game windows ----------------------------------------------------------------------------
  const closeGame = (reason?: "quit" | "stopped" | "crashed" | "error") => {
    const view = gameView;
    const playId = gamePlayId;
    gameView = undefined;
    gamePlayId = undefined;
    if (!view) return;
    win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (reason && playId) launcher.webContents.send("forge:game-closed", { playId, reason });
    launcher.webContents.focus();
  };

  const proxy = async (path: string): Promise<Response> => {
    const r = await fetch(`${base}${path}`);
    return new Response(r.body, { status: r.status, headers: r.headers });
  };

  /** The sandboxed session a play's game page runs in: its own files only, no network. */
  const gameSession = (playId: string) => {
    const ses = session.fromPartition(`forge-game-${playId}`);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(gamePermissionAllowed(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => gamePermissionAllowed(permission));
    ses.webRequest.onBeforeRequest({ urls: GAME_BLOCKED_URLS }, (_d, cb) => cb({ cancel: true }));
    ses.protocol.handle(GAME_SCHEME, async (req) => {
      const url = new URL(req.url);
      const kind = plays.kindFor(playId);
      if (url.host !== "game" || kind === undefined)
        return new Response("Forbidden", { status: 403 });
      const route = routeGameRequest(url.pathname);
      const withCsp = (res: Response): Response => {
        const csp = gameCsp(route, kind);
        if (csp) res.headers.set("content-security-policy", csp);
        return res;
      };
      try {
        switch (route.kind) {
          case "page":
            return withCsp(await proxy("/device/game/index.html"));
          case "recipe":
            return kind === "recipe"
              ? Response.json(plays.recipeFor(playId))
              : new Response("Not found", { status: 404 });
          case "package":
            return kind === "package"
              ? withCsp(Response.json(plays.packageFor(playId)))
              : new Response("Not found", { status: 404 });
          case "saved":
            return Response.json(plays.savedFor(playId));
          case "settings":
            return Response.json(plays.settingsFor(playId));
          case "app":
            return withCsp(await proxy(route.path + url.search));
          case "library": {
            const file = normalize(join(libraryDir, route.path));
            if (!file.startsWith(libraryDir + sep))
              return new Response("Forbidden", { status: 403 });
            const ext = file.slice(file.lastIndexOf(".")).toLowerCase();
            return withCsp(
              new Response(await readFile(file), {
                headers: { "content-type": MIME[ext] ?? "application/octet-stream" },
              }),
            );
          }
          default:
            console.warn(`[game] refused ${url.pathname}`);
            return new Response("Forbidden", { status: 403 });
        }
      } catch {
        console.warn(`[game] not found ${url.pathname}`);
        return new Response("Not found", { status: 404 });
      }
    });
    return ses;
  };
  shots.take = shotsWindowSnapshotter({
    plays,
    gameSession,
    pageUrl: `${GAME_SCHEME}://game/`,
    preload: join(dist, "game-shots-preload.cjs"),
  });
  // Dev check of the picture window: FORGE_TRY_SHOTS="<bundle.json>|level,level" photographs a
  // made game at startup into .forge/shots-try/ (not a feature; the look check calls it itself)
  if (process.env.FORGE_TRY_SHOTS) {
    const [file, levels] = process.env.FORGE_TRY_SHOTS.split("|");
    void (async () => {
      const checked = await checkPackage(JSON.parse(await readFile(resolve(file!), "utf8")));
      if (!checked.ok) return console.warn("[shots] that bundle doesn't check");
      const list = (levels ?? "").split(",").map((level, i) => ({ level, at: i ? 0.5 : 0.3 }));
      const t0 = Date.now();
      const pictures = await shots.take!(checked.bundle, list, false);
      const out = join(root, ".forge", "shots-try");
      await mkdir(out, { recursive: true });
      for (const [i, png] of (pictures ?? []).entries())
        await writeFile(join(out, `shot-${i + 1}.png`), Buffer.from(png, "base64"));
      console.log(`[shots] ${pictures ? pictures.length : "no"} pictures in ${Date.now() - t0} ms`);
    })();
  }

  const openGame = (playId: string): boolean => {
    if (plays.kindFor(playId) === undefined) return false;
    closeGame();
    const ses = gameSession(playId);

    // The bot's test hook: adult mode, unpackaged, non-release only (the shell's own mode).
    const testPreload = join(dist, "game-test-preload.cjs");
    const testHook =
      testHookAllowed({
        packaged: app.isPackaged,
        release: process.env.FORGE_RELEASE === "1",
        mode: shell.mode(),
      }) && existsSync(testPreload);
    const view = new WebContentsView({
      webPreferences: {
        ...GAME_WEB_PREFERENCES,
        session: ses,
        preload: testHook ? testPreload : join(dist, "game-preload.cjs"),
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

  // --- RetroArch: a native process, one at a time, only for a retro play the shell issued -----------
  let retroRun: { playId: string; run: RunningRetro } | undefined;
  const stopRetro = () => {
    const current = retroRun;
    retroRun = undefined; // First, so its exit isn't reported as if the player had left.
    current?.run.stop();
  };
  ipcMain.handle("forge:retro-open", async (e, playId: unknown) => {
    if (e.sender !== launcher.webContents || typeof playId !== "string") return false;
    // The shell re-checks the ROM and, in kid mode, the approval; nothing else names a file.
    const launch = await shell.retroLaunch(playId);
    if (!launch) return false;
    closeGame();
    stopRetro();
    try {
      const run = await retro.runner.launch(launch.rom, launch.mode, {
        fullscreen: false,
        ...(launch.legacy ? {} : { child: launch.child }),
      });
      retroRun = { playId, run };
      void run.done.then((reason) => {
        if (retroRun?.run !== run) return;
        retroRun = undefined;
        launcher.webContents.send("forge:game-closed", { playId, reason });
        win.focus();
        launcher.webContents.focus();
      });
      return true;
    } catch (error) {
      console.warn(`[retro] ${error instanceof Error ? error.message : "could not start"}`);
      return false;
    }
  });

  ipcMain.handle("forge:game-open", (e, playId: unknown) =>
    e.sender === launcher.webContents && typeof playId === "string" ? openGame(playId) : false,
  );
  ipcMain.handle("forge:game-close", (e) => {
    if (e.sender === launcher.webContents) {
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

  // --- talk button: PC mic audio to text, here, never sent anywhere ----------------------------
  let sttWin: BrowserWindow | undefined;
  let jobId = 0;
  const jobs = new Map<number, (r: { text: string; error?: string }) => void>();
  const sttWindow = (): BrowserWindow => {
    if (sttWin && !sttWin.isDestroyed()) return sttWin;
    sttWin = new BrowserWindow({
      show: false,
      webPreferences: {
        ...LAUNCHER_WEB_PREFERENCES,
        partition: "persist:forge-stt",
        preload: join(dist, "stt-preload.cjs"),
      },
    });
    void sttWin.loadURL(`${base}/simulator/stt/index.html`);
    return sttWin;
  };
  ipcMain.on("forge-stt:result", (e, v: { id: number; text: string; error?: string }) => {
    if (e.sender !== sttWin?.webContents) return;
    const done = jobs.get(v.id);
    jobs.delete(v.id);
    done?.(v);
  });
  ipcMain.on("forge-stt:progress", (_e, m: string) =>
    console.log(`[speech] ${String(m).slice(0, 200)}`),
  );

  // Test hook: FORGE_FAKE_SPEECH="make a cat platformer|yes|make it faster" answers each press of
  // the talk button in turn, so the whole voice loop can be tested without a voice.
  const scripted = process.env.FORGE_FAKE_SPEECH?.split("|");
  const transcriber = {
    transcribe: (pcm: Float32Array) =>
      scripted
        ? Promise.resolve(scripted.shift() ?? "")
        : new Promise<string>((resolveText, reject) => {
            const w = sttWindow();
            const id = ++jobId;
            const timer = setTimeout(() => {
              jobs.delete(id);
              reject(new Error("speech timed out"));
            }, 180_000);
            jobs.set(id, (r) => {
              clearTimeout(timer);
              if (r.error) reject(new Error(r.error));
              else resolveText(r.text);
            });
            const send = () => w.webContents.send("forge-stt:audio", { id, pcm });
            if (w.webContents.isLoading()) w.webContents.once("did-finish-load", send);
            else send();
          }),
  };
  ipcMain.handle("forge:transcribe", async (e, pcm: unknown): Promise<SpeechOutcome> => {
    if (e.sender !== launcher.webContents) return { ok: false, reason: "failed" };
    const data =
      pcm instanceof Float32Array
        ? pcm
        : pcm instanceof ArrayBuffer
          ? new Float32Array(pcm)
          : undefined;
    if (!data) return { ok: false, reason: "failed" };
    const speech = createSpeechSession(transcriber);
    speech.push(data);
    return speech.finish();
  });

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    stopRetro();
    ai.stop();
    void vite.close();
  });
}

void main();
