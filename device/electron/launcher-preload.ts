/** Preload for the launcher: the host bridge, and nothing else. */
import { contextBridge, ipcRenderer } from "electron";
import type { DeviceInput, DeviceStatus, GameClosed, HostBridge } from "@forge/shell";

const bridge: HostBridge = {
  ipc: (request) => ipcRenderer.invoke("forge:shell", request),
  transcribe: (pcm) => ipcRenderer.invoke("forge:transcribe", pcm),
  status: () => ipcRenderer.invoke("forge:device-status") as Promise<DeviceStatus>,
  onStatus: (listener) => {
    ipcRenderer.on("forge:status", (_e, s: DeviceStatus) => listener(s));
  },
  onDeviceInput: (listener) => {
    ipcRenderer.on("forge:input", (_e, event: DeviceInput) => listener(event));
  },
  retro: {
    open: (playId) => ipcRenderer.invoke("forge:retro-open", playId) as Promise<boolean>,
  },
  game: {
    open: (playId) => ipcRenderer.invoke("forge:game-open", playId) as Promise<boolean>,
    close: () => ipcRenderer.invoke("forge:game-close") as Promise<void>,
    onClosed: (listener) => {
      ipcRenderer.on("forge:game-closed", (_e, c: GameClosed) => listener(c));
    },
  },
};
contextBridge.exposeInMainWorld("forge", bridge);
