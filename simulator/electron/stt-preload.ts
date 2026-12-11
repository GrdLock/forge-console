/** Preload for the hidden speech-to-text page. It can only receive audio and send back text. */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("forgeStt", {
  onAudio: (listener: (job: { id: number; pcm: Float32Array }) => void) => {
    ipcRenderer.on("forge-stt:audio", (_e, job) => listener(job));
  },
  result: (id: number, text: string, error?: string) =>
    ipcRenderer.send("forge-stt:result", { id, text, error }),
  progress: (message: string) => ipcRenderer.send("forge-stt:progress", message),
});
