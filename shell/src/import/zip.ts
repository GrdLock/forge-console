/**
 * A small, strict zip reader (session 20). It reads the central directory, refuses the whole
 * archive when anything in it is odd (a path that climbs or is absolute, a link, overlapping or
 * encrypted entries, zip64, sizes that don't add up) and unpacks one entry at a time, never
 * writing more than the entry declared. An entry's path is never used as a destination: callers
 * take only its last name.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { once } from "node:events";
import { open } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32, createInflateRaw } from "node:zlib";

export const ZIP_LIMITS = {
  entries: 200,
  unpackedBytes: 2 * 1024 * 1024 * 1024,
  /** Above this size an entry may not be more than `ratio` times its packed size. */
  ratioAbove: 1024 * 1024,
  ratio: 100,
} as const;

export class ZipError extends Error {}

export interface ZipEntry {
  /** The path as written, already checked to be relative and harmless. */
  readonly path: string;
  /** Its last part. */
  readonly name: string;
  readonly size: number;
  readonly crc: number;
  readonly method: 0 | 8;
  /** Where the packed bytes start and how many there are. */
  readonly start: number;
  readonly packed: number;
}

const bad = (why: string): never => {
  throw new ZipError(why);
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function safePath(path: string): void {
  // control characters (NUL too) and backslashes have no place in a path
  if ([...path].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
    bad("it has a file with a strange name");
  if (path.includes("\\") || path.startsWith("/") || /^[a-zA-Z]:/.test(path))
    bad("it has a file with an absolute path");
  if (path.split("/").includes("..")) bad("it has a file that would land outside its folder");
}

export async function readZip(file: string): Promise<ZipEntry[]> {
  const handle = await open(file, "r");
  try {
    const size = (await handle.stat()).size;
    const read = async (at: number, length: number): Promise<Buffer> => {
      const b = Buffer.alloc(length);
      const { bytesRead } = await handle.read(b, 0, length, at);
      if (bytesRead !== length) bad("it is cut short");
      return b;
    };
    if (size < 22) bad("it is not a zip file");
    const tailLength = Math.min(size, 22 + 0xffff);
    const tail = await read(size - tailLength, tailLength);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--)
      if (tail.readUInt32LE(i) === EOCD && i + 22 + tail.readUInt16LE(i + 20) === tail.length) {
        end = i;
        break;
      }
    if (end < 0) bad("it is not a whole zip file");
    const disk = tail.readUInt16LE(end + 4);
    const cdDisk = tail.readUInt16LE(end + 6);
    const count = tail.readUInt16LE(end + 10);
    const cdSize = tail.readUInt32LE(end + 12);
    const cdAt = tail.readUInt32LE(end + 16);
    if (disk !== 0 || cdDisk !== 0 || tail.readUInt16LE(end + 8) !== count)
      bad("it is split over several files");
    if (count === 0xffff || cdSize === 0xffffffff || cdAt === 0xffffffff)
      bad("this kind of big zip isn't supported");
    if (count > ZIP_LIMITS.entries) bad("it has too many files in it");
    if (cdAt + cdSize > size || cdSize > count * 1024 + 1024) bad("it is damaged");
    const cd = await read(cdAt, cdSize);

    const entries: ZipEntry[] = [];
    const spans: [number, number][] = [];
    let at = 0;
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (at + 46 > cd.length || cd.readUInt32LE(at) !== CENTRAL) bad("it is damaged");
      const madeBy = cd.readUInt16LE(at + 4);
      const flags = cd.readUInt16LE(at + 8);
      const method = cd.readUInt16LE(at + 10);
      const crc = cd.readUInt32LE(at + 16);
      const packed = cd.readUInt32LE(at + 20);
      const unpacked = cd.readUInt32LE(at + 24);
      const nameLength = cd.readUInt16LE(at + 28);
      const extra = cd.readUInt16LE(at + 30);
      const comment = cd.readUInt16LE(at + 32);
      const attributes = cd.readUInt32LE(at + 38);
      const localAt = cd.readUInt32LE(at + 42);
      const path = cd.subarray(at + 46, at + 46 + nameLength).toString("utf8");
      at += 46 + nameLength + extra + comment;

      if (flags & 0x41) bad("it is protected with a password");
      if (packed === 0xffffffff || unpacked === 0xffffffff || localAt === 0xffffffff)
        bad("this kind of big zip isn't supported");
      safePath(path);
      // made on Unix: the top bits are the file's mode, and only plain files and folders will do
      if (madeBy >> 8 === 3) {
        const type = (attributes >>> 16) & 0o170000;
        if (type !== 0 && type !== 0o100000 && type !== 0o040000) bad("it has a link in it");
      }

      const local = await read(localAt, 30);
      if (local.readUInt32LE(0) !== LOCAL) bad("it is damaged");
      const start = localAt + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      if (start + packed > cdAt) bad("it is damaged");
      spans.push([localAt, start + packed]);

      if (path.endsWith("/")) continue;
      if (method !== 0 && method !== 8) bad("it is packed in a way Forge can't read");
      if (method === 0 && packed !== unpacked) bad("its sizes don't add up");
      if (unpacked > ZIP_LIMITS.ratioAbove && unpacked > packed * ZIP_LIMITS.ratio)
        bad("it unpacks to far more than its size");
      total += unpacked;
      if (total > ZIP_LIMITS.unpackedBytes) bad("it unpacks to too much");
      entries.push({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        size: unpacked,
        crc,
        method: method as 0 | 8,
        start,
        packed,
      });
    }
    spans.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i++)
      if (spans[i]![0] < spans[i - 1]![1]) bad("its files overlap");
    return entries;
  } finally {
    await handle.close();
  }
}

/** Unpacks one entry into `target` (which must not exist), checking its size and CRC. */
export async function extractEntry(
  file: string,
  entry: ZipEntry,
  target: string,
  signal?: AbortSignal,
): Promise<void> {
  let written = 0;
  let crc = 0;
  const check = new Transform({
    transform(chunk: Buffer, _enc, done) {
      written += chunk.length;
      if (written > entry.size) return done(new ZipError("its sizes don't add up"));
      crc = crc32(chunk, crc);
      done(null, chunk);
    },
  });
  const out = createWriteStream(target, { flags: "wx", mode: 0o600, flush: true });
  const source =
    entry.packed === 0
      ? null
      : createReadStream(file, { start: entry.start, end: entry.start + entry.packed - 1 });
  if (!source) {
    out.end();
    await once(out, "close");
  } else if (entry.method === 8) {
    await pipeline(source, createInflateRaw(), check, out, { ...(signal ? { signal } : {}) });
  } else await pipeline(source, check, out, { ...(signal ? { signal } : {}) });
  if (written !== entry.size) throw new ZipError("its sizes don't add up");
  if (crc >>> 0 !== entry.crc) throw new ZipError("it is damaged");
}
