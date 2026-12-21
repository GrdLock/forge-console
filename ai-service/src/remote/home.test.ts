/**
 * The home PC on the AI service's side (session 19): only an adult pairs, a kid's app learns only
 * whether a game can be made, and what reaches the PC about a child is what `kidLevels` carries
 * (levels and an age band), never a name or an id. The helper here is a stand-in that speaks the
 * real pairing and keeps every request body it is sent.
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

  it("tells an adult about the PC, and a kid only whether a game can be made", async () => {
    const p = await pairWith(helper);
    const server = serverFor();
    const access = (route?: object) => ({
      main: "claude",
      keys: { home: p },
      ...(route ? { route } : {}),
    });
    const adult = (await server({ op: "make.route", mode: "adult", access: access() })) as {
      result: { cloud: boolean; home: Record<string, unknown> };
    };
    expect(adult.result.home).toMatchObject({
      state: "ready",
      name: "Test PC",
      model: "qwen3.5:9b",
    });
    expect(adult.result.home.pairing).toBeUndefined();

    const kid = (await server({ op: "make.route", mode: "kid", access: access() })) as {
      result: Record<string, unknown>;
    };
    expect(kid.result).toEqual({ cloud: true, home: true });
    const said = JSON.stringify(kid);
    for (const secret of ["Test PC", "127.0.0.1", "qwen", p.token, String(helper.port)])
      expect(said).not.toContain(secret);

    // "Kids may make games on the home PC" off: no home tier for a kid, and a build is refused
    const off = { kidsHomePc: false };
    const kidOff = (await server({ op: "make.route", mode: "kid", access: access(off) })) as {
      result: Record<string, unknown>;
    };
    expect(kidOff.result.home).toBe(false);
    const refused = (await server({
      op: "make.questions",
      mode: "kid",
      tier: "home",
      request: "a game about a dragon",
      access: access(off),
    })) as { ok: boolean; kind?: string };
    expect(refused).toMatchObject({ ok: false, kind: "blocked" });
    expect(helper.bodies).toHaveLength(0);
  });

  it("sends the PC a kid's levels and age band, never the child's name or id", async () => {
    const p = await pairWith(helper);
    const server = serverFor();
    const access = {
      main: "claude",
      keys: { home: p },
      // whatever a broken shell adds is not even read
      kidLevels: { levels: STRICT, band: "about 7 to 9", name: "Ada Lovelace", id: "c-7f3a" },
      childName: "Ada Lovelace",
      childId: "c-7f3a",
    };
    for (const op of ["make.questions", "make.design"])
      await server({ op, mode: "kid", tier: "home", request: "a game about a dragon", access });

    expect(helper.bodies.length).toBeGreaterThanOrEqual(2);
    const wire = helper.bodies.join("\n");
    expect(wire).toContain("dragon");
    expect(wire).toContain("about 7 to 9");
    for (const b of helper.bodies) expect(JSON.parse(b).model).toBe("default");
    expect(wire).not.toContain("Ada");
    expect(wire).not.toContain("Lovelace");
    expect(wire).not.toContain("c-7f3a");
    // the token is the bearer, never in a body
    expect(wire).not.toContain(p.token);
    expect(helper.auth.every((a) => a === `Bearer ${p.token}`)).toBe(true);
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
    expect(r.result).toEqual({ cloud: false, home: { state: "none" } });
  });
});
