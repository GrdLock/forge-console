/**
 * What the handheld and the Forge Home helper say to each other (session 19). Plain JSON, checked
 * on arrival by both sides; anything else is refused. The device only ever fetches: discovery is
 * a broadcast it sends and replies to its own short-lived port, and everything after that is a
 * request it makes over TLS to a certificate it pinned while pairing.
 */

export const HELPER_TCP_PORT = 47630;
export const HELPER_UDP_PORT = 47631;

/** Size caps: control messages, a chat request (the device's prompt), a chat answer. */
export const MAX_CONTROL_BYTES = 16 * 1024;
export const MAX_CHAT_REQUEST_BYTES = 2 * 1024 * 1024;
export const MAX_CHAT_ANSWER_BYTES = 4 * 1024 * 1024;
export const MAX_DATAGRAM_BYTES = 512;

export const PATHS = {
  status: "/v1/status",
  hello: "/v1/pair/hello",
  confirm: "/v1/pair/confirm",
  chat: "/v1/chat/completions",
  /** Session 20: the files an adult put on the PC for the handheld to fetch. */
  files: "/v1/files",
} as const;

/** The most of a file one request may carry, the most files listed, and that list's size. */
export const MAX_PIECE_BYTES = 1024 * 1024;
export const MAX_OFFERED_FILES = 200;
export const MAX_LIST_BYTES = 128 * 1024;
export const MAX_OFFERED_SIZE = 2 * 1024 * 1024 * 1024;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const hex = (v: unknown, min: number, max: number): v is string =>
  typeof v === "string" && v.length >= min && v.length <= max && /^[0-9a-f]+$/.test(v);
/** A short name a person reads: printable, no control characters. */
const label = (v: unknown, max = 40): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= max &&
  ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const port = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v < 65536;

// ---- discovery ----

export interface DiscoveryQuery {
  readonly forge: "home?";
  readonly v: 1;
  readonly nonce: string;
}

export interface DiscoveryReply {
  readonly forge: "home";
  readonly v: 1;
  readonly nonce: string;
  readonly id: string;
  readonly name: string;
  readonly port: number;
}

export function parseQuery(bytes: Uint8Array): DiscoveryQuery | null {
  if (bytes.byteLength > MAX_DATAGRAM_BYTES) return null;
  try {
    const v: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
    if (!isRecord(v) || v.forge !== "home?" || v.v !== 1 || !hex(v.nonce, 16, 64)) return null;
    return { forge: "home?", v: 1, nonce: v.nonce };
  } catch {
    return null;
  }
}

export function parseReply(bytes: Uint8Array, nonce: string): DiscoveryReply | null {
  if (bytes.byteLength > MAX_DATAGRAM_BYTES) return null;
  try {
    const v: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
    if (!isRecord(v) || v.forge !== "home" || v.v !== 1 || v.nonce !== nonce) return null;
    if (!hex(v.id, 16, 64) || !label(v.name) || !port(v.port)) return null;
    return { forge: "home", v: 1, nonce, id: v.id, name: v.name, port: v.port };
  } catch {
    return null;
  }
}

// ---- pairing ----

export interface HelloRequest {
  readonly deviceNonce: string;
  /** What the helper lists the handheld as ("Forge handheld"); never a person's name. */
  readonly deviceName: string;
}

export interface HelloAnswer {
  readonly pairing: string;
  readonly helperNonce: string;
  readonly helperId: string;
  readonly helperName: string;
  readonly fingerprint: string;
  readonly proof: string;
}

export interface ConfirmRequest {
  readonly pairing: string;
  readonly confirm: string;
}

export interface ConfirmAnswer {
  readonly token: string;
}

export function parseHello(v: unknown): HelloRequest | null {
  if (!isRecord(v) || !hex(v.deviceNonce, 32, 64) || !label(v.deviceName)) return null;
  return { deviceNonce: v.deviceNonce, deviceName: v.deviceName };
}

export function parseHelloAnswer(v: unknown): HelloAnswer | null {
  if (!isRecord(v)) return null;
  const { pairing, helperNonce, helperId, helperName, fingerprint, proof } = v;
  if (!hex(pairing, 16, 64) || !hex(helperNonce, 32, 64) || !hex(helperId, 16, 64)) return null;
  if (!label(helperName) || !hex(fingerprint, 64, 64) || !hex(proof, 64, 64)) return null;
  return { pairing, helperNonce, helperId, helperName, fingerprint, proof };
}

export function parseConfirm(v: unknown): ConfirmRequest | null {
  if (!isRecord(v) || !hex(v.pairing, 16, 64) || !hex(v.confirm, 64, 64)) return null;
  return { pairing: v.pairing, confirm: v.confirm };
}

export function parseConfirmAnswer(v: unknown): ConfirmAnswer | null {
  if (!isRecord(v) || !hex(v.token, 64, 64)) return null;
  return { token: v.token };
}

// ---- status ----

