/**
 * The helper's HTTPS server on the home network (session 19): pairing while the window is open,
 * the status, the offered files (session 20) and a proxy to Ollama, for paired handhelds only. Requests run one at a time; bodies
 * and answers have caps; only the served model may be asked for, never a cloud model. The log
 * keeps the path, the sizes, the status and the time: never a prompt or an answer.
 */
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  HELPER_TCP_PORT,
  type HelperState,
  type HelperStatus,
  MAX_CHAT_ANSWER_BYTES,
  MAX_CHAT_REQUEST_BYTES,
  MAX_CONTROL_BYTES,
  MAX_PIECE_BYTES,
  PATHS,
  type PairingWindow,
  type ServedModel,
  parseConfirm,
  parseHello,
  tokenHash,
} from "@forge/home-link";
import { OLLAMA_URL, isCloudModel } from "../llm/ollama.ts";
import { type Offers, createOffers } from "./offers.ts";
import type { Store } from "./store.ts";

export interface LogLine {
  readonly at: number;
  readonly path: string;
  readonly status: number;
  readonly ms: number;
  readonly bytesIn: number;
  readonly bytesOut: number;
  /** The paired handheld's name, for the helper's own screen. */
  readonly device?: string;
}

export interface HelperServerOptions {
  readonly store: Store;
  /** The offered files; by default those the store keeps. */
  readonly offers?: Offers;
  readonly window: PairingWindow;
  /** The model served now, when one is ready. */
  readonly served: () => ServedModel | null;
  /** Why there is no model, when there isn't. */
  readonly state: () => Exclude<HelperState, "busy" | "ready">;
  readonly ollamaUrl?: string;
  readonly fetchOllama?: typeof fetch;
  readonly host?: string;
  readonly port?: number;
  readonly onLog?: (line: LogLine) => void;
  /** Work started or ended (keep the PC awake while busy). */
  readonly onBusy?: (busy: boolean) => void;
  /** A handheld paired. */
  readonly onPaired?: (name: string) => void;
  /** How long one chat may take (a long level task on a slow PC). */
  readonly chatTimeoutMs?: number;
}

export interface HelperServer {
  readonly port: number;
  readonly server: Server;
  queue(): number;
  busy(): boolean;
  close(): Promise<void>;
}

class TooBig extends Error {}

const readBody = (req: IncomingMessage, max: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new TooBig());
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });

const parseJson = (b: Buffer): unknown => {
  try {
    return JSON.parse(b.toString("utf8"));
  } catch {
    return undefined;
  }
};

/** A few pairing attempts per address per minute. */
function limiter(perMinute: number) {
  const hits = new Map<string, number[]>();
  return (who: string): boolean => {
    const now = Date.now();
    const list = (hits.get(who) ?? []).filter((t) => now - t < 60000);
    list.push(now);
    hits.set(who, list);
    return list.length <= perMinute;
  };
}

