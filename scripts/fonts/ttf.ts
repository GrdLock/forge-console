/**
 * A small TrueType writer for Forge's own fonts (session 13d). Glyphs are straight-edged
 * polygons (no curves, no hinting), which is all a stencil or pixel face needs. The output is a
 * plain `glyf` font with the tables browsers ask for, the same bytes for the same input.
 */

export type Contour = readonly (readonly [number, number])[];

export interface Glyph {
  /** The characters this glyph draws (one glyph may serve several, as a and A). */
  readonly chars: string;
  readonly advance: number;
  readonly contours: readonly Contour[];
}

export interface FontSpec {
  readonly family: string;
  readonly unitsPerEm: number;
  readonly ascender: number;
  /** Below the baseline, negative. */
  readonly descender: number;
  readonly capHeight: number;
  readonly xHeight: number;
  readonly weight: number;
  readonly monospace?: boolean;
  readonly version: string;
  readonly copyright: string;
  readonly glyphs: readonly Glyph[];
}

/** Clockwise (TrueType's outer direction, y up), with repeated points dropped. */
export function clean(contour: Contour): [number, number][] {
  const pts: [number, number][] = [];
  for (const [x, y] of contour) {
    const p: [number, number] = [Math.round(x), Math.round(y)];
    const last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  while (pts.length > 1 && pts[0]![0] === pts.at(-1)![0] && pts[0]![1] === pts.at(-1)![1])
    pts.pop();
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[(i + 1) % pts.length]!;
    area += x1 * y2 - x2 * y1;
  }
  return area > 0 ? pts.reverse() : pts;
}

