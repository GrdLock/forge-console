/**
 * The look check's hidden picture window in shell main (session 14), for the simulator and the
 * device: a made game in an off-screen game window with the shots preload, sandboxed exactly like
 * a play (the same session, protocol, CSP and blocked URLs, from the host's `gameSession`). Its
 * page drives the game's own pilot; this captures. The bookkeeping is `@forge/shell/host`'s.
 */
import { BrowserWindow, type Session, ipcMain } from "electron";
import {
  GAME_WEB_PREFERENCES,
  type PlayRegistry,
  createWindowSnapshotter,
} from "@forge/shell/host";
import type { Bundle } from "@forge/game-lib";

export function shotsWindowSnapshotter(opts: {
  plays: PlayRegistry;
  /** The game session for a play: its protocol handler, permissions and blocked URLs. */
  gameSession: (playId: string) => Session;
  /** The URL the game page loads from. */
  pageUrl: string;
  preload: string;
}): (bundle: Bundle, shots: readonly unknown[], gentle: boolean) => Promise<string[] | null> {
  const windows = new Map<number, string>();
  const snapper = createWindowSnapshotter({
    addPlay: (bundle, gentle) => opts.plays.addSnapshot(bundle, gentle),
    forget: (playId) => opts.plays.forget(playId),
    open(playId) {
      const win = new BrowserWindow({
        show: false,
        width: 1280,
        height: 720,
        useContentSize: true,
        webPreferences: {
          ...GAME_WEB_PREFERENCES,
          session: opts.gameSession(playId),
          preload: opts.preload,
          // drawn off screen, so it can be captured while never shown
          offscreen: true,
          backgroundThrottling: false,
        },
      });
      const wc = win.webContents;
      const id = wc.id;
      windows.set(id, playId);
      wc.setFrameRate(30);
      wc.setWindowOpenHandler(() => ({ action: "deny" }));
      wc.on("will-navigate", (e) => e.preventDefault());
      wc.on("render-process-gone", () => snapper.end(playId));
      void wc.loadURL(opts.pageUrl);
      return {
        async capture() {
          const image = await wc.capturePage();
          return image
            .resize({ width: 640, height: 360, quality: "best" })
            .toPNG()
            .toString("base64");
        },
        close() {
          windows.delete(id);
          if (!win.isDestroyed()) win.destroy();
        },
      };
    },
  });
  const playOf = (sender: { id: number }) => windows.get(sender.id);
  ipcMain.handle("forge-shots:list", (e) => {
    const playId = playOf(e.sender);
    return playId ? snapper.placesFor(playId) : undefined;
  });
  ipcMain.handle("forge-shots:capture", (e) => {
    const playId = playOf(e.sender);
    return playId ? snapper.capture(playId) : false;
  });
  ipcMain.on("forge-shots:exit", (e) => {
    const playId = playOf(e.sender);
    if (playId) snapper.end(playId);
  });
  return (bundle, shots, gentle) => snapper.snapshot(bundle, shots, gentle);
}
