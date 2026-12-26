/**
 * Forge Home's main process (session 19): one window in the launcher's look, a tray icon that
 * keeps the helper running, and the core (`src/app.ts`) wired to Electron: the key kept with
 * safeStorage, the PC kept awake while a handheld's request runs, the firewall rule added only
 * through Windows' own elevation prompt, Ollama installed only after its checks pass.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  dialog,
  ipcMain,
  nativeImage,
  powerSaveBlocker,
  safeStorage,
} from "electron";
import { createHelperApp } from "../src/app.ts";
import { installOllama } from "../src/llm/install.ts";
import type { HelperRequest } from "../src/protocol.ts";
import { fileStore } from "../src/server/store.ts";

const root = process.env.FORGE_ROOT ?? resolve(import.meta.dirname, "..", "..");
// `pnpm helper:build` runs it from resources/app/, where Electron counts it as packaged
const dev = !app.isPackaged && process.env.FORGE_HELPER_PACKAGED !== "1";
const dataDir =
  process.env.FORGE_HELPER_DATA ?? (dev ? join(root, ".forge", "helper") : app.getPath("userData"));
const quitOnClose = process.env.FORGE_HELPER_QUIT_ON_CLOSE === "1";
const brand = (f: string) =>
  dev ? join(root, "assets", "brand", f) : join(import.meta.dirname, "brand", f);

app.setName("Forge Home");
// one place for Electron's own data, so safeStorage reads back what it wrote
if (dev) app.setPath("userData", join(dataDir, "electron"));
if (!app.requestSingleInstanceLock()) app.quit();

/** Runs PowerShell with Windows' elevation prompt; the user says yes or no there. */
const elevated = (command: string): Promise<void> =>
  new Promise((ok, fail) => {
    const p = spawn(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command','${command.replace(/'/g, "''")}'`,
      ],
      { windowsHide: true },
    );
    p.on("exit", (code) => (code === 0 ? ok() : fail(new Error("Windows didn't allow it."))));
    p.on("error", fail);
  });

const FIREWALL = [
  'netsh advfirewall firewall add rule name="Forge Home (handhelds)" dir=in action=allow protocol=TCP localport=47630 profile=private',
  'netsh advfirewall firewall add rule name="Forge Home (finding)" dir=in action=allow protocol=UDP localport=47631 profile=private',
].join("; ");

const runPs = (cmd: string): Promise<string> =>
  new Promise((ok) => {
    const p = spawn("powershell", ["-NoProfile", "-Command", cmd], { windowsHide: true });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("exit", () => ok(out.trim()));
    p.on("error", () => ok(""));
  });

async function main(): Promise<void> {
  await app.whenReady();
  mkdirSync(dataDir, { recursive: true });

  const crypto = safeStorage.isEncryptionAvailable()
    ? {
        protect: (s: string) => `ss:${safeStorage.encryptString(s).toString("base64")}`,
        unprotect: (s: string) =>
          s.startsWith("ss:") ? safeStorage.decryptString(Buffer.from(s.slice(3), "base64")) : s,
      }
    : undefined;
  const store = fileStore(join(dataDir, "helper.json"), crypto);

  let win: BrowserWindow | null = null;
  let blocker: number | null = null;
  const notify = () => win?.webContents.send("home:changed");

  const helper = createHelperApp({
    store,
    ...(process.env.FORGE_HELPER_PORT ? { port: Number(process.env.FORGE_HELPER_PORT) } : {}),
    ...(process.env.OLLAMA_MODELS ? { modelsFolder: process.env.OLLAMA_MODELS } : {}),
    onChange: notify,
    onBusy: (busy) => {
      if (busy && blocker === null) blocker = powerSaveBlocker.start("prevent-app-suspension");
      if (!busy && blocker !== null) {
        powerSaveBlocker.stop(blocker);
        blocker = null;
      }
    },
    allowFirewall: () => elevated(FIREWALL),
    installOllama: () =>
      installOllama({
        fetchBytes: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()),
        save: async (bytes) => {
          const dir = join(app.getPath("temp"), `forge-home-${process.pid}`);
          mkdirSync(dir, { recursive: true });
          const path = join(dir, "OllamaSetup.exe");
          writeFileSync(path, bytes);
          return path;
        },
        signature: async (path) => {
          const out = await runPs(
            `$s = Get-AuthenticodeSignature -LiteralPath '${path.replace(/'/g, "''")}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`,
          );
          const [status = "", signer = ""] = out.split("|");
          return { status, signer };
        },
        run: (path, args) =>
          new Promise((ok) => {
            const p = spawn(path, [...args], { windowsHide: true });
            p.on("exit", (c) => ok(c ?? 1));
            p.on("error", () => ok(1));
          }),
      }),
  });

  ipcMain.handle("home:ask", async (e, request: HelperRequest) => {
    if (!win || e.sender !== win.webContents) return { ok: false, message: "not allowed" };
    try {
      // the window never names paths: they come from the file chooser here or a real drop
      if (request?.type === "offer.add") return { ok: false, message: "not allowed" };
      if (request?.type === "offer.choose") {
        const picked = await dialog.showOpenDialog(win, {
          title: "Send to your handheld",
          properties: ["openFile", "multiSelections"],
        });
        return await helper.handle({ type: "offer.add", paths: picked.filePaths });
      }
      return await helper.handle(request);
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    }
  });
  ipcMain.handle("home:offer-dropped", async (e, paths: unknown) => {
    if (!win || e.sender !== win.webContents || !Array.isArray(paths))
      return { ok: false, message: "not allowed" };
    return helper.handle({
      type: "offer.add",
      paths: paths.filter((p): p is string => typeof p === "string").slice(0, 200),
    });
  });

  // --- the page: a dev server in development, built files when packaged ------------------------
  let pageUrl: string;
  let vite: { close(): Promise<void> } | null = null;
  if (dev) {
    const { createServer } = await import("vite");
    const server = await createServer({
      root,
      configFile: false,
      appType: "mpa",
      publicDir: false,
      logLevel: "warn",
      server: { port: 5190, strictPort: false, hmr: false },
    });
    await server.listen();
    vite = server;
    const address = server.httpServer?.address();
    pageUrl = `http://localhost:${typeof address === "object" && address ? address.port : 5190}/pc-helper/ui/index.html`;
  } else {
    pageUrl = pathToFileURL(join(import.meta.dirname, "ui", "index.html")).href;
  }

  const preload = join(dev ? join(root, "pc-helper", "dist") : import.meta.dirname, "preload.cjs");

  function openWindow() {
    if (win) {
      win.show();
      win.focus();
      return;
    }
    win = new BrowserWindow({
      width: 1280,
      height: 720,
      minWidth: 1100,
      minHeight: 640,
      useContentSize: true,
      title: "Forge Home",
      icon: brand("forge-mark-256.png"),
      backgroundColor: "#0e1220",
      autoHideMenuBar: true,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        preload,
      },
    });
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e, url) => url !== pageUrl && e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    void win.loadURL(pageUrl);
    win.on("close", (e) => {
      if (!quitOnClose && !quitting) {
        e.preventDefault();
        win?.hide();
      }
    });
    win.on("closed", () => (win = null));
  }

  let quitting = false;
  const tray = new Tray(nativeImage.createFromPath(brand("forge-mark-32.png")));
  tray.setToolTip("Forge Home");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Forge Home", click: openWindow },
      {
        label: "Pair a handheld",
        click: () => {
          openWindow();
          void helper.handle({ type: "pair.open" });
        },
      },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", openWindow);
  app.on("second-instance", openWindow);
  app.on("before-quit", (e) => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    void helper
      .stop()
      .catch(() => undefined)
      .finally(() => {
        void vite?.close();
        app.exit(0);
      });
  });
  app.on("window-all-closed", () => {
    if (quitOnClose) app.quit();
  });

  openWindow();
  await helper.start();
}

void main();
