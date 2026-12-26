/** Preload for the device frame page: on-screen buttons, fake hardware sliders and the screen's position. */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("forgeFrame", {
  screenRect: (rect: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.send("forge-frame:screen", rect),
  input: (event: unknown) => ipcRenderer.send("forge-frame:input", event),
  setBattery: (percent: number, charging: boolean) =>
    ipcRenderer.send("forge-frame:battery", { percent, charging }),
  setTemperature: (celsius: number) => ipcRenderer.send("forge-frame:temperature", celsius),
  setWifi: (connected: boolean) => ipcRenderer.send("forge-frame:wifi", connected),
  setCard: (inserted: boolean) => ipcRenderer.send("forge-frame:card", inserted),
  status: () => ipcRenderer.invoke("forge:device-status"),
  onStatus: (listener: (status: unknown) => void) => {
    ipcRenderer.on("forge:status", (_e, s) => listener(s));
  },
});
