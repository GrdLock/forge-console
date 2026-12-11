/** SHA-256 through Web Crypto (browsers, workers and Node 24), and a stable JSON form to hash. */
interface WebEnv {
  TextEncoder: new () => { encode(s: string): Uint8Array };
  crypto: { subtle: { digest(alg: string, data: Uint8Array): Promise<ArrayBuffer> } };
}
const env = globalThis as unknown as WebEnv;

/** Length of a string as UTF-8. */
export const utf8Bytes = (text: string): number => new env.TextEncoder().encode(text).length;

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new env.TextEncoder().encode(text);
  const digest = await env.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** JSON with object keys sorted, so the same data always hashes the same. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      );
    }
    return v;
  });
}
