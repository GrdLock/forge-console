import { describe, expect, it } from "vitest";
import { listenFds, requireFds } from "./listen-fds.ts";

const PID = 4242;
const env = (fds: string | undefined, names?: string, pid = String(PID)) => ({
  ...(fds === undefined ? {} : { LISTEN_FDS: fds }),
  ...(names === undefined ? {} : { LISTEN_FDNAMES: names }),
  LISTEN_PID: pid,
});

describe("sockets passed on by systemd", () => {
  it("names the descriptors from 3 up", () => {
    expect([...listenFds(env("3", "adult:kid:ai"), PID)]).toEqual([
      ["adult", 3],
      ["kid", 4],
      ["ai", 5],
    ]);
  });

  it("has none when nothing was passed, or it was passed to another process", () => {
    expect(listenFds({}, PID).size).toBe(0);
    expect(listenFds(env("0", ""), PID).size).toBe(0);
    expect(listenFds(env("2", "adult:kid", "1"), PID).size).toBe(0);
    expect(listenFds({ LISTEN_FDS: "2", LISTEN_FDNAMES: "adult:kid" }, PID).size).toBe(0);
  });

  it("refuses anything unclear instead of guessing who is who", () => {
    for (const [fds, names] of [
      ["2", "adult"], // one unnamed
      ["2", "adult:adult"], // the same name twice
      ["2", "adult:"], // an empty name
      ["2", undefined], // no names at all
      ["two", "adult:kid"],
      ["-1", ""],
      ["999", "a"],
      ["1.5", "a"],
    ] as const) {
      expect(() => listenFds(env(fds, names), PID), `${fds} ${names}`).toThrow();
    }
  });

  it("needs every socket a helper asks for", () => {
    const fds = listenFds(env("2", "adult:kid"), PID);
    expect(requireFds(fds, ["adult", "kid"])).toEqual({ adult: 3, kid: 4 });
    expect(() => requireFds(fds, ["adult", "kid", "ai"])).toThrow('"ai"');
  });
});