class Writer {
  private bytes: number[] = [];
  u8(v: number): this {
    this.bytes.push(v & 0xff);
    return this;
  }
  u16(v: number): this {
    return this.u8(v >> 8).u8(v);
  }
  i16(v: number): this {
    return this.u16(v < 0 ? v + 0x10000 : v);
  }
  u32(v: number): this {
    return this.u16(Math.floor(v / 0x10000) & 0xffff).u16(v & 0xffff);
  }
  tag(s: string): this {
    for (const c of s) this.u8(c.charCodeAt(0));
    return this;
  }
  raw(b: Uint8Array | readonly number[]): this {
    for (const v of b) this.bytes.push(v);
    return this;
  }
  pad4(): this {
    while (this.bytes.length % 4) this.bytes.push(0);
    return this;
  }
  get length(): number {
    return this.bytes.length;
  }
  done(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) {
    const v =
      ((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0);
    sum = (sum + (v >>> 0)) >>> 0;
  }
  return sum;
}

const log2floor = (n: number): number => Math.floor(Math.log2(n));

/** Builds the font file. */
export function buildTtf(spec: FontSpec): Uint8Array {
  const { unitsPerEm: em, ascender, descender } = spec;
  // glyph 0 is .notdef, an empty box
  const w = Math.round(em * 0.5);
  const notdef: Glyph = {
    chars: "",
    advance: w + Math.round(em * 0.1),
    contours: [
      [
        [50, 0],
        [50, spec.capHeight],
        [w, spec.capHeight],
        [w, 0],
      ],
      [
        [110, 60],
        [w - 60, 60],
        [w - 60, spec.capHeight - 60],
        [110, spec.capHeight - 60],
      ],
    ],
  };
  const glyphs = [notdef, ...spec.glyphs];
  const outlines = glyphs.map((g, i) =>
    // .notdef's inner box is a hole: keep its points as written (counter-clockwise)
    g.contours.map((c, j) =>
      i === 0 && j === 1 ? c.map(([x, y]) => [x, y] as [number, number]) : clean(c),
    ),
  );

  // glyf and loca
  const glyf = new Writer();
  const loca: number[] = [];
  const boxes: { xMin: number; yMin: number; xMax: number; yMax: number }[] = [];
  let maxPoints = 0;
  let maxContours = 0;
  for (const contours of outlines) {
    loca.push(glyf.length);
    const pts = contours.flat();
    if (!pts.length) {
      boxes.push({ xMin: 0, yMin: 0, xMax: 0, yMax: 0 });
      continue;
    }
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const box = {
      xMin: Math.min(...xs),
      yMin: Math.min(...ys),
      xMax: Math.max(...xs),
      yMax: Math.max(...ys),
    };
    boxes.push(box);
    maxPoints = Math.max(maxPoints, pts.length);
    maxContours = Math.max(maxContours, contours.length);
    glyf.i16(contours.length).i16(box.xMin).i16(box.yMin).i16(box.xMax).i16(box.yMax);
    let end = -1;
    for (const c of contours) glyf.u16((end += c.length));
    glyf.u16(0); // no instructions
    for (let i = 0; i < pts.length; i++) glyf.u8(0x01); // on curve, long x and y
    let px = 0;
    for (const [x] of pts) {
      glyf.i16(x - px);
      px = x;
    }
    let py = 0;
    for (const [, y] of pts) {
      glyf.i16(y - py);
      py = y;
    }
    glyf.pad4();
  }
  loca.push(glyf.length);

  const inked = boxes.filter((_, i) => outlines[i]!.length);
  const fontBox = {
    xMin: Math.min(...inked.map((b) => b.xMin)),
    yMin: Math.min(...inked.map((b) => b.yMin)),
    xMax: Math.max(...inked.map((b) => b.xMax)),
    yMax: Math.max(...inked.map((b) => b.yMax)),
  };
  const advances = glyphs.map((g) => Math.round(g.advance));

  const head = new Writer()
    .u32(0x00010000)
    .u32(0x00010000)
    .u32(0) // checkSumAdjustment, set at the end
    .u32(0x5f0f3cf5)
    .u16(0x000b)
    .u16(em)
    .u32(0)
    .u32(0xe3b3c000) // created and modified: a fixed date (2025), so the bytes never change
    .u32(0)
    .u32(0xe3b3c000)
    .i16(fontBox.xMin)
    .i16(fontBox.yMin)
    .i16(fontBox.xMax)
    .i16(fontBox.yMax)
    .u16(spec.weight >= 700 ? 1 : 0)
    .u16(8)
    .i16(2)
    .i16(1) // long loca
    .i16(0);

  const lsbs = boxes.map((b) => b.xMin);
  const rsbs = boxes.map((b, i) => advances[i]! - b.xMax);
  const inkedIdx = glyphs.map((_, i) => i).filter((i) => outlines[i]!.length);
  const hhea = new Writer()
    .u32(0x00010000)
    .i16(ascender)
    .i16(descender)
    .i16(0)
    .u16(Math.max(...advances))
    .i16(Math.min(...inkedIdx.map((i) => lsbs[i]!)))
    .i16(Math.min(...inkedIdx.map((i) => rsbs[i]!)))
    .i16(Math.max(...inkedIdx.map((i) => boxes[i]!.xMax)))
    .i16(1)
    .i16(0)
    .i16(0)
    .i16(0)
    .i16(0)
    .i16(0)
    .i16(0)
    .i16(0)
    .u16(glyphs.length);

  const hmtx = new Writer();
  glyphs.forEach((_, i) => hmtx.u16(advances[i]!).i16(lsbs[i]!));

  const maxp = new Writer()
    .u32(0x00010000)
    .u16(glyphs.length)
    .u16(maxPoints)
    .u16(maxContours)
    .u16(0)
    .u16(0)
    .u16(2)
    .u16(0)
    .u16(0)
    .u16(0)
    .u16(0)
    .u16(0)
    .u16(0)
    .u16(0)
    .u16(0);

  // cmap: one format 4 subtable, a segment per run of codes that map to consecutive glyphs
  const map = new Map<number, number>();
  glyphs.forEach((g, gid) => {
    for (const ch of g.chars) {
      const code = ch.codePointAt(0)!;
      if (code > 0xfffe) throw new Error(`only the BMP: ${ch}`);
      if (!map.has(code)) map.set(code, gid);
    }
  });
  const codes = [...map.keys()].sort((a, b) => a - b);
  const segs: { start: number; end: number; delta: number }[] = [];
  for (const c of codes) {
    const gid = map.get(c)!;
    const last = segs.at(-1);
    if (last && last.end === c - 1 && last.delta === gid - c) last.end = c;
    else segs.push({ start: c, end: c, delta: gid - c });
  }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segX2 = segs.length * 2;
  const searchRange = 2 * 2 ** log2floor(segs.length);
  const sub = new Writer()
    .u16(4)
    .u16(16 + segs.length * 8)
    .u16(0)
    .u16(segX2)
    .u16(searchRange)
    .u16(log2floor(segs.length))
    .u16(segX2 - searchRange);
  for (const s of segs) sub.u16(s.end);
  sub.u16(0);
  for (const s of segs) sub.u16(s.start);
  for (const s of segs) sub.u16((s.delta + 0x10000) & 0xffff);
  for (let i = 0; i < segs.length; i++) sub.u16(0); // no range offsets
  const subBytes = sub.done();
  const cmap = new Writer()
    .u16(0)
    .u16(2)
    .u16(0)
    .u16(3)
    .u32(20) // Unicode BMP
    .u16(3)
    .u16(1)
    .u32(20) // Windows Unicode BMP, the same subtable
    .raw(subBytes);

  const names: [number, string][] = [
    [0, spec.copyright],
    [1, spec.family],
    [2, "Regular"],
    [3, `${spec.family} ${spec.version}`],
    [4, spec.family],
    [5, `Version ${spec.version}`],
    [6, spec.family.replace(/[^A-Za-z0-9]/g, "")],
  ];
  const utf16 = (s: string): number[] =>
    [...s].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 0xff]);
  const nameData = names.map(([, s]) => utf16(s));
  const name = new Writer()
    .u16(0)
    .u16(names.length)
    .u16(6 + names.length * 12);
  let off = 0;
  names.forEach(([id], i) => {
    name.u16(3).u16(1).u16(0x409).u16(id).u16(nameData[i]!.length).u16(off);
    off += nameData[i]!.length;
  });
  for (const d of nameData) name.raw(d);

  const post = new Writer()
    .u32(0x00030000)
    .u32(0)
    .i16(-Math.round(em * 0.1))
    .i16(Math.round(em * 0.05))
    .u32(spec.monospace ? 1 : 0)
    .u32(0)
    .u32(0)
    .u32(0)
    .u32(0);

  const avg = Math.round(
    inkedIdx.reduce((s, i) => s + advances[i]!, 0) / Math.max(1, inkedIdx.length),
  );
  const os2 = new Writer()
    .u16(4)
    .i16(avg)
    .u16(spec.weight)
    .u16(5)
    .u16(0) // installable
    .i16(Math.round(em * 0.65))
    .i16(Math.round(em * 0.6))
    .i16(0)
    .i16(Math.round(em * 0.075))
    .i16(Math.round(em * 0.65))
    .i16(Math.round(em * 0.6))
    .i16(0)
    .i16(Math.round(em * 0.35))
    .i16(Math.round(em * 0.05))
    .i16(Math.round(em * 0.26))
    .i16(0)
    .raw(new Array(10).fill(0))
    .u32(0x80000003) // Basic Latin, Latin-1 Supplement, General Punctuation
    .u32(0)
    .u32(0)
    .u32(0)
    .tag("FRGE")
    .u16(0x00c0) // regular, use the typo metrics
    .u16(Math.min(codes[0] ?? 32, 0xffff))
    .u16(Math.min(codes.at(-1) ?? 32, 0xffff))
    .i16(ascender)
    .i16(descender)
    .i16(0)
    .u16(Math.max(ascender, fontBox.yMax))
    .u16(Math.max(-descender, -fontBox.yMin))
    .u32(1) // Latin 1
    .u32(0)
    .i16(spec.xHeight)
    .i16(spec.capHeight)
    .u16(0)
    .u16(32)
    .u16(0);

  const locaW = new Writer();
  for (const o of loca) locaW.u32(o);

  const tables: [string, Uint8Array][] = (
    [
      ["OS/2", os2.done()],
      ["cmap", cmap.done()],
      ["glyf", glyf.done()],
      ["head", head.done()],
      ["hhea", hhea.done()],
      ["hmtx", hmtx.done()],
      ["loca", locaW.done()],
      ["maxp", maxp.done()],
      ["name", name.done()],
      ["post", post.done()],
    ] as [string, Uint8Array][]
  ).sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const n = tables.length;
  const sr = 16 * 2 ** log2floor(n);
  const out = new Writer()
    .u32(0x00010000)
    .u16(n)
    .u16(sr)
    .u16(log2floor(n))
    .u16(n * 16 - sr);
  let offset = 12 + n * 16;
  const placed: number[] = [];
  for (const [tag, data] of tables) {
    out.tag(tag).u32(checksum(data)).u32(offset).u32(data.length);
    placed.push(offset);
    offset += Math.ceil(data.length / 4) * 4;
  }
  for (const [, data] of tables) out.raw(data).pad4();
  const font = out.done();
  // checkSumAdjustment in head
  const headAt = placed[tables.findIndex(([t]) => t === "head")]! + 8;
  const adj = (0xb1b0afba - checksum(font)) >>> 0;
  font[headAt] = adj >>> 24;
  font[headAt + 1] = (adj >>> 16) & 0xff;
  font[headAt + 2] = (adj >>> 8) & 0xff;
  font[headAt + 3] = adj & 0xff;
  return font;
}
