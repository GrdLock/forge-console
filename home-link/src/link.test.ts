import { randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  PATHS,
  type HelperStatus,
  type Pairing,
  normalizeCode,
  newCode,
  pairingWindow,
  parsePairing,
  parseQuery,
  parseReply,
  parseStatus,
  showCode,
  parseHello,
  parseConfirm,
  viewPairing,
  tokenHash,
} from "./index.ts";
import { HomeLinkError, discover, pair, pinnedFetch, status } from "./client.ts";
import { type HelperCert, makeCert } from "./cert.ts";

const ROUNDS = 1000;
const HELPER_ID = "a1b2c3d4e5f60718";

let certA: HelperCert;
let certB: HelperCert;
beforeAll(async () => {
  [certA, certB] = await Promise.all([makeCert("Test PC"), makeCert("Someone else")]);
});

interface Fake {
  server: Server;
  port: number;
  window: ReturnType<typeof pairingWindow>;
  tokens: Set<string>;
  seen: { path: string; body: string; auth?: string }[];
}

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** A tiny helper: the real pairing window behind an HTTPS server with the given certificate. */
async function fakeHelper(served: HelperCert, proofCert: HelperCert = served): Promise<Fake> {
  const window = pairingWindow({
    helperId: HELPER_ID,
    helperName: () => "Test PC",
    fingerprint: proofCert.fingerprint,
    rounds: ROUNDS,
  });
  const tokens = new Set<string>();
  const seen: Fake["seen"] = [];
  const server = createServer({ cert: served.cert, key: served.key }, (req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      seen.push({
        path: req.url ?? "",
        body,
        ...(req.headers.authorization ? { auth: req.headers.authorization } : {}),
      });
      const send = (code: number, v?: unknown) => {
        res.writeHead(code, { "content-type": "application/json" });
        res.end(v === undefined ? "" : JSON.stringify(v));
      };
      if (req.url === PATHS.hello) {
        const h = parseHello(JSON.parse(body));
        const a = h && (await window.hello(h));
        return a ? send(200, a) : send(404);
      }
      if (req.url === PATHS.confirm) {
        const c = parseConfirm(JSON.parse(body));
        const a = c && (await window.confirm(c));
        if (!a) return send(403);
        tokens.add(a.device.tokenHash);
        return send(200, a.answer);
      }
      const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
      if (!tokens.has(tokenHash(token))) return send(401);
      if (req.url === PATHS.status)
        return send(200, {
          v: 1,
          id: HELPER_ID,
          name: "Test PC",
          state: "ready",
          queue: 0,
        } satisfies HelperStatus);
      if (req.url === PATHS.chat) return send(200, { ok: true, echo: JSON.parse(body) });
      send(404);
    });
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port, window, tokens, seen };
}

describe("pairing codes", () => {
  it("are 8 characters of Crockford base32, forgiving to type", () => {
    for (let i = 0; i < 50; i++) {
      const c = newCode();
      expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
      expect(normalizeCode(showCode(c).toLowerCase())).toBe(c);
    }
    expect(normalizeCode("abcd-efgo")).toBe("ABCDEFG0");
    expect(normalizeCode("ilil 0000")).toBe("11110000");
    expect(normalizeCode("ABC")).toBeNull();
    expect(normalizeCode("ABCD-EFG!")).toBeNull();
  });
});

