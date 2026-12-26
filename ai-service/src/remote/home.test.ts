/**
 * The home PC on the AI service's side (session 19): only an adult pairs, and making games there is
 * experimental: an adult's alone, off until the adult turns it on. A kid's app learns nothing about
 * the PC and a kid's request never reaches it, whatever the route says (rule 3). The helper here is
 * a stand-in that speaks the real pairing and keeps every request body it is sent.
 */
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PATHS,
  type Pairing,
  parseConfirm,
  parseHello,
  parsePairing,
  pairingWindow,
  tokenHash,
} from "@forge/home-link";
import { makeCertSync } from "@forge/home-link/cert";
import { STRICT } from "@forge/game-lib/content";
import { createRunner } from "../providers/index.ts";
import { ProviderDownError } from "../providers/types.ts";
import type { AiService } from "../service.ts";
import { type AiServer, serveAi, sessionFor, trustedResolver } from "./server.ts";

const HELPER_ID = "a1".repeat(16);
const OFFER = "b".repeat(32);
const cert = makeCertSync("Test PC");

interface FakeHelper {
  readonly port: number;
  readonly bodies: string[];
  readonly auth: string[];
  code(): string;
  close(): Promise<void>;
}

async function fakeHelper(): Promise<FakeHelper> {
  const window = pairingWindow({
    helperId: HELPER_ID,
    helperName: () => "Test PC",
    fingerprint: cert.fingerprint,
  });
  const tokens = new Set<string>();
  const bodies: string[] = [];
  const auth: string[] = [];
  const server: Server = createServer(
    { cert: cert.cert, key: cert.key, minVersion: "TLSv1.3" },
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        void (async () => {
          const body = Buffer.concat(chunks).toString("utf8");
          const send = (code: number, v: unknown) => {
            res.writeHead(code, { "content-type": "application/json" });
            res.end(JSON.stringify(v));
          };
          const path = (req.url ?? "").split("?")[0];
          if (path === PATHS.hello) {
            const h = parseHello(JSON.parse(body));
            const a = h && (await window.hello(h));
            return a ? send(200, a) : send(400, {});
          }
          if (path === PATHS.confirm) {
            const c = parseConfirm(JSON.parse(body));
            const done = c && (await window.confirm(c));
            if (!done) return send(400, {});
            tokens.add(done.device.tokenHash);
            return send(200, done.answer);
          }
          const bearer = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? "")?.[1];
          if (!bearer || !tokens.has(tokenHash(bearer))) return send(401, {});
          if (path === PATHS.status)
            return send(200, {
              v: 1,
              id: HELPER_ID,
              name: "Test PC",
              state: "ready",
              queue: 0,
              model: {
                id: "forge/qwen3.5-9b",
                base: "qwen3.5:9b",
                vision: true,
                tools: true,
                thinking: true,
                context: 32768,
              },
            });
          if (path === PATHS.chat) {
            bodies.push(body);
            auth.push(req.headers.authorization ?? "");
            return send(200, {
              id: "c1",
              object: "chat.completion",
              created: 0,
              model: "forge/qwen3.5-9b",
              choices: [
                {
                  index: 0,
                  finish_reason: "stop",
                  message: { role: "assistant", content: "Done." },
                },
              ],
              usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
            });
          }
          if (path === PATHS.files)
            return send(200, {
              v: 1,
              files: [{ id: OFFER, name: "Far.nes", size: 4, sha256: "c".repeat(64) }],
            });
          if (path === `${PATHS.files}/${OFFER}`) {
            res.writeHead(200, { "content-type": "application/octet-stream" });
            return res.end("NES!");
          }
          if (path === `${PATHS.files}/${OFFER}/done`) {
            bodies.push(body);
            return send(200, {});
          }
          send(404, {});
        })();
      });
    },
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    bodies,
    auth,
    code: () => window.code() ?? window.open(),
    close: () => new Promise((r) => server.close(() => r())),
  };
}

const fakeService = (): AiService => ({}) as AiService;

function serverFor(options: Parameters<typeof serveAi>[1] = {}): AiServer {
  return serveAi(trustedResolver(fakeService), { status: () => ({ online: true }), ...options });
}

