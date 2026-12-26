/**
 * What the helper keeps (one JSON file in its data folder): its id and name, its certificate and
 * key, the handhelds paired with it (a name and a token hash each, nothing more) and the model it
 * serves. No prompts, no games, nothing about who asked: a kid's request is never stored here.
 * The key is kept through `protect`/`unprotect` (Electron's safeStorage in the app).
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname } from "node:path";
import type { PairedDevice } from "@forge/home-link";
import { makeCertSync } from "@forge/home-link/cert";
import type { StoredOffer } from "./offers.ts";

export interface HelperData {
  readonly id: string;
  readonly name: string;
  readonly cert: string;
  readonly fingerprint: string;
  /** The private key, protected. */
  readonly key: string;
  readonly devices: readonly PairedDevice[];
  /** Files waiting for a handheld to fetch (session 20). */
  readonly offers: readonly StoredOffer[];
  /** The model chosen to serve ("qwen3.5:9b"), once chosen. */
  readonly model?: string;
  /** The user asked for this PC's CPU work to be kept gentle (default on). */
  readonly gentle: boolean;
}

export interface Store {
  get(): HelperData;
  key(): string;
  update(change: (d: HelperData) => HelperData): HelperData;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A short readable name from the computer's name: "DESKTOP-K4" stays, empty becomes "Home PC". */
export const defaultName = (host = os.hostname()): string =>
  host
    .replace(/[^\w .-]/g, "")
    .slice(0, 40)
    .trim() || "Home PC";

function parse(v: unknown): HelperData | null {
  if (!isRecord(v)) return null;
  const { id, name, cert, fingerprint, key, devices, model, gentle } = v;
  if (typeof id !== "string" || !/^[0-9a-f]{16,64}$/.test(id)) return null;
  if (typeof name !== "string" || typeof cert !== "string" || typeof key !== "string") return null;
  if (typeof fingerprint !== "string" || !Array.isArray(devices)) return null;
  const ds = devices.filter(
    (d): d is PairedDevice =>
      isRecord(d) &&
      typeof d.id === "string" &&
      typeof d.name === "string" &&
      typeof d.tokenHash === "string" &&
      typeof d.pairedAt === "number",
  );
  const offers = (Array.isArray(v.offers) ? v.offers : []).filter(
    (o): o is StoredOffer =>
      isRecord(o) &&
      typeof o.id === "string" &&
      /^[0-9a-f]{32}$/.test(o.id) &&
      typeof o.name === "string" &&
      typeof o.path === "string" &&
      typeof o.size === "number" &&
      typeof o.mtimeMs === "number" &&
      typeof o.sha256 === "string",
  );
  return {
    offers,
    id,
    name,
    cert,
    fingerprint,
    key,
    devices: ds.map((d) => ({
      id: d.id,
      name: d.name,
      tokenHash: d.tokenHash,
      pairedAt: d.pairedAt,
    })),
    ...(typeof model === "string" ? { model } : {}),
    gentle: gentle !== false,
  };
}

export function fileStore(
  path: string,
  crypto: { protect(s: string): string; unprotect(s: string): string } = {
    protect: (s) => s,
    unprotect: (s) => s,
  },
): Store {
  let data: HelperData | null = null;
  try {
    data = parse(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    data = null;
  }
  const save = (d: HelperData) => {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 });
    renameSync(tmp, path);
  };
  if (!data) {
    const c = makeCertSync("Forge Home");
    data = {
      id: randomBytes(8).toString("hex"),
      name: defaultName(),
      cert: c.cert,
      fingerprint: c.fingerprint,
      key: crypto.protect(c.key),
      devices: [],
      offers: [],
      gentle: true,
    };
    save(data);
  }
  return {
    get: () => data!,
    key() {
      try {
        return crypto.unprotect(data!.key);
      } catch {
        // the key can't be read back (another Windows user, a reset store): a new identity,
        // and every handheld pairs again
        const c = makeCertSync("Forge Home");
        data = {
          ...data!,
          cert: c.cert,
          fingerprint: c.fingerprint,
          key: crypto.protect(c.key),
          devices: [],
        };
        save(data);
        return c.key;
      }
    },
    update(change) {
      data = change(data!);
      save(data);
      return data;
    },
  };
}
