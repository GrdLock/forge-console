/**
 * Preload for the look check's hidden game window (session 14): the ordinary game API (a copy of
 * `game-preload.ts`: a sandboxed preload must be one self-contained file) plus where to take the
 * pictures and a call that says the pilot is in place. Shell main uses it only for a window it
 * opened itself for a made game's pictures; the window gets no input and is never shown.
 */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("forgeGame", {
  ready: () => ipcRenderer.send("forge-game:ready"),
  save: () => undefined, // pictures keep nothing
  exit: (reason: "quit" | "error", message?: string) =>
    ipcRenderer.send("forge-shots:exit", { reason, message: String(message ?? "").slice(0, 300) }),
  onDeviceInput: () => undefined,
});
contextBridge.exposeInMainWorld("forgeGameShots", {
  places: () => ipcRenderer.invoke("forge-shots:list"),
  capture: () => ipcRenderer.invoke("forge-shots:capture"),
});
