/**
 * A small QR code encoder (ISO/IEC 18004): byte mode, error level L, versions 1 to 25, which is
 * more than a sign-in address needs. A screen is read at close range and undamaged, so the lowest
 * level keeps the squares biggest. Pure code, no page: `qrMatrix` gives the dark squares.
 */

/** Error-correction bytes per block and number of blocks at level L, by version. */
const EC_PER_BLOCK = [
  7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26,
];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12];

/** How many bytes of data and error correction a version holds in all. */
function codewords(version: number): number {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (version >= 7) bits -= 36;
  }
  return Math.floor(bits / 8);
}

/** Multiply in GF(256) with the QR polynomial. */
function mul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

/** The Reed-Solomon bytes for one block. */
export function errorBytes(data: readonly number[], count: number): number[] {
  // the generator polynomial: the product of (x - 2^i)
  const divisor = new Array<number>(count).fill(0);
  divisor[count - 1] = 1;
  let root = 1;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) divisor[j] = mul(divisor[j]!, root) ^ (divisor[j + 1] ?? 0);
    root = mul(root, 2);
  }
  const rest = new Array<number>(count).fill(0);
  for (const b of data) {
    const factor = b ^ rest.shift()!;
    rest.push(0);
    divisor.forEach((d, i) => (rest[i] = rest[i]! ^ mul(d, factor)));
  }
  return rest;
}

function pickVersion(length: number): number {
  for (let v = 1; v <= BLOCKS.length; v++) {
    const data = codewords(v) - EC_PER_BLOCK[v - 1]! * BLOCKS[v - 1]!;
    const header = 4 + (v < 10 ? 8 : 16);
    if (header + length * 8 <= data * 8) return v;
  }
  throw new Error("too long for a QR code");
}

/** Data and error bytes of every block, interleaved as they are drawn. */
function encode(bytes: Uint8Array, version: number): number[] {
  const blocks = BLOCKS[version - 1]!;
  const ec = EC_PER_BLOCK[version - 1]!;
  const total = codewords(version);
  const space = total - ec * blocks;
  const bits: number[] = [];
  const put = (value: number, width: number) => {
    for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, space * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8)
    data.push(bits.slice(i, i + 8).reduce((n, bit) => (n << 1) | bit, 0));
  for (let pad = 0; data.length < space; pad++) data.push(pad % 2 ? 0x11 : 0xec);

  const short = Math.floor(total / blocks) - ec;
  const longBlocks = total % blocks;
  const parts: { data: number[]; ec: number[] }[] = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    const length = short + (i >= blocks - longBlocks ? 1 : 0);
    const part = data.slice(at, at + length);
    at += length;
    parts.push({ data: part, ec: errorBytes(part, ec) });
  }
  const out: number[] = [];
  for (let i = 0; i <= short; i++)
    for (const p of parts) if (i < p.data.length) out.push(p.data[i]!);
  for (let i = 0; i < ec; i++) for (const p of parts) out.push(p.ec[i]!);
  return out;
}

function alignments(version: number): number[] {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let at = version * 4 + 10; out.length < n; at -= step) out.splice(1, 0, at);
  return out;
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How hard a pattern is to scan: the standard's four rules. */
function penalty(dark: readonly boolean[][]): number {
  const size = dark.length;
  let score = 0;
  let count = 0;
  const lines = [...dark, ...dark.map((_, x) => dark.map((row) => row[x]!))];
  for (const line of lines) {
    for (let i = 0, run = 1; i < size; i++) {
      if (i + 1 < size && line[i + 1] === line[i]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map((d) => (d ? "1" : "0")).join("");
    for (let at = 0; at + 11 <= size; at++) {
      const window = text.slice(at, at + 11);
      if (window === "10111010000" || window === "00001011101") score += 40;
    }
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = dark[y]![x]!;
      if (d) count++;
      if (
        x + 1 < size &&
        y + 1 < size &&
        d === dark[y]![x + 1] &&
        d === dark[y + 1]![x] &&
        d === dark[y + 1]![x + 1]
      )
        score += 3;
    }
  return score + Math.floor(Math.abs((count * 20) / (size * size) - 10)) * 10;
}

/** The squares of a QR code for `text`: rows of true (dark) and false, without the quiet edge. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  const size = version * 4 + 17;
  const grid = () => Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const dark = grid();
  const fixed = grid();
  const set = (x: number, y: number, value: boolean) => {
    dark[y]![x] = value;
    fixed[y]![x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const)
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, ring !== 2 && ring !== 4);
      }
  const at = alignments(version);
  for (const [i, cy] of at.entries())
    for (const [j, cx] of at.entries()) {
      // not on the three corner squares
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === at.length - 1) ||
        (i === at.length - 1 && j === 0)
      )
        continue;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const value = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, value);
      set(b, a, value);
    }
  }
  const format = (mask: number) => {
    // level L is 01
    const data = (0b01 << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);

  const stream = encode(bytes, version);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - step : step;
        if (fixed[y]![x]) continue;
        if (i < stream.length * 8) dark[y]![x] = ((stream[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
  }

  const flip = (mask: number) => {
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if (!fixed[y]![x] && MASKS[mask]!(x, y)) dark[y]![x] = !dark[y]![x];
  };
  let best = 0;
  let low = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    format(mask);
    const score = penalty(dark);
    if (score < low) [best, low] = [mask, score];
    flip(mask);
  }
  flip(best);
  format(best);
  return dark;
}
