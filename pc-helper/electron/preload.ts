/** Forge Home's preload: the one bridge to the main process, and nothing else. */
import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { HelperBridge } from "../src/protocol.ts";

const bridge: HelperBridge = {
  ask: (request) => ipcRenderer.invoke("home:ask", request),
  // a File the page made itself has no path, so only really dropped files are offered
  addDropped: (files) =>
    ipcRenderer.invoke(
      "home:offer-dropped",
      files.map((f) => webUtils.getPathForFile(f)).filter((p) => p !== ""),
    ),
  onChange: (listener) => {
    ipcRenderer.on("home:changed", () => listener());
  },
};
contextBridge.exposeInMainWorld("forgeHome", bridge);
