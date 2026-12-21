/**
 * The pairing code the helper shows and an adult types on the handheld: 8 characters of
 * Crockford base32 (40 bits), shown in two groups of four. Typing is forgiving: case, spaces,
 * dashes, and the letters people mix up with digits (O for 0, I and L for 1) are all fine.
 */
import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 8;

/** A fresh random code, 8 characters. */
export function newCode(random: (n: number) => Uint8Array = randomBytes): string {
  const bytes = random(5);
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let out = "";
  for (let i = CODE_LENGTH - 1; i >= 0; i--) out += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return out;
}

/** The code as shown: "ABCD-EFGH". */
export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

/** What was typed, as the 8 characters it means, or null when it can't be a code. */
export function normalizeCode(typed: string): string | null {
  if (typeof typed !== "string" || typed.length > 32) return null;
  const s = typed
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/U/g, "V");
  if (s.length !== CODE_LENGTH) return null;
  for (const c of s) if (!ALPHABET.includes(c)) return null;
  return s;
}