export async function startHelperServer(o: HelperServerOptions): Promise<HelperServer> {
  const ollama = o.ollamaUrl ?? OLLAMA_URL;
  const fetchOllama = o.fetchOllama ?? fetch;
  const offers = o.offers ?? createOffers(o.store);
  const pairLimit = limiter(10);
  let running = 0;
  let waiting = 0;
  let chain: Promise<unknown> = Promise.resolve();

  /** Runs one piece of model work at a time. */
  const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    waiting++;
    const next = chain.then(async () => {
      waiting--;
      running++;
      if (running === 1) o.onBusy?.(true);
      try {
        return await work();
      } finally {
        running--;
        if (running === 0) o.onBusy?.(false);
      }
    });
    chain = next.catch(() => undefined);
    return next;
  };

  const status = (): HelperStatus => {
    const d = o.store.get();
    const model = o.served();
    const state: HelperState = model ? (running > 0 ? "busy" : "ready") : o.state();
    return { v: 1, id: d.id, name: d.name, state, ...(model ? { model } : {}), queue: waiting };
  };

  const deviceFor = (req: IncomingMessage) => {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? "");
    if (!m) return null;
    const h = tokenHash(m[1]!);
    return o.store.get().devices.find((d) => d.tokenHash === h) ?? null;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const started = Date.now();
    let bytesIn = 0;
    let bytesOut = 0;
    let device: string | undefined;
    const send = (code: number, body: unknown) => {
      const text = typeof body === "string" ? body : JSON.stringify(body);
      bytesOut = Buffer.byteLength(text);
      res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(text);
      return code;
    };
    const path = (req.url ?? "").split("?")[0]!;
    let code: number;
    try {
      if (req.method === "POST" && (path === PATHS.hello || path === PATHS.confirm)) {
        if (!pairLimit(req.socket.remoteAddress ?? "?")) code = send(429, { error: "slow down" });
        else if (!o.window.code()) code = send(404, { error: "not pairing" });
        else {
          const body = await readBody(req, MAX_CONTROL_BYTES);
          bytesIn = body.length;
          if (path === PATHS.hello) {
            const hello = parseHello(parseJson(body));
            const answer = hello && (await o.window.hello(hello));
            code = answer ? send(200, answer) : send(400, { error: "bad hello" });
          } else {
            const confirm = parseConfirm(parseJson(body));
            const done = confirm && (await o.window.confirm(confirm));
            if (!done) code = send(403, { error: "wrong code" });
            else {
              o.store.update((d) => ({ ...d, devices: [...d.devices, done.device] }));
              o.onPaired?.(done.device.name);
              code = send(200, done.answer);
            }
          }
        }
      } else {
        const d = deviceFor(req);
        if (!d) code = send(401, { error: "not paired" });
        else {
          device = d.name;
          const file = /^\/v1\/files\/([0-9a-f]{32})(\/done)?$/.exec(path);
          if (req.method === "GET" && path === PATHS.status) code = send(200, status());
          else if (req.method === "GET" && path === PATHS.files)
            code = send(200, { v: 1, files: await offers.list() });
          else if (req.method === "GET" && file && !file[2]) {
            const query = new URL(req.url!, "https://helper").searchParams;
            const offset = Number(query.get("offset"));
            const length = Number(query.get("length"));
            if (
              !Number.isSafeInteger(offset) ||
              !Number.isSafeInteger(length) ||
              offset < 0 ||
              length < 1 ||
              length > MAX_PIECE_BYTES
            )
              code = send(400, { error: "not a piece" });
            else {
              const piece = await offers.piece(file[1]!, offset, length);
              if (!piece.ok) code = send(piece.why === "gone" ? 404 : 409, { error: piece.why });
              else {
                bytesOut = piece.data.length;
                res.writeHead(200, {
                  "content-type": "application/octet-stream",
                  "cache-control": "no-store",
                });
                res.end(piece.data);
                code = 200;
              }
            }
          } else if (req.method === "POST" && file?.[2]) {
            const body = await readBody(req, MAX_CONTROL_BYTES);
            bytesIn = body.length;
            const report = parseJson(body) as { ok?: unknown } | undefined;
            code = offers.done(file[1]!, report?.ok === true)
              ? send(200, {})
              : send(404, { error: "gone" });
          } else if (req.method === "GET" && path === "/v1/models") {
            const m = o.served();
            code = send(200, { object: "list", data: m ? [{ id: m.id, object: "model" }] : [] });
          } else if (req.method === "POST" && path === PATHS.chat) {
            const body = await readBody(req, MAX_CHAT_REQUEST_BYTES);
            bytesIn = body.length;
            const chat = parseJson(body) as Record<string, unknown> | undefined;
            const model = o.served();
            if (!chat || typeof chat !== "object" || Array.isArray(chat))
              code = send(400, { error: { message: "not JSON" } });
            else if (!model) code = send(503, { error: { message: "no model is ready" } });
            else if (
              typeof chat.model !== "string" ||
              isCloudModel(chat.model) ||
              (chat.model !== model.id && chat.model !== "default")
            )
              code = send(404, { error: { message: `this helper serves ${model.id}` } });
            else {
              const forward = JSON.stringify({ ...chat, model: model.id, stream: false });
              const answer = await oneAtATime(async () => {
                const r = await fetchOllama(`${ollama}/v1/chat/completions`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: forward,
                  signal: AbortSignal.timeout(o.chatTimeoutMs ?? 30 * 60 * 1000),
                });
                const text = await r.text();
                return { status: r.status, text };
              });
              code =
                Buffer.byteLength(answer.text) > MAX_CHAT_ANSWER_BYTES
                  ? send(502, { error: { message: "the model's answer is too big" } })
                  : send(answer.status, answer.text);
            }
          } else code = send(404, { error: "no such thing" });
        }
      }
    } catch (e) {
      code =
        e instanceof TooBig
          ? send(413, { error: "too big" })
          : send(502, { error: { message: "the model isn't answering" } });
    }
    o.onLog?.({
      at: started,
      path,
      status: code,
      ms: Date.now() - started,
      bytesIn,
      bytesOut,
      ...(device ? { device } : {}),
    });
  };

  const d = o.store.get();
  const server = createServer(
    { cert: d.cert, key: o.store.key(), minVersion: "TLSv1.3" },
    (req, res) => void handle(req, res),
  );
  server.requestTimeout = 0; // a long model answer is fine; the chat itself has a timeout
  server.headersTimeout = 10000;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port ?? HELPER_TCP_PORT, o.host ?? "0.0.0.0", () => resolve());
  });
  return {
    port: (server.address() as AddressInfo).port,
    server,
    queue: () => waiting,
    busy: () => running > 0,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
