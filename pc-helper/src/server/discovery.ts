/**
 * Answers a handheld's broadcast with where the helper is (session 19). The reply goes back to
 * the port the query came from; it says only the helper's id, name and TCP port, all of which
 * the handheld checks again when it connects.
 */
import { createSocket, type Socket } from "node:dgram";
import { HELPER_UDP_PORT, parseQuery } from "@forge/home-link";

export interface Responder {
  readonly socket: Socket;
  close(): void;
}

export async function startResponder(o: {
  readonly id: () => string;
  readonly name: () => string;
  readonly tcpPort: () => number;
  readonly port?: number;
  readonly host?: string;
}): Promise<Responder> {
  const socket = createSocket({ type: "udp4", reuseAddr: true });
  socket.on("message", (msg, rinfo) => {
    const q = parseQuery(msg);
    if (!q) return;
    const reply = Buffer.from(
      JSON.stringify({
        forge: "home",
        v: 1,
        nonce: q.nonce,
        id: o.id(),
        name: o.name(),
        port: o.tcpPort(),
      }),
    );
    socket.send(reply, rinfo.port, rinfo.address);
  });
  socket.on("error", () => {});
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(o.port ?? HELPER_UDP_PORT, o.host ?? "0.0.0.0", () => resolve());
  });
  return { socket, close: () => socket.close() };
}
