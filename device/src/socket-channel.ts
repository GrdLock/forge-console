/**
 * How the Forge processes in the OS image talk: one JSON message per line over a Unix socket,
 * a request with a number and the answer with the same number. Who is on the other end is not
 * in any message. It is which socket the connection came in on, and the operating system decides
 * who can open that (os/, docs/os-image.md).
 *
 * Both ends distrust the other: a line that is too long, isn't JSON or has the wrong shape ends
 * the connection, and so does asking for too much at once.
 */
import { type Server, type Socket, connect } from "node:net";

/** The longest line either end accepts. A recipe is well under a megabyte. */
export const MAX_LINE_BYTES = 8 * 1024 * 1024;
/** Requests one connection may have open at a time. */
export const MAX_PENDING = 16;

const NEWLINE = 0x0a;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Calls `onLine` for each complete line; ends the connection when a line grows past `max`. */
function readLines(socket: Socket, max: number, onLine: (line: string) => void): void {
  let parts: Buffer[] = [];
  let size = 0;
  socket.on("data", (chunk: Buffer) => {
    let rest = chunk;
    for (;;) {
      const end = rest.indexOf(NEWLINE);
      if (end < 0) break;
      const line = Buffer.concat([...parts, rest.subarray(0, end)]);
      parts = [];
      size = 0;
      rest = rest.subarray(end + 1);
      if (line.length > max) return void socket.destroy();
      onLine(line.toString("utf8"));
      if (socket.destroyed) return;
    }
    if (rest.length > 0) {
      parts.push(rest);
      size += rest.length;
      if (size > max) socket.destroy();
    }
  });
}

export type ChannelHandler = (message: unknown) => Promise<unknown>;

export interface ChannelLimits {
  readonly maxLineBytes?: number;
  readonly maxPending?: number;
}

/** Answers every request that arrives on the server's connections with `handler`. */
export function serveChannel(
  server: Server,
  handler: ChannelHandler,
  limits: ChannelLimits = {},
): void {
  const maxPending = limits.maxPending ?? MAX_PENDING;
  server.on("connection", (socket) => {
    let pending = 0;
    socket.on("error", () => socket.destroy());
    readLines(socket, limits.maxLineBytes ?? MAX_LINE_BYTES, (line) => {
      let frame: unknown;
      try {
        frame = JSON.parse(line);
      } catch {
        return void socket.destroy();
      }
      if (!isRecord(frame) || typeof frame.id !== "number" || pending >= maxPending)
        return void socket.destroy();
      const id = frame.id;
      pending++;
      void handler(frame.message)
        // A handler answers failures itself; one that throws gets no words put in its mouth.
        .catch(() => undefined)
        .then((response) => {
          pending--;
          if (!socket.destroyed) socket.write(`${JSON.stringify({ id, response })}\n`);
        });
    });
  });
}

export interface Channel {
  /** One request and its answer. Rejects when the other end is not there or goes away. */
  send(message: unknown): Promise<unknown>;
  close(): void;
}

/** A client that connects on first use and again after the connection was lost. */
export function connectChannel(path: string, limits: ChannelLimits = {}): Channel {
  let socket: Socket | undefined;
  let nextId = 1;
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();

  const drop = (from: Socket) => {
    if (socket !== from) return;
    socket = undefined;
    for (const w of waiting.values()) w.reject(new Error("The connection was lost."));
    waiting.clear();
  };

  function open(): Socket {
    if (socket) return socket;
    const s = connect(path);
    socket = s;
    s.on("error", () => s.destroy());
    s.on("close", () => drop(s));
    readLines(s, limits.maxLineBytes ?? MAX_LINE_BYTES, (line) => {
      let frame: unknown;
      try {
        frame = JSON.parse(line);
      } catch {
        return void s.destroy();
      }
      if (!isRecord(frame) || typeof frame.id !== "number") return void s.destroy();
      const w = waiting.get(frame.id);
      waiting.delete(frame.id);
      w?.resolve(frame.response);
    });
    return s;
  }

  return {
    send: (message) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        const s = open();
        waiting.set(id, { resolve, reject });
        s.write(`${JSON.stringify({ id, message })}\n`);
      }),
    close() {
      const s = socket;
      if (s) {
        drop(s);
        s.destroy();
      }
    },
  };
}