async function pairWith(h: FakeHelper, server = serverFor()): Promise<Pairing> {
  const r = (await server({
    op: "home.pair",
    mode: "adult",
    address: "127.0.0.1",
    port: h.port,
    code: h.code(),
    access: { main: "claude", keys: {} },
  })) as { ok: boolean; result: { pairing: unknown } };
  expect(r.ok).toBe(true);
  const p = parsePairing(r.result.pairing);
  expect(p).not.toBeNull();
  return p!;
}

describe("the home PC in the AI service", () => {
  let helper: FakeHelper;
  beforeEach(async () => {
    helper = await fakeHelper();
  });
  afterEach(async () => {
    await helper.close();
    delete process.env.FORGE_NO_CLOUD;
  });

  it("refuses pairing, finding and the PC's status to a kid, whatever the message says", async () => {
    const server = serverFor({ discoverHome: async () => [] });
    for (const op of ["home.discover", "home.pair", "home.status"]) {
      const r = (await server({
        op,
        mode: "kid",
        address: "127.0.0.1",
        port: helper.port,
        code: helper.code(),
        access: { main: "claude", keys: {} },
      })) as { ok: boolean; kind?: string };
      expect(r).toMatchObject({ ok: false, kind: "blocked" });
    }
  });

  it("pairs for an adult; the token goes only to a trusted parent or straight to the guard", async () => {
    const p = await pairWith(helper);
    expect(p.helperId).toBe(HELPER_ID);
    expect(p.fingerprint).toBe(cert.fingerprint);

    const saved: Pairing[] = [];
    const device = serverFor({ saveHome: async (q) => void saved.push(q) });
    const r = (await device({
      op: "home.pair",
      mode: "adult",
      address: "127.0.0.1",
      port: helper.port,
      code: helper.code(),
      access: { main: "claude", keys: {} },
    })) as { ok: boolean; result: Record<string, unknown> };
    expect(r.ok).toBe(true);
    expect(saved).toHaveLength(1);
    expect(r.result.pairing).toBeUndefined();
    expect(JSON.stringify(r.result)).not.toContain(saved[0]!.token);
    expect(r.result.paired).toMatchObject({ name: "Test PC" });
  });

  it("tells an adult about the PC and the experimental switch, and a kid nothing", async () => {
    const p = await pairWith(helper);
    const server = serverFor();
    const access = (route?: object) => ({
      main: "claude",
      keys: { home: p },
      ...(route ? { route } : {}),
    });
    const adult = (await server({ op: "make.route", mode: "adult", access: access() })) as {
      result: { cloud: boolean; home: Record<string, unknown>; builds: boolean };
    };
    expect(adult.result.home).toMatchObject({
      state: "ready",
      name: "Test PC",
      model: "qwen3.5:9b",
    });
    expect(adult.result.home.pairing).toBeUndefined();
    // building there is off until an adult turns it on
    expect(adult.result.builds).toBe(false);
    const on = (await server({
      op: "make.route",
      mode: "adult",
      access: access({ homeBuilds: true }),
    })) as { result: { builds: boolean } };
    expect(on.result.builds).toBe(true);

    // a kid: no home tier, even with the switch on and an old record's kids' switch
    for (const route of [undefined, { homeBuilds: true }, { home: true, kidsHomePc: true }]) {
      const kid = (await server({ op: "make.route", mode: "kid", access: access(route) })) as {
        result: Record<string, unknown>;
      };
      expect(kid.result).toEqual({ cloud: true, home: false });
      const said = JSON.stringify(kid);
      for (const secret of ["Test PC", "127.0.0.1", "qwen", p.token, String(helper.port)])
        expect(said).not.toContain(secret);
    }
  });

  it("an adult's request goes to the PC only with the switch on", async () => {
    const p = await pairWith(helper);
    const server = serverFor();
    const access = (route?: object) => ({
      main: "claude",
      keys: { home: p },
      ...(route ? { route } : {}),
    });
    const off = (await server({
      op: "make.questions",
      mode: "adult",
      tier: "home",
      request: "a game about a dragon",
      access: access(),
    })) as { ok: boolean; kind?: string };
    expect(off).toMatchObject({ ok: false, kind: "provider-down" });
    expect(helper.bodies).toHaveLength(0);

    await server({
      op: "make.questions",
      mode: "adult",
      tier: "home",
      request: "a game about a dragon",
      access: access({ homeBuilds: true }),
    });
    expect(helper.bodies.length).toBeGreaterThanOrEqual(1);
    for (const b of helper.bodies) expect(JSON.parse(b).model).toBe("default");
    // the token is the bearer, never in a body
    expect(helper.bodies.join("\n")).not.toContain(p.token);
    expect(helper.auth.every((a) => a === `Bearer ${p.token}`)).toBe(true);
  });

  it("a kid's request never reaches the PC, whatever the route says", async () => {
    const p = await pairWith(helper);
    const server = serverFor();
    for (const route of [undefined, { homeBuilds: true }, { home: true, kidsHomePc: true }]) {
      const access = {
        main: "claude",
        keys: { home: p },
        ...(route ? { route } : {}),
        kidLevels: { levels: STRICT, band: "about 7 to 9" },
      };
      for (const op of ["make.questions", "make.design", "make.start"]) {
        const r = (await server({
          op,
          mode: "kid",
          tier: "home",
          request: "a game about a dragon",
          access,
        })) as { ok: boolean; kind?: string };
        expect(r).toMatchObject({ ok: false, kind: "blocked" });
      }
    }
    expect(helper.bodies).toHaveLength(0);
  });

  it("a kid's session has no home PC maker at all", async () => {
    const p = await pairWith(helper);
    const kid = sessionFor(
      { main: "claude", keys: { home: p }, route: { homeBuilds: true } },
      "kid",
      fakeService,
    );
    expect(kid.homeMaker).toBeUndefined();
    const adult = sessionFor(
      { main: "claude", keys: { home: p }, route: { homeBuilds: true } },
      "adult",
      fakeService,
    );
    expect(adult.homeMaker).toBeDefined();
  });

  it("passes offered files to an adult, a piece at a time, and to a kid not at all", async () => {
    const p = await pairWith(helper);
    const server = serverFor();
    const ask = async (op: string, mode: string, fields: object = {}) =>
      (await server({ op, mode, access: { main: "claude", keys: { home: p } }, ...fields })) as {
        ok: boolean;
        kind?: string;
        result?: Record<string, unknown>;
      };
    const listed = await ask("home.files", "adult");
    expect(listed.result).toMatchObject({ name: "Test PC", files: [{ id: OFFER }] });
    const piece = await ask("home.piece", "adult", { id: OFFER, offset: 0, length: 4 });
    expect(Buffer.from(piece.result!.data as string, "base64").toString()).toBe("NES!");
    expect(await ask("home.fileDone", "adult", { id: OFFER, ok: true })).toMatchObject({
      ok: true,
    });
    for (const id of ["../helper", "", 5])
      expect((await ask("home.piece", "adult", { id, offset: 0, length: 4 })).ok).toBe(false);
    for (const op of ["home.files", "home.piece", "home.fileDone"])
      expect(await ask(op, "kid", { id: OFFER, offset: 0, length: 4, ok: true }), op).toMatchObject(
        {
          ok: false,
          kind: "blocked",
        },
      );
  });

  it("keeps the home PC's token out of anything it says", async () => {
    const p = await pairWith(helper);
    const s = sessionFor({ main: "claude", keys: { home: p } }, "adult", fakeService);
    expect(s.scrub(`token ${p.token}`)).toBe("token [key]");
  });
});

describe("FORGE_NO_CLOUD", () => {
  afterEach(() => void delete process.env.FORGE_NO_CLOUD);

  it("refuses every cloud provider and leaves the home ones", () => {
    process.env.FORGE_NO_CLOUD = "1";
    const keys = {
      anthropic: () => "k",
      openai: () => "k",
      xai: () => "k",
      ollamaHost: () => "http://127.0.0.1:11434",
    };
    for (const id of ["claude", "claude-subscription", "openai", "xai"] as const)
      expect(() => createRunner({ id }, keys)).toThrow(new ProviderDownError("cloud is off"));
    expect(() => createRunner({ id: "ollama" }, keys)).not.toThrow();
    // no pairing: down, but for that reason, not the cloud's
    expect(() => createRunner({ id: "home-pc" }, keys)).toThrow(/paired home PC/);
  });

  it("says the cloud can't make a game when it is off", async () => {
    process.env.FORGE_NO_CLOUD = "1";
    const r = (await serverFor()({
      op: "make.route",
      mode: "adult",
      access: { main: "claude", keys: { anthropic: "k" } },
    })) as { result: { cloud: boolean; home: { state: string } } };
    expect(r.result).toEqual({ cloud: false, home: { state: "none" }, builds: false });
  });
});
