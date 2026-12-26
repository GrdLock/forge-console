/**
 * The handheld's side (run by its AI service, the one program with a network): find helpers with
 * one broadcast, pair with the code an adult typed, then fetch over TLS pinned to the helper's
 * certificate. Nothing here listens: the discovery socket is an ephemeral one that lives for the
 * wait and is closed.
 */
import { randomBytes, X509Certificate } from "node:crypto";
import { createSocket } from "node:dgram";
import { request as httpsRequest } from "node:https";
import type { TLSSocket } from "node:tls";
import {
  HELPER_UDP_PORT,
  MAX_CONTROL_BYTES,
  MAX_LIST_BYTES,
  MAX_PIECE_BYTES,
  type OfferedFile,
  isOfferId,
  parseFileList,
  PATHS,
  type DiscoveryReply,
  type HelperStatus,
  type Pairing,
  parseConfirmAnswer,
  parseHelloAnswer,
  parseReply,
  parseStatus,
} from "./api.ts";
import { normalizeCode } from "./code.ts";
import { deviceConfirm, fingerprintOf, helperProof, pairKey, sameMac } from "./pairing.ts";

export class HomeLinkError extends Error {
  readonly kind: "unreachable" | "refused" | "bad-code" | "not-trusted" | "bad-answer";
  constructor(kind: HomeLinkError["kind"], message: string) {
    super(message);
    this.kind = kind;
    this.name = "HomeLinkError";
  }
}

export interface Found extends DiscoveryReply {
  readonly address: string;
}

/**
 * Sends one query to the broadcast addresses and collects replies for `waitMs`. Replies are only
 * hints of where to try: nothing in them is trusted.
 */
export async function discover(
  options: {
    readonly waitMs?: number;
    readonly targets?: readonly string[];
    readonly port?: number;
  } = {},
): Promise<Found[]> {
  const nonce = randomBytes(16).toString("hex");
  const query = Buffer.from(JSON.stringify({ forge: "home?", v: 1, nonce }));
  const targets = options.targets ?? ["255.255.255.255"];
  const socket = createSocket({ type: "udp4", reuseAddr: false });
  const found = new Map<string, Found>();
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, () => {
      socket.off("error", reject);
      resolve();
    });
  });
  try {
    socket.setBroadcast(true);
    socket.on("message", (msg, rinfo) => {
      const reply = parseReply(msg, nonce);
      if (reply && !found.has(reply.id)) found.set(reply.id, { ...reply, address: rinfo.address });
    });
    socket.on("error", () => {});
    for (const t of targets)
      socket.send(query, options.port ?? HELPER_UDP_PORT, t, () => {
        /* a failed send to one target is not fatal */
      });
    await new Promise((r) => setTimeout(r, options.waitMs ?? 2000));
  } finally {
    socket.close();
  }
  return [...found.values()];
}

interface Answer {
  readonly status: number;
  readonly body: Buffer;
  readonly cert?: Buffer;
}

interface Pin {
  readonly cert: string;
  readonly fingerprint: string;
}