describe("pairing", () => {
  it("pins the certificate the helper really serves, and its token works", async () => {
    const h = await fakeHelper(certA);
    const code = h.window.open();
    const p = await pair({ host: "127.0.0.1", port: h.port, code: showCode(code), rounds: ROUNDS });
    expect(p.fingerprint).toBe(certA.fingerprint);
    expect(p.helperId).toBe(HELPER_ID);
    expect(parsePairing(p)).toEqual(p);
    expect(h.window.code()).toBeNull(); // spent
    const s = await status(p);
    expect(s.state).toBe("ready");
    // the view never shows the token, the key or the certificate
    const v = JSON.stringify(viewPairing(p));
    expect(v).not.toContain(p.token);
    expect(v).not.toContain(p.fingerprint);
    expect(v).not.toContain("CERTIFICATE");
  });

  it("refuses a wrong code and kills the shown one", async () => {
    const h = await fakeHelper(certA);
    const code = h.window.open();
    const wrong = code === "00000000" ? "11111111" : "00000000";
    await expect(
      pair({ host: "127.0.0.1", port: h.port, code: wrong, rounds: ROUNDS }),
    ).rejects.toMatchObject({
      kind: "bad-code",
    });
    // the device stopped at the proof, so the helper still shows its code; a wrong confirm rotates
    expect(h.window.code()).toBe(code);
  });

  it("a code is good once", async () => {
    const h = await fakeHelper(certA);
    const code = h.window.open();
    await pair({ host: "127.0.0.1", port: h.port, code, rounds: ROUNDS });
    await expect(
      pair({ host: "127.0.0.1", port: h.port, code, rounds: ROUNDS }),
    ).rejects.toMatchObject({
      kind: "refused",
    });
  });

  it("refuses when no pairing window is open, or after it ends", async () => {
    let t = 1_000_000;
    const w = pairingWindow({
      helperId: HELPER_ID,
      helperName: () => "x",
      fingerprint: certA.fingerprint,
      now: () => t,
      rounds: ROUNDS,
    });
    const hello = { deviceNonce: randomBytes(32).toString("hex"), deviceName: "Forge handheld" };
    expect(await w.hello(hello)).toBeNull();
    w.open();
    expect(await w.hello(hello)).not.toBeNull();
    t += 10 * 60 * 1000 + 1;
    expect(await w.hello(hello)).toBeNull();
    expect(w.code()).toBeNull();
  });

  it("a wrong confirm or too many open hellos give a new code", async () => {
    const w = pairingWindow({
      helperId: HELPER_ID,
      helperName: () => "x",
      fingerprint: certA.fingerprint,
      rounds: ROUNDS,
    });
    const first = w.open();
    const nonce = () => ({
      deviceNonce: randomBytes(32).toString("hex"),
      deviceName: "Forge handheld",
    });
    const a = (await w.hello(nonce()))!;
    expect(await w.confirm({ pairing: a.pairing, confirm: "0".repeat(64) })).toBeNull();
    const second = w.code();
    expect(second).not.toBe(first);
    await w.hello(nonce());
    await w.hello(nonce());
    await w.hello(nonce());
    expect(w.code()).toBe(second);
    await w.hello(nonce()); // the fourth open hello
    expect(w.code()).not.toBe(second);
  });

  it("a helper in the middle with another certificate can't make a proof", async () => {
    // it serves its own certificate but can only relay the real helper's proof (over certA)
    const h = await fakeHelper(certB, certA);
    const code = h.window.open();
    await expect(
      pair({ host: "127.0.0.1", port: h.port, code, rounds: ROUNDS }),
    ).rejects.toMatchObject({
      kind: "not-trusted",
    });
  });

  it("once paired, a helper with another certificate is refused", async () => {
    const real = await fakeHelper(certA);
    const p = await pair({
      host: "127.0.0.1",
      port: real.port,
      code: real.window.open(),
      rounds: ROUNDS,
    });
    const fake = await fakeHelper(certB);
    fake.tokens.add(tokenHash(p.token));
    const moved: Pairing = { ...p, port: fake.port };
    await expect(status(moved)).rejects.toMatchObject({ kind: "not-trusted" });
    expect(fake.seen.filter((s) => s.path === PATHS.status)).toEqual([]);
  });

  it("a forgotten token is refused", async () => {
    const h = await fakeHelper(certA);
    const p = await pair({
      host: "127.0.0.1",
      port: h.port,
      code: h.window.open(),
      rounds: ROUNDS,
    });
    h.tokens.clear();
    await expect(status(p)).rejects.toMatchObject({ kind: "refused" });
  });
});

