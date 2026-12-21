/**
 * Installing Ollama when the PC has none (Windows): download the official installer from
 * Ollama's GitHub releases, check its SHA-256 against the release's own list and its Authenticode
 * signature (valid, signed by Ollama), then run it for this user, silently. Nothing runs unless
 * both checks pass. Every step is injected, so the checks are tested without downloading.
 */
import { createHash } from "node:crypto";

export const RELEASES = "https://github.com/ollama/ollama/releases/latest/download";
export const INSTALLER = "OllamaSetup.exe";

export interface InstallDeps {
  readonly fetchBytes: (
    url: string,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<Uint8Array>;
  readonly save: (bytes: Uint8Array) => Promise<string>;
  /** `Get-AuthenticodeSignature`: its Status and the signer's subject. */
  readonly signature: (path: string) => Promise<{ status: string; signer: string }>;
  readonly run: (path: string, args: readonly string[]) => Promise<number>;
}

export class InstallError extends Error {}

/** The installer's hash from the release's `sha256sum.txt`. */
export function expectedHash(list: string, file = INSTALLER): string | null {
  for (const line of list.split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-f]{64})\s+\*?\.?\/?(\S+)$/i);
    if (m && m[2] === file) return m[1]!.toLowerCase();
  }
  return null;
}

export async function installOllama(
  deps: InstallDeps,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const list = new TextDecoder().decode(await deps.fetchBytes(`${RELEASES}/sha256sum.txt`));
  const want = expectedHash(list);
  if (!want) throw new InstallError("Ollama's release has no checksum for the installer");
  const bytes = await deps.fetchBytes(`${RELEASES}/${INSTALLER}`, onProgress);
  const got = createHash("sha256").update(bytes).digest("hex");
  if (got !== want) throw new InstallError("the installer's checksum doesn't match Ollama's");
  const path = await deps.save(bytes);
  const sig = await deps.signature(path);
  if (sig.status !== "Valid" || !/\bOllama\b/i.test(sig.signer))
    throw new InstallError("the installer isn't signed by Ollama");
  const code = await deps.run(path, ["/VERYSILENT", "/NORESTART", "/SUPPRESSMSGBOXES"]);
  if (code !== 0) throw new InstallError(`the installer stopped (code ${code})`);
}