/** One HTTPS request. With a pin, the certificate must be that one; without, anything is taken. */
function send(
  host: string,
  port: number,
  method: string,
  path: string,
  options: {
    readonly pin?: Pin;
    readonly token?: string;
    readonly body?: string | Uint8Array;
    readonly maxBytes: number;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  },
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        host,
        port,
        method,
        path,
        timeout: options.timeoutMs,
        servername: undefined,
        headers: {
          ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
        ...(options.pin
          ? {
              ca: options.pin.cert,
              rejectUnauthorized: true,
              checkServerIdentity: (_host: string, cert: { raw: Buffer }) =>
                fingerprintOf(cert.raw) === options.pin!.fingerprint
                  ? undefined
                  : new HomeLinkError("not-trusted", "the helper's certificate changed"),
            }
          : { rejectUnauthorized: false }),
        agent: false,
        ...(options.signal ? { signal: options.signal } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const peer = (res.socket as TLSSocket).getPeerCertificate?.(false);
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > options.maxBytes) {
            const e = new HomeLinkError("bad-answer", "the helper's answer is too big");
            reject(e);
            req.destroy(e);
            return;
          }
          chunks.push(c);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks),
            ...(peer?.raw ? { cert: peer.raw } : {}),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("timeout", () =>
      req.destroy(new HomeLinkError("unreachable", "the helper didn't answer in time")),
    );
    req.on("error", (e) => {
      if (e instanceof HomeLinkError) reject(e);
      else if ((e as { name?: string }).name === "AbortError") reject(e);
      else if (
        /certificate|self.signed|CERT|SSL|TLS/i.test(
          `${(e as { code?: string }).code} ${e.message}`,
        )
      )
        reject(new HomeLinkError("not-trusted", "the helper's certificate is not the paired one"));
      else
        reject(
          new HomeLinkError(
            "unreachable",
            `can't reach the helper (${(e as { code?: string }).code ?? e.message})`,
          ),
        );
    });
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

const json = (b: Buffer): unknown => {
  try {
    return JSON.parse(b.toString("utf8"));
  } catch {
    return undefined;
  }
};

const pemOf = (der: Buffer): string => new X509Certificate(der).toString();

export interface PairOptions {
  readonly host: string;
  readonly port: number;
  readonly code: string;
  readonly deviceName?: string;
  /** Tests only: fewer PBKDF2 rounds (the helper must use the same). */
  readonly rounds?: number;
  readonly timeoutMs?: number;
}

/**
 * Pairs with the helper at host:port using the code shown on its screen. Trusts the helper only
 * when its proof checks out over the fingerprint of the certificate this very connection saw.
 */
export async function pair(options: PairOptions): Promise<Pairing> {
  const code = normalizeCode(options.code);
  if (!code) throw new HomeLinkError("bad-code", "that isn't a pairing code");
  const timeoutMs = options.timeoutMs ?? 15000;
  const deviceNonce = randomBytes(32).toString("hex");
  const hello = await send(options.host, options.port, "POST", PATHS.hello, {
    body: JSON.stringify({ deviceNonce, deviceName: options.deviceName ?? "Forge handheld" }),
    maxBytes: MAX_CONTROL_BYTES,
    timeoutMs,
  });
  if (hello.status === 404 || hello.status === 409)
    throw new HomeLinkError(
      "refused",
      "the helper isn't pairing now: press Pair a handheld on the PC",
    );
  if (hello.status !== 200)
    throw new HomeLinkError("refused", `the helper said no (${hello.status})`);
  const answer = parseHelloAnswer(json(hello.body));
  if (!answer || !hello.cert)
    throw new HomeLinkError("bad-answer", "the helper's answer is not right");
  const seen = fingerprintOf(hello.cert);
  if (seen !== answer.fingerprint)
    throw new HomeLinkError("not-trusted", "the certificate doesn't match the helper's proof");
  const t = {
    deviceNonce,
    helperNonce: answer.helperNonce,
    helperId: answer.helperId,
    fingerprint: seen,
  };
  const key = await pairKey(code, t, options.rounds);
  if (!sameMac(answer.proof, helperProof(key, t)))
    throw new HomeLinkError("bad-code", "the code doesn't match the one on the PC");
  const pin = { cert: pemOf(hello.cert), fingerprint: seen };
  const confirmed = await send(options.host, options.port, "POST", PATHS.confirm, {
    pin,
    body: JSON.stringify({ pairing: answer.pairing, confirm: deviceConfirm(key, t) }),
    maxBytes: MAX_CONTROL_BYTES,
    timeoutMs,
  });
  if (confirmed.status !== 200)
    throw new HomeLinkError("bad-code", "the helper didn't accept the code");
  const done = parseConfirmAnswer(json(confirmed.body));
  if (!done) throw new HomeLinkError("bad-answer", "the helper's answer is not right");
  return {
    helperId: answer.helperId,
    name: answer.helperName,
    addresses: [options.host],
    port: options.port,
    fingerprint: seen,
    cert: pin.cert,
    token: done.token,
    pairedAt: Date.now(),
  };
}

/** The helper's status over the pinned channel. */
export async function status(
  p: Pairing,
  options: { readonly timeoutMs?: number; readonly host?: string } = {},
): Promise<HelperStatus> {
  const host = options.host ?? p.addresses[0]!;
  const a = await send(host, p.port, "GET", PATHS.status, {
    pin: p,
    token: p.token,
    maxBytes: MAX_CONTROL_BYTES,
    timeoutMs: options.timeoutMs ?? 2000,
  });
  if (a.status === 401)
    throw new HomeLinkError("refused", "the helper no longer knows this handheld");
  if (a.status !== 200) throw new HomeLinkError("refused", `the helper said no (${a.status})`);
  const s = parseStatus(json(a.body));
  if (!s || s.id !== p.helperId)
    throw new HomeLinkError("bad-answer", "that isn't the paired helper");
  return s;
}

/** A request on the pinned channel; the answers a file request can't use become errors. */
async function fileRequest(
  p: Pairing,
  method: string,
  path: string,
  options: { readonly maxBytes: number; readonly timeoutMs: number; readonly body?: string },
): Promise<Buffer> {
  const a = await send(p.addresses[0]!, p.port, method, path, {
    pin: p,
    token: p.token,
    ...options,
  });
  if (a.status === 401)
    throw new HomeLinkError("refused", "the helper no longer knows this handheld");
  if (a.status === 404)
    throw new HomeLinkError(
      "refused",
      "that file isn't offered: update Forge Home or add it again",
    );
  if (a.status === 409) throw new HomeLinkError("refused", "that file changed on the PC");
  if (a.status !== 200) throw new HomeLinkError("refused", `the helper said no (${a.status})`);
  return a.body;
}

/** The files the PC offers. */
export async function listFiles(p: Pairing, timeoutMs = 5000): Promise<OfferedFile[]> {
  const body = await fileRequest(p, "GET", PATHS.files, { maxBytes: MAX_LIST_BYTES, timeoutMs });
  const files = parseFileList(json(body));
  if (!files) throw new HomeLinkError("bad-answer", "the helper's list is not right");
  return files;
}

/** Part of one offered file, at most `MAX_PIECE_BYTES`. */
export async function readPiece(
  p: Pairing,
  id: string,
  offset: number,
  length: number,
  timeoutMs = 30000,
): Promise<Buffer> {
  if (!isOfferId(id) || !Number.isSafeInteger(offset) || offset < 0)
    throw new HomeLinkError("bad-answer", "not a piece of a file");
  const want = Math.min(Math.max(1, Math.floor(length)), MAX_PIECE_BYTES);
  const piece = await fileRequest(
    p,
    "GET",
    `${PATHS.files}/${id}?offset=${offset}&length=${want}`,
    {
      // room for a refusal's words too: a short last piece must not hide why it was refused
      maxBytes: Math.max(want, MAX_CONTROL_BYTES),
      timeoutMs,
    },
  );
  if (piece.length > want) throw new HomeLinkError("bad-answer", "more than was asked for");
  return piece;
}

/** Tells the helper how a file went, for its list. */
export async function reportDone(p: Pairing, id: string, ok: boolean): Promise<void> {
  if (!isOfferId(id)) return;
  await fileRequest(p, "POST", `${PATHS.files}/${id}/done`, {
    body: JSON.stringify({ ok }),
    maxBytes: MAX_CONTROL_BYTES,
    timeoutMs: 5000,
  });
}

/**
 * A `fetch` for the OpenAI SDK that goes only to the paired helper, pinned, with the device's
 * token. Anything else (another host, plain HTTP) is refused.
 */
export function pinnedFetch(
  p: Pairing,
  options: { readonly maxBytes: number; readonly timeoutMs: number; readonly host?: () => string },
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const host = options.host?.() ?? p.addresses[0]!;
    if (
      url.protocol !== "https:" ||
      url.hostname !== host.replace(/^\[|\]$/g, "") ||
      Number(url.port) !== p.port
    )
      throw new HomeLinkError("not-trusted", "only the paired helper may be fetched");
    const body = init?.body;
    if (body !== undefined && body !== null && typeof body !== "string")
      throw new HomeLinkError("bad-answer", "only text bodies go to the helper");
    const a = await send(host, p.port, init?.method ?? "GET", url.pathname + url.search, {
      pin: p,
      token: p.token,
      ...(typeof body === "string" ? { body } : {}),
      maxBytes: options.maxBytes,
      timeoutMs: options.timeoutMs,
      ...(init?.signal ? { signal: init.signal } : {}),
    });
    return new Response(new Uint8Array(a.body), {
      status: a.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

/** The base URL the OpenAI SDK is given for a pairing. */
export const helperBaseUrl = (p: Pairing, host = p.addresses[0]!): string =>
  `https://${host.includes(":") ? `[${host}]` : host}:${p.port}/v1`;