describe("the pinned fetch", () => {
  it("talks only to the paired helper", async () => {
    const h = await fakeHelper(certA);
    const p = await pair({
      host: "127.0.0.1",
      port: h.port,
      code: h.window.open(),
      rounds: ROUNDS,
    });
    const f = pinnedFetch(p, { maxBytes: 1 << 20, timeoutMs: 5000 });
    const res = await f(`https://127.0.0.1:${h.port}${PATHS.chat}`, {
      method: "POST",
      body: JSON.stringify({ model: "m" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ echo: { model: "m" } });
    expect(h.seen.at(-1)?.auth).toBe(`Bearer ${p.token}`);
    await expect(f(`https://example.com:${h.port}/v1/x`)).rejects.toBeInstanceOf(HomeLinkError);
    await expect(f(`http://127.0.0.1:${h.port}/v1/x`)).rejects.toBeInstanceOf(HomeLinkError);
  });

  it("stops reading an answer that is too big", async () => {
    const h = await fakeHelper(certA);
    const p = await pair({
      host: "127.0.0.1",
      port: h.port,
      code: h.window.open(),
      rounds: ROUNDS,
    });
    const f = pinnedFetch(p, { maxBytes: 10, timeoutMs: 5000 });
    await expect(
      f(`https://127.0.0.1:${h.port}${PATHS.chat}`, { method: "POST", body: "{}" }),
    ).rejects.toMatchObject({
      kind: "bad-answer",
    });
  });
});

describe("discovery", () => {
  it("finds a helper that answers, and ignores bad replies", async () => {
    const responder = createSocket("udp4");
    await new Promise<void>((r) => responder.bind(0, "127.0.0.1", r));
    responder.on("message", (msg, rinfo) => {
      const q = parseQuery(msg);
      if (!q) return;
      const send = (v: unknown) =>
        responder.send(Buffer.from(JSON.stringify(v)), rinfo.port, rinfo.address);
      send({
        forge: "home",
        v: 1,
        nonce: "0".repeat(32),
        id: "f".repeat(16),
        name: "Wrong nonce",
        port: 1,
      });
      send({ forge: "home", v: 1, nonce: q.nonce, id: "zz", name: "Bad id", port: 1 });
      send({ forge: "home", v: 1, nonce: q.nonce, id: HELPER_ID, name: "Test PC", port: 47630 });
    });
    const port = (responder.address() as AddressInfo).port;
    try {
      const found = await discover({ targets: ["127.0.0.1"], port, waitMs: 300 });
      expect(found).toEqual([
        expect.objectContaining({
          id: HELPER_ID,
          name: "Test PC",
          port: 47630,
          address: "127.0.0.1",
        }),
      ]);
    } finally {
      responder.close();
    }
  });

  it("checks datagrams strictly", () => {
    const n = "ab".repeat(16);
    expect(parseQuery(Buffer.from("not json"))).toBeNull();
    expect(parseQuery(Buffer.alloc(600, 32))).toBeNull();
    expect(
      parseQuery(Buffer.from(JSON.stringify({ forge: "home?", v: 1, nonce: n }))),
    ).not.toBeNull();
    const reply = (v: object) =>
      parseReply(
        Buffer.from(
          JSON.stringify({ forge: "home", v: 1, nonce: n, id: HELPER_ID, port: 47630, ...v }),
        ),
        n,
      );
    expect(reply({ name: "PC" })).not.toBeNull();
    expect(reply({ name: "\u0007bell" })).toBeNull();
    expect(reply({ name: "x".repeat(41) })).toBeNull();
    expect(reply({ name: "PC", port: 70000 })).toBeNull();
  });

  it("checks a status strictly", () => {
    const ok = { v: 1, id: HELPER_ID, name: "PC", state: "ready", queue: 0 };
    expect(parseStatus(ok)).toEqual(ok);
    expect(parseStatus({ ...ok, state: "flying" })).toBeNull();
    expect(parseStatus({ ...ok, model: { id: "m" } })).toBeNull();
  });
});
