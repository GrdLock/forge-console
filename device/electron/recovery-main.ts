/**
 * The recovery screen's main process (session 22): one full-screen window on
 * forge-app://recovery/, and its requests passed to the recovery helper over the one socket this
 * user can open (`FORGE_RECOVERY_SOCKET`, /run/forge-recovery/ui.sock). It runs as the
 * `forge-recovery` user with no network and no view of /data: it shows and asks, and every
 * decision (the PIN, the code, what is installed, what is erased) is the root helper's.
 *
 * It keeps nothing: no PIN or code is stored, logged or sent anywhere but the helper.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BrowserWindow, Menu, app, ipcMain, protocol, session } from "electron";
import { contentType, insideDir } from "../src/paths.ts";
import { connectChannel } from "../src/socket-channel.ts";
import { DEVICE_SCALE_FACTOR, deviceWindowOptions, isWindowed } from "../src/window.ts";

const SCHEME = "forge-app";
const URL_ = `${SCHEME}://recovery/`;
/** The requests the page may make; the helper checks again, and checks what each needs. */
const ALLOWED = new Set([
  "state",
  "try-again",
  "restart",
  "bundles",
  "reinstall",
  "reset",
  "pin.new",
  "log",
]);

const appDir = import.meta.dirname;
const pageDir = join(appDir, "recovery");
const socket = process.env.FORGE_RECOVERY_SOCKET ?? "/run/forge-recovery/ui.sock";

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
if (!isWindowed(process.env))
  app.commandLine.appendSwitch("force-device-scale-factor", DEVICE_SCALE_FACTOR);
Menu.setApplicationMenu(null);

// Not awaited at the top: Electron fires "ready" only once main.mjs has finished loading, and
// main.mjs is waiting on this file, so a top-level await here would never return.
async function main(): Promise<void> {
  await app.whenReady();
  const helper = connectChannel(socket);

  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url);
    if (url.host !== "recovery") return new Response("Forbidden", { status: 403 });
    let path: string;
    try {
      path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      return new Response("Forbidden", { status: 403 });
    }
    const file = insideDir(pageDir, path || "index.html");
    if (!file) return new Response("Forbidden", { status: 403 });
    try {
      return new Response(await readFile(file), { headers: { "content-type": contentType(file) } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const win = new BrowserWindow({
    ...deviceWindowOptions(isWindowed(process.env)),
    title: "Forge recovery",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      preload: join(appDir, "recovery-preload.cjs"),
    },
  });
  const page = win.webContents;
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("will-navigate", (e, url) => url.startsWith(URL_) || e.preventDefault());
  page.on("render-process-gone", () => void win.loadURL(URL_));
  win.on("closed", () => app.quit());

  ipcMain.handle("forge-recovery:ask", async (e, request: unknown) => {
    if (e.sender !== page) return { ok: false, code: "forbidden", message: "Not allowed." };
    const type =
      typeof request === "object" && request !== null && !Array.isArray(request)
        ? (request as { type?: unknown }).type
        : undefined;
    if (typeof type !== "string" || !ALLOWED.has(type))
      return { ok: false, code: "forbidden", message: "Not allowed." };
    try {
      return await helper.send(request);
    } catch {
      // the helper restarts on its own; the page asks again
      return { ok: false, code: "unavailable", message: "Recovery is starting. Try again." };
    }
  });

  void win.loadURL(URL_);
}

void main().catch((error: unknown) => {
  console.error("forge-recovery-screen:", error instanceof Error ? error.message : error);
  app.exit(1);
});
