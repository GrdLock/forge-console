/** Preload for the recovery screen (session 22): one call to the helper, and nothing else. */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("forgeRecovery", {
  ask: (request: unknown) => ipcRenderer.invoke("forge-recovery:ask", request),
});
