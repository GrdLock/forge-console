/**
 * The AI service as a child process of the app (Electron's `utilityProcess`): the simulator and
 * the device app on a PC start this file. Shell main is the parent and is trusted to say the
 * mode and pass the keys with each call. In the OS image the service is a separate Linux user
 * behind a socket instead (device/helper/ai.ts).
 */
import { serveAi, trustedResolver } from "./server.ts";

interface ParentPort {
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
  postMessage(message: unknown): void;
}

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!port) {
  console.error("forge-ai: this file runs as a utility process of the Forge app");
  process.exit(1);
}

const server = serveAi(trustedResolver());
port.on("message", (event) => {
  const { id, message } = (event.data ?? {}) as { id?: unknown; message?: unknown };
  void server(message).then((response) => port.postMessage({ id, response }));
});
