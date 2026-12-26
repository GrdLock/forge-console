/**
 * What a file is, by what is in it (session 20). The name only breaks a tie and never overrules
 * the content. Where no console leaves a mark (PC Engine, headerless Master System and Super NES
 * dumps) the answer says so, and an adult confirms the console.
 */

/** Reads up to `length` bytes at `offset`; shorter at the end of the file. */
export type Read = (offset: number, length: number) => Promise<Uint8Array>;

export type Sniffed =
  /** One console, and the content proves it. `ext` is the name the file should have. */
  | { readonly kind: "rom"; readonly system: string; readonly ext: string }
  /** The content doesn't settle it: these consoles are possible. */
  | { readonly kind: "ambiguous"; readonly systems: readonly string[]; readonly ext: string }
  | { readonly kind: "bundle" }
  | { readonly kind: "zip" }
  | { readonly kind: "cue" }
  | { readonly kind: "unknown" };

const MB = 1024 * 1024;

/** The largest file each console's games come as; anything bigger is refused. */
export const ROM_CAPS: Readonly<Record<string, number>> = {
  nes: 4 * MB,
  snes: 8 * MB,
  gb: 8 * MB,
  gbc: 8 * MB,
  gba: 32 * MB,
  genesis: 16 * MB,
  mastersystem: 4 * MB,
  gamegear: 4 * MB,
  pce: 4 * MB,
  n64: 64 * MB,
  psx: 900 * MB,
  dreamcast: 1200 * MB,
  psp: 2048 * MB,
};

export const BUNDLE_CAP = 32 * MB;
export const ZIP_CAP = 2048 * MB;
export const CUE_CAP = 64 * 1024;

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

const at = (b: Uint8Array, offset: number, bytes: readonly number[]): boolean =>
  b.length >= offset + bytes.length && bytes.every((x, i) => b[offset + i] === x);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

const GB_LOGO = [0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b];
const GBA_LOGO = [0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21];

/** A Super NES header whose checksum and complement agree. */
async function snesAt(read: Read, header: number): Promise<boolean> {
  const b = await read(header, 0x20);
  if (b.length < 0x20) return false;
  const map = b[0x15]! >> 4;
  const complement = b[0x1c]! | (b[0x1d]! << 8);
  const sum = b[0x1e]! | (b[0x1f]! << 8);
  return (map === 2 || map === 3) && sum + complement === 0xffff;
}

/** Master System or Game Gear: the "TMR SEGA" header and its region code. */
async function segaEight(read: Read): Promise<"mastersystem" | "gamegear" | null> {
  for (const offset of [0x7ff0, 0x3ff0, 0x1ff0]) {
    const b = await read(offset, 16);
    if (!at(b, 0, ascii("TMR SEGA")) || b.length < 16) continue;
    return b[15]! >> 4 >= 5 ? "gamegear" : "mastersystem";
  }
  return null;
}

export async function sniff(name: string, size: number, read: Read): Promise<Sniffed> {
  const ext = extensionOf(name);
  const rom = (system: string, as: string): Sniffed => ({ kind: "rom", system, ext: as });
  const either = (systems: string[], as: string): Sniffed => ({
    kind: "ambiguous",
    systems,
    ext: as,
  });
  if (size <= 0) return { kind: "unknown" };
  const head = await read(0, 0x200);

  if (at(head, 0, [0x50, 0x4b, 0x03, 0x04]) || at(head, 0, [0x50, 0x4b, 0x05, 0x06]))
    return { kind: "zip" };
  if (at(head, 0, ascii("NES\x1a"))) return rom("nes", "nes");
  if (at(head, 0x104, GB_LOGO)) {
    const flag = head[0x143] ?? 0;
    // 0xC0 is colour only; 0x80 runs on both, so the name may say which shelf
    const colour = flag === 0xc0 || (flag === 0x80 && ext !== "gb");
    return colour ? rom("gbc", "gbc") : rom("gb", "gb");
  }
  if (at(head, 0x04, GBA_LOGO) && head[0xb2] === 0x96) return rom("gba", "gba");
  if (at(head, 0x100, ascii("SEGA")) || at(head, 0x101, ascii("SEGA")))
    return rom("genesis", ext === "gen" || ext === "bin" ? ext : "md");
  if (at(head, 8, [0xaa, 0xbb]) && size % 1024 === 512) return rom("genesis", "smd");
  if (at(head, 0, [0x80, 0x37, 0x12, 0x40])) return rom("n64", "z64");
  if (at(head, 0, [0x37, 0x80, 0x40, 0x12])) return rom("n64", "v64");
  if (at(head, 0, [0x40, 0x12, 0x37, 0x80])) return rom("n64", "n64");
  if (at(head, 0, ascii("MComprHD")))
    return either(ext === "gdi" ? ["dreamcast"] : ["psx", "dreamcast"], "chd");
  if (at(head, 0, [0x00, 0x50, 0x42, 0x50])) return either(["psx", "psp"], "pbp");
  if (at(head, 0, ascii("CISO"))) return rom("psp", "cso");
  if (size > 0x8006 && at(await read(0x8001, 5), 0, ascii("CD001"))) return rom("psp", "iso");

  const sega = await segaEight(read);
  if (sega) return rom(sega, sega === "gamegear" ? "gg" : "sms");

  const copier = size % 1024 === 512 ? 512 : 0;
  if ((await snesAt(read, 0x7fc0 + copier)) || (await snesAt(read, 0xffc0 + copier)))
    return rom("snes", ext === "smc" ? "smc" : "sfc");

  const first = head.findIndex((c) => c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d);
  if (size <= BUNDLE_CAP && first >= 0 && head[first] === 0x7b) return { kind: "bundle" };
  if (
    ext === "cue" &&
    size <= CUE_CAP &&
    new TextDecoder().decode(await read(0, size)).includes("FILE ")
  )
    return { kind: "cue" };

  // no proof exists for these: the name is all there is, and an adult confirms it
  const plain = size % 1024 === 0 || size % 1024 === 512;
  if (ext === "pce" && plain) return either(["pce"], "pce");
  if (ext === "sms" && plain) return either(["mastersystem"], "sms");
  if (ext === "gg" && plain) return either(["gamegear"], "gg");
  if ((ext === "sfc" || ext === "smc") && plain) return either(["snes"], ext);
  if (ext === "cdi") return either(["dreamcast"], "cdi");
  return { kind: "unknown" };
}
