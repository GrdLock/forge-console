/**
 * The sockets systemd made for this service and passed on when it started it (socket activation).
 * systemd creates each one with its owner and mode before any Forge code runs, so "who may
 * connect" is the operating system's decision, and a helper never has to make a socket, pick its
 * permissions or change its owner itself.
 *
 * The descriptors start at 3, `LISTEN_FDS` says how many there are, `LISTEN_FDNAMES` names them
 * (the `FileDescriptorName=` of each socket unit) and `LISTEN_PID` says who they are for.
 */
import { type Server, createServer } from "node:net";

const FIRST_FD = 3;
const MAX_FDS = 16;

/** Name -> descriptor. Empty when nothing was passed to this process; throws when it is unclear. */
export function listenFds(
  env: Readonly<Record<string, string | undefined>>,
  pid: number = process.pid,
): Map<string, number> {
  const fds = new Map<string, number>();
  if (env.LISTEN_FDS === undefined) return fds;
  // Meant for another process (the variables were inherited): not ours to use.
  if (env.LISTEN_PID !== String(pid)) return fds;
  const count = /^[0-9]{1,3}$/.test(env.LISTEN_FDS) ? Number(env.LISTEN_FDS) : NaN;
  if (!Number.isInteger(count) || count > MAX_FDS)
    throw new Error("the sockets passed to this service are not understood");
  const names = (env.LISTEN_FDNAMES ?? "").split(":");
  if (names.length !== count && count > 0)
    throw new Error("the sockets passed to this service are not all named");
  for (let i = 0; i < count; i++) {
    const name = names[i]!;
    // Two sockets with one name would make "which caller is this" a guess.
    if (!name || fds.has(name)) throw new Error("the sockets passed to this service are unclear");
    fds.set(name, FIRST_FD + i);
  }
  return fds;
}

/** The named sockets, all of them or an error: a helper with one missing must not half-run. */
export function requireFds<const N extends string>(
  fds: ReadonlyMap<string, number>,
  names: readonly N[],
): Record<N, number> {
  const out = {} as Record<N, number>;
  for (const name of names) {
    const fd = fds.get(name);
    if (fd === undefined) throw new Error(`no "${name}" socket was passed to this service`);
    out[name] = fd;
  }
  return out;
}

/** A server on a socket that is already bound and listening. */
export function serverOnFd(fd: number): Server {
  const server = createServer();
  server.listen({ fd });
  return server;
}
