/**
 * The helper's own certificate: an ECDSA P-256 key and a self-signed X.509 certificate, made once
 * on first run. Nobody trusts it by a chain; the handheld trusts it only by its fingerprint,
 * learned while pairing. Node can read certificates but not make them, so the few DER structures
 * a self-signed certificate needs are written here (no dependency). Only the helper (and tests)
 * import this.
 */
import { X509Certificate, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { fingerprintOf } from "./pairing.ts";

export interface HelperCert {
  readonly cert: string;
  readonly key: string;
  readonly fingerprint: string;
}

const len = (n: number): Buffer => {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};
const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), len(body.length), body]);
};
const seq = (...p: Buffer[]) => tlv(0x30, ...p);
const oid = (dotted: string): Buffer => {
  const [a, b, ...rest] = dotted.split(".").map(Number);
  const out = [a! * 40 + b!];
  for (const n of rest) {
    const chunk: number[] = [];
    let v = n;
    do {
      chunk.unshift(v & 0x7f);
      v >>= 7;
    } while (v > 0);
    for (let i = 0; i < chunk.length - 1; i++) chunk[i]! |= 0x80;
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
};
const int = (bytes: Buffer): Buffer =>
  tlv(0x02, bytes[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, "utf8"));
const time = (d: Date): Buffer => {
  const iso = d.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  // UTCTime up to 2049, GeneralizedTime after (RFC 5280)
  return d.getUTCFullYear() < 2050
    ? tlv(0x17, Buffer.from(`${iso.slice(2)}Z`))
    : tlv(0x18, Buffer.from(`${iso}Z`));
};

const ECDSA_SHA256 = seq(oid("1.2.840.10045.4.3.2"));

export function makeCertSync(name = "Forge Home", years = 20): HelperCert {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const spki = publicKey.export({ type: "spki", format: "der" });
  const cn = seq(tlv(0x31, seq(oid("2.5.4.3"), utf8(name.slice(0, 60)))));
  const now = Date.now();
  const serial = randomBytes(12);
  serial[0]! &= 0x7f;
  const basic = seq(
    oid("2.5.29.19"),
    tlv(0x01, Buffer.from([0xff])),
    tlv(0x04, seq(tlv(0x01, Buffer.from([0xff])))),
  );
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))),
    int(serial),
    ECDSA_SHA256,
    cn,
    seq(
      time(new Date(now - 24 * 3600 * 1000)),
      time(new Date(now + years * 365 * 24 * 3600 * 1000)),
    ),
    cn,
    spki,
    tlv(0xa3, seq(basic)),
  );
  const signature = sign("sha256", tbs, { key: privateKey, dsaEncoding: "der" });
  const der = seq(tbs, ECDSA_SHA256, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const cert = new X509Certificate(der);
  return {
    cert: cert.toString(),
    key: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    fingerprint: fingerprintOf(cert.raw),
  };
}

export const makeCert = async (name?: string, years?: number): Promise<HelperCert> =>
  makeCertSync(name, years);
