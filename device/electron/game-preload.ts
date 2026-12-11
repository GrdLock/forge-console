/** Preload for a game renderer: the narrow game API (docs/architecture.md). */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("forgeGame", {
  ready: () => ipcRenderer.send("forge-game:ready"),
  // Main checks the data and passes it to the shell, which keeps it for the active play only.
  save: (data: unknown) => ipcRenderer.send("forge-game:save", data),
  exit: (reason: "quit" | "error", message?: string) =>
    ipcRenderer.send("forge-game:exit", { reason, message: String(message ?? "").slice(0, 300) }),
  onDeviceInput: (listener: (event: unknown) => void) => {
    ipcRenderer.on("forge:input", (_e, event) => listener(event));
  },
});
