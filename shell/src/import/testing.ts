/** Test files for importing: small real headers, and zips that can be made to lie. */
import { crc32, deflateRawSync } from "node:zlib";

const put = (b: Buffer, at: number, bytes: readonly number[] | string) =>
  Buffer.from(typeof bytes === "string" ? Buffer.from(bytes, "latin1") : bytes).copy(b, at);

export function nes(seed = 1, size = 32 * 1024): Buffer {
  const b = Buffer.alloc(size, seed);
  put(b, 0, "NES\x1a");
  return b;
}

export function gameBoy(flag = 0): Buffer {
  const b = Buffer.alloc(32 * 1024, 2);
  put(b, 0x104, [0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b]);
  b[0x143] = flag;
  return b;
}

export function gba(): Buffer {
  const b = Buffer.alloc(64 * 1024, 3);
  put(b, 0x04, [0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21]);
  b[0xb2] = 0x96;
  return b;
}

export function genesis(): Buffer {
  const b = Buffer.alloc(64 * 1024, 4);
  put(b, 0x100, "SEGA MEGA DRIVE ");
  return b;
}

export function snes(): Buffer {
  const b = Buffer.alloc(64 * 1024, 5);
  b[0x7fc0 + 0x15] = 0x20;
  b.writeUInt16LE(0x1234 ^ 0xffff, 0x7fc0 + 0x1c);
  b.writeUInt16LE(0x1234, 0x7fc0 + 0x1e);
  return b;
}

export function masterSystem(region = 4): Buffer {
  const b = Buffer.alloc(32 * 1024, 6);
  put(b, 0x7ff0, "TMR SEGA");
  b[0x7fff] = region << 4;
  return b;
}

export interface ZipFile {
  readonly name: string;
  readonly body?: Buffer;
  readonly store?: boolean;
  /** A Unix file mode, to make an entry a link. */
  readonly unixMode?: number;
  /** Lies for the central directory. */
  readonly size?: number;
  readonly crc?: number;
  readonly flags?: number;
}

export function makeZip(files: readonly ZipFile[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const f of files) {
    const body = f.body ?? Buffer.alloc(0);
    const data = f.store ? body : deflateRawSync(body);
    const name = Buffer.from(f.name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(f.unixMode === undefined ? 20 : (3 << 8) | 20, 4);
    c.writeUInt16LE(f.flags ?? 0, 8);
    c.writeUInt16LE(f.store ? 0 : 8, 10);
    c.writeUInt32LE(f.crc ?? crc32(body), 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(f.size ?? body.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(((f.unixMode ?? 0) << 16) >>> 0, 38);
    c.writeUInt32LE(at, 42);
    parts.push(local, name, data);
    central.push(c, name);
    at += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}
