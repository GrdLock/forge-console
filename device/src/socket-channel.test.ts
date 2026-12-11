import { mkdtempSync, rmSync } from "node:fs";
import { type Server, type Socket, connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type ChannelHandler, connectChannel, serveChannel } from "./socket-channel.ts";

const servers: Server[] = [];
const dirs: string[] = [];
let n = 0;
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A socket path: a Unix socket in a temp folder, or a named pipe on Windows. */
function socketPath(): string {
  if (process.platform === "win32") return `\\\\.\\pipe\\forge-test-${process.pid}-${n++}`;
  const dir = mkdtempSync(join(tmpdir(), "forge-sock-"));
  dirs.push(dir);
  return join(dir, "s");
}

async function listen(
  handler: ChannelHandler,
  limits?: Parameters<typeof serveChannel>[2],
): Promise<string> {
  const path = socketPath();
  const server = createServer();
  servers.push(server);
  serveChannel(server, handler, limits);
  await new Promise<void>((done) => server.listen(path, done));
  // Connections are ended with the test, so closing the server doesn't wait on them.
  const open = new Set<Socket>();
  server.on("connection", (s) => {
    open.add(s);
    s.on("close", () => open.delete(s));
  });
  const close = server.close.bind(server);
  server.close = (cb) => {
    for (const s of open) s.destroy();
    return close(cb);
  };
  return path;
}

/** Writes raw bytes and resolves with what came back once the server ends the connection. */
function raw(
  path: string,
  bytes: string | Buffer,
  waitMs = 300,
): Promise<{ closed: boolean; got: string }> {
  return new Promise((resolve) => {
    const s = connect(path);
    let got = "";
    let closed = false;
    s.on("data", (d: Buffer) => (got += d.toString("utf8")));
    s.on("error", () => undefined);
    s.on("close", () => {
      closed = true;
      resolve({ closed, got });
    });
    s.on("connect", () => s.write(bytes));
    setTimeout(() => {
      if (!closed) {
        s.destroy();
        resolve({ closed: false, got });
      }
    }, waitMs);
  });
}

describe("the socket channel", () => {
  it("carries a request and its answer as JSON", async () => {
    const path = await listen(async (m) => ({ echo: m }));
    const channel = connectChannel(path);
    expect(await channel.send({ type: "hello", n: 1 })).toEqual({ echo: { type: "hello", n: 1 } });
    expect(await channel.send("ünïcode\nwith a newline")).toEqual({
      echo: "ünïcode\nwith a newline",
    });
    channel.close();
  });

  it("matches answers to requests even when they come back out of order", async () => {
    const path = await listen(
      (m) => new Promise((done) => setTimeout(() => done(m), (m as { wait: number }).wait)),
    );
    const channel = connectChannel(path);
    const [slow, fast] = await Promise.all([
      channel.send({ wait: 60, name: "slow" }),
      channel.send({ wait: 1, name: "fast" }),
    ]);
    expect(slow).toMatchObject({ name: "slow" });
    expect(fast).toMatchObject({ name: "fast" });
    channel.close();
  });

  it("carries a large message in pieces", async () => {
    const path = await listen(async (m) => (m as string).length);
    const channel = connectChannel(path);
    expect(await channel.send("x".repeat(600_000))).toBe(600_000);
    channel.close();
  });

  it("a handler that throws answers nothing, and the connection goes on", async () => {
    const path = await listen(async (m) => {
      if (m === "bad") throw new Error("secret detail");
      return "fine";
    });
    const channel = connectChannel(path);
    expect(await channel.send("bad")).toBeUndefined();
    expect(await channel.send("good")).toBe("fine");
    channel.close();
  });

  it("fails a request when nobody is listening, and when the other end goes away", async () => {
    const nobody = connectChannel(socketPath());
    await expect(nobody.send({})).rejects.toThrow();

    const path = await listen(() => new Promise(() => undefined));
    const channel = connectChannel(path);
    const waiting = channel.send("never answered");
    await new Promise((r) => setTimeout(r, 50));
    await new Promise((done) => servers.pop()!.close(done));
    await expect(waiting).rejects.toThrow("lost");
  });

  it("connects again after the connection was lost", async () => {
    const path = await listen(async (m) => m);
    const channel = connectChannel(path);
    expect(await channel.send(1)).toBe(1);
    channel.close();
    expect(await channel.send(2)).toBe(2);
    channel.close();
  });
});

describe("a server that distrusts its callers", () => {
  it("ends the connection on anything that is not a JSON request line", async () => {
    let calls = 0;
    const path = await listen(async () => ++calls);
    for (const bytes of [
      "not json\n",
      "[1,2,3]\n",
      '"text"\n',
      '{"message":"no id"}\n',
      '{"id":"7","message":1}\n',
      "null\n",
    ]) {
      const out = await raw(path, bytes);
      expect(out, bytes).toEqual({ closed: true, got: "" });
    }
    expect(calls).toBe(0);
  });

  it("ends the connection when a line is too long, without waiting for its end", async () => {
    let calls = 0;
    const path = await listen(async () => ++calls, { maxLineBytes: 1000 });
    expect(await raw(path, "x".repeat(5000))).toEqual({ closed: true, got: "" });
    expect(await raw(path, `{"id":1,"message":"${"x".repeat(5000)}"}\n`)).toEqual({
      closed: true,
      got: "",
    });
    expect(calls).toBe(0);
  });

  it("ends the connection when too many requests are open at once", async () => {
    const path = await listen(() => new Promise(() => undefined), { maxPending: 3 });
    const three = '{"id":1}\n{"id":2}\n{"id":3}\n';
    expect((await raw(path, three)).closed).toBe(false);
    expect((await raw(path, `${three}{"id":4}\n`)).closed).toBe(true);
  });
});

describe("a client that distrusts its server", () => {
  it("drops the connection and fails the request on a reply that is not a reply", async () => {
    const path = socketPath();
    const server = createServer((s) => {
      s.on("error", () => undefined);
      s.on("data", () => s.write("garbage\n"));
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(path, done));
    const channel = connectChannel(path);
    await expect(channel.send({})).rejects.toThrow("lost");
    channel.close();
  });
});
