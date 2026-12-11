/**
 * The AI service as a child process of the app (Electron's `utilityProcess`): the simulator
 * starts this file. In the OS image the service is a separate Linux user behind a socket instead
 * (device/helper/ai.ts, which also serves a parent when the packaged app runs on a PC).
 */
import { serveParent } from "./server.ts";

if (!serveParent()) {
  console.error("forge-ai: this file runs as a utility process of the Forge app");
  process.exit(1);
}
