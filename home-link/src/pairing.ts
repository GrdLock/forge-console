/**
 * The pairing proof (docs/plans/session-19.md, 3.2). The helper proves it knows the code shown on
 * its screen, over the fingerprint of the certificate it is really serving; the device proves the
 * same back. The key is stretched (PBKDF2), so a code relayed by someone in the middle can't be
 * guessed offline before it dies (one use, 10 minutes, any wrong confirm).
 */
import { createHash, createHmac, pbkdf2, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const pbkdf2Async = promisify(pbkdf2);

export const PAIR_VERSION = "forge-home/1";
/** Rounds of PBKDF2-SHA256 on the code. Tests may pass fewer. */
export const PAIR_ROUNDS = 300_000;

export interface Transcript {
  readonly deviceNonce: string;
  readonly helperNonce: string;
  readonly helperId: string;
  /** SHA-256 of the helper certificate's DER, lower-case hex. */
  readonly fingerprint: string;
}

/** The key both sides work out from the code and the two nonces. */
export async function pairKey(
  code: string,
  t: Pick<Transcript, "deviceNonce" | "helperNonce">,
  rounds = PAIR_ROUNDS,
): Promise<Buffer> {
  return pbkdf2Async(code, `${t.deviceNonce}.${t.helperNonce}`, rounds, 32, "sha256");
}

const mac = (key: Buffer, who: "helper" | "device", t: Transcript): string =>
  createHmac("sha256", key)
    .update([PAIR_VERSION, who, t.deviceNonce, t.helperNonce, t.helperId, t.fingerprint].join("\n"))
    .digest("hex");

export const helperProof = (key: Buffer, t: Transcript): string => mac(key, "helper", t);
export const deviceConfirm = (key: Buffer, t: Transcript): string => mac(key, "device", t);

/** Compares two hex MACs in constant time. */
export function sameMac(a: unknown, b: string): boolean {
  if (typeof a !== "string" || a.length !== b.length || !/^[0-9a-f]+$/.test(a)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** SHA-256 of a certificate's DER bytes, lower-case hex. */
export const fingerprintOf = (der: Uint8Array): string =>
  createHash("sha256").update(der).digest("hex");

/** SHA-256 of a device token, as the helper keeps it. */
export const tokenHash = (token: string): string =>
  createHash("sha256").update(token).digest("hex");
