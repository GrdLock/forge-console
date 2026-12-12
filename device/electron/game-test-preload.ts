/**
 * Preload for a game renderer under test: the ordinary game API (a copy of `game-preload.ts`:
 * a sandboxed preload must be one self-contained file, so it can't import it) plus a flag that
 * tells the game page the bot's test interface may be opened. Shell main picks this file only
 * when `testHookAllowed` (adult mode, unpackaged, non-release); a release build doesn't contain it.
 */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("forgeGame", {
  ready: () => ipcRenderer.send("forge-game:ready"),
  save: (data: unknown) => ipcRenderer.send("forge-game:save", data),
  exit: (reason: "quit" | "error", message?: string) =>
    ipcRenderer.send("forge-game:exit", { reason, message: String(message ?? "").slice(0, 300) }),
  onDeviceInput: (listener: (event: unknown) => void) => {
    ipcRenderer.on("forge:input", (_e, event) => listener(event));
  },
});
contextBridge.exposeInMainWorld("forgeGameTest", { enabled: true });
