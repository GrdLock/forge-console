/** Forge Home's preload: the one bridge to the main process, and nothing else. */
import { contextBridge, ipcRenderer } from "electron";
import type { HelperBridge } from "../src/protocol.ts";

const bridge: HelperBridge = {
  ask: (request) => ipcRenderer.invoke("home:ask", request),
  onChange: (listener) => {
    ipcRenderer.on("home:changed", () => listener());
  },
};
contextBridge.exposeInMainWorld("forgeHome", bridge);
