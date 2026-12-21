import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  PATHS,
  type Pairing,
  discover,
  pair,
  pairingWindow,
  pinnedFetch,
  status,
} from "@forge/home-link";
import { type HelperServer, type LogLine, startHelperServer } from "./server.ts";
import { startResponder } from "./discovery.ts";
import { fileStore } from "./store.ts";

const ROUNDS = 1000;
const MODEL = {
  id: "forge/qwen3.5-9b",
  base: "qwen3.5:9b",
  vision: true,
  tools: true,
  thinking: true,
  context: 32768,
};
const SECRET_PROMPT = "Make a game for Ada about her cat Biscuit";

const running: HelperServer[] = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
});

async function helper(o: { served?: typeof MODEL | null; slowMs?: number } = {}) {
  const dir = mkdtempSync(join(os.tmpdir(), "forge-helper-"));
  const store = fileStore(join(dir, "helper.json"));
  const window = pairingWindow({
    helperId: store.get().id,
    helperName: () => store.get().name,
    fingerprint: store.get().fingerprint,
    rounds: ROUNDS,
  });
  const log: LogLine[] = [];
  const forwarded: string[] = [];
  let busy = 0;
  let maxBusy = 0;
  const server = await startHelperServer({
    store,
    window,
    served: () => (o.served === undefined ? MODEL : o.served),
    state: () => "no-model",
    host: "127.0.0.1",
    port: 0,
    onLog: (l) => log.push(l),
    fetchOllama: (async (_url: string | URL, init?: RequestInit) => {
      forwarded.push(String(init?.body));
      busy++;
      maxBusy = Math.max(maxBusy, busy);
      await new Promise((r) => setTimeout(r, o.slowMs ?? 5));
      busy--;
      return new Response(
        JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" } }] }),
      );
    }) as typeof fetch,
  });
  running.push(server);
  const pairNow = () =>
    pair({ host: "127.0.0.1", port: server.port, code: window.open(), rounds: ROUNDS });
  return { dir, store, window, server, log, forwarded, pairNow, maxBusy: () => maxBusy };
}

const chat = (p: Pairing, body: unknown) =>
  pinnedFetch(p, { maxBytes: 1 << 22, timeoutMs: 10000 })(
    `https://127.0.0.1:${p.port}${PATHS.chat}`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );

describe("the helper's server", () => {
  it("pairs a handheld only while the window is open, and keeps just a token hash", async () => {
    const h = await helper();
    await expect(
      pair({ host: "127.0.0.1", port: h.server.port, code: "ABCD-EFGH", rounds: ROUNDS }),
    ).rejects.toMatchObject({ kind: "refused" });
    const p = await h.pairNow();
    const saved = readFileSync(join(h.dir, "helper.json"), "utf8");
    expect(saved).not.toContain(p.token);
    expect(h.store.get().devices).toHaveLength(1);
    expect((await status(p)).model).toEqual(MODEL);
  });

  it("proxies chat for a paired handheld, to the served model only", async () => {
    const h = await helper();
    const p = await h.pairNow();
    const ok = await chat(p, {
      model: MODEL.id,
      messages: [{ role: "user", content: SECRET_PROMPT }],
      stream: true,
    });
    expect(ok.status).toBe(200);
    expect(JSON.parse(h.forwarded[0]!)).toMatchObject({ model: MODEL.id, stream: false });
    expect((await chat(p, { model: "default", messages: [] })).status).toBe(200);
    expect((await chat(p, { model: "qwen3:8b", messages: [] })).status).toBe(404);
    expect((await chat(p, { model: "glm-5.3-flash:cloud", messages: [] })).status).toBe(404);
  });

  it("refuses no token, a wrong token and a removed handheld", async () => {
    const h = await helper();
    const p = await h.pairNow();
    const fake = { ...p, token: "0".repeat(64) };
    expect((await chat(fake, { model: MODEL.id, messages: [] })).status).toBe(401);
    h.store.update((d) => ({ ...d, devices: [] }));
    expect((await chat(p, { model: MODEL.id, messages: [] })).status).toBe(401);
    const bare = await fetch(`https://127.0.0.1:${h.server.port}${PATHS.status}`).catch(
      (e: unknown) => e,
    );
    expect(bare).toBeInstanceOf(Error); // not even TLS without trusting the certificate on purpose
  });

  it("refuses a body over the cap and says when no model is ready", async () => {
    const h = await helper({ served: null });
    const p = await h.pairNow();
    expect((await chat(p, { model: MODEL.id, messages: [] })).status).toBe(503);
    const big = await chat(p, { model: MODEL.id, pad: "x".repeat(2 * 1024 * 1024 + 10) }).catch(
      (e: unknown) => e,
    );
    if (big instanceof Response) expect(big.status).toBe(413);
    else expect(big).toBeInstanceOf(Error);
  });

  it("runs one model request at a time and reports the queue", async () => {
    const h = await helper({ slowMs: 60 });
    const p = await h.pairNow();
    const all = await Promise.all([1, 2, 3].map(() => chat(p, { model: MODEL.id, messages: [] })));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(h.maxBusy()).toBe(1);
  });

  it("never keeps or logs what a request said (who made a game stays on the handheld)", async () => {
    const h = await helper();
    const p = await h.pairNow();
    await chat(p, { model: MODEL.id, messages: [{ role: "user", content: SECRET_PROMPT }] });
    const kept = JSON.stringify(h.log) + readFileSync(join(h.dir, "helper.json"), "utf8");
    expect(kept).not.toMatch(/Ada|Biscuit|cat/);
    expect(h.log.at(-1)).toMatchObject({ path: PATHS.chat, status: 200, device: "Forge handheld" });
  });
});

describe("the discovery responder", () => {
  it("answers a handheld's query with the helper's id, name and port", async () => {
    const r = await startResponder({
      id: () => "a1b2c3d4e5f60718",
      name: () => "Study PC",
      tcpPort: () => 47630,
      port: 0,
      host: "127.0.0.1",
    });
    try {
      const port = (r.socket.address() as { port: number }).port;
      const found = await discover({ targets: ["127.0.0.1"], port, waitMs: 300 });
      expect(found).toEqual([
        expect.objectContaining({ id: "a1b2c3d4e5f60718", name: "Study PC", port: 47630 }),
      ]);
    } finally {
      r.close();
    }
  });
});