export type HelperState = "ready" | "busy" | "no-model" | "starting" | "no-ollama";

export interface ServedModel {
  /** The id a chat request names (the helper's derived model, e.g. "forge/qwen3.5-9b"). */
  readonly id: string;
  /** The model it is made from, for an adult's screen ("qwen3.5:9b"). */
  readonly base: string;
  readonly vision: boolean;
  readonly tools: boolean;
  readonly thinking: boolean;
  readonly context: number;
}

export interface HelperStatus {
  readonly v: 1;
  readonly id: string;
  readonly name: string;
  readonly state: HelperState;
  /** The model the helper serves now, when one is chosen and ready. */
  readonly model?: ServedModel;
  /** Requests waiting behind the one running. */
  readonly queue: number;
}

const STATES: readonly HelperState[] = ["ready", "busy", "no-model", "starting", "no-ollama"];

function parseModel(v: unknown): ServedModel | null {
  if (!isRecord(v) || !label(v.id, 80) || !label(v.base, 80)) return null;
  if (typeof v.vision !== "boolean" || typeof v.tools !== "boolean") return null;
  if (typeof v.thinking !== "boolean") return null;
  if (typeof v.context !== "number" || !Number.isInteger(v.context) || v.context <= 0) return null;
  return {
    id: v.id,
    base: v.base,
    vision: v.vision,
    tools: v.tools,
    thinking: v.thinking,
    context: v.context,
  };
}

export function parseStatus(v: unknown): HelperStatus | null {
  if (!isRecord(v) || v.v !== 1 || !hex(v.id, 16, 64) || !label(v.name)) return null;
  if (!STATES.includes(v.state as HelperState)) return null;
  if (typeof v.queue !== "number" || !Number.isInteger(v.queue) || v.queue < 0) return null;
  const model = v.model === undefined ? undefined : parseModel(v.model);
  if (model === null) return null;
  return {
    v: 1,
    id: v.id,
    name: v.name,
    state: v.state as HelperState,
    ...(model ? { model } : {}),
    queue: v.queue,
  };
}

// ---- offered files (session 20) ----

export interface OfferedFile {
  /** Random; the only thing the handheld ever sends back to name a file. */
  readonly id: string;
  /** The file's name, never a path. */
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

export const isOfferId = (v: unknown): v is string => hex(v, 32, 32);

export function parseFileList(v: unknown): OfferedFile[] | null {
  if (!isRecord(v) || v.v !== 1 || !Array.isArray(v.files)) return null;
  if (v.files.length > MAX_OFFERED_FILES) return null;
  const out: OfferedFile[] = [];
  for (const f of v.files) {
    if (!isRecord(f) || !isOfferId(f.id) || !label(f.name, 160) || !hex(f.sha256, 64, 64))
      return null;
    const size = f.size;
    if (typeof size !== "number" || !Number.isInteger(size)) return null;
    if (size <= 0 || size > MAX_OFFERED_SIZE || /[/\\]/.test(f.name)) return null;
    out.push({ id: f.id, name: f.name, size, sha256: f.sha256 });
  }
  return out;
}

// ---- the pairing the device keeps (in the guard) ----

export interface Pairing {
  readonly helperId: string;
  readonly name: string;
  /** Where it was last found, newest first. */
  readonly addresses: readonly string[];
  readonly port: number;
  readonly fingerprint: string;
  /** The helper's certificate (PEM), pinned. */
  readonly cert: string;
  readonly token: string;
  readonly pairedAt: number;
}

const address = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 64 && /^[0-9a-zA-Z.:\-[\]%]+$/.test(v);

export function parsePairing(v: unknown): Pairing | null {
  if (!isRecord(v) || !hex(v.helperId, 16, 64) || !label(v.name) || !port(v.port)) return null;
  if (!Array.isArray(v.addresses) || v.addresses.length === 0 || v.addresses.length > 4)
    return null;
  if (!v.addresses.every(address)) return null;
  if (!hex(v.fingerprint, 64, 64) || !hex(v.token, 64, 64)) return null;
  if (typeof v.cert !== "string" || v.cert.length > 8192 || !v.cert.includes("BEGIN CERTIFICATE"))
    return null;
  if (typeof v.pairedAt !== "number" || !Number.isFinite(v.pairedAt)) return null;
  return {
    helperId: v.helperId,
    name: v.name,
    addresses: [...v.addresses],
    port: v.port,
    fingerprint: v.fingerprint,
    cert: v.cert,
    token: v.token,
    pairedAt: v.pairedAt,
  };
}

/** What an adult's screen may show of a pairing: never the token, the key or the certificate. */
export interface PairingView {
  readonly name: string;
  readonly address: string;
  readonly pairedAt: number;
}

export const viewPairing = (p: Pairing): PairingView => ({
  name: p.name,
  address: `${p.addresses[0]}:${p.port}`,
  pairedAt: p.pairedAt,
});
