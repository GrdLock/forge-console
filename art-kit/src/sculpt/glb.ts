/**
 * Writes a solid as a binary glTF: one mesh, its bones, one painted texture inside the file, and
 * its clips. Names are fixed words, nothing else is written, and the same solid always gives the
 * same bytes.
 */
import { type Deflate, encodePng } from "../picture.ts";
import { fewerColours } from "../render/reduce.ts";
import { SURFACE_GROUPS, type Solid, type SurfaceGroup } from "./build.ts";
import { sub } from "./vec.ts";

type Numbers = Float32Array | Uint32Array | Uint16Array | Uint8Array;
const VERTICES = 34962;
const INDICES = 34963;
const typeOf = (a: Numbers) =>
  a instanceof Float32Array
    ? 5126
    : a instanceof Uint32Array
      ? 5125
      : a instanceof Uint16Array
        ? 5123
        : 5121;

const painted = (metallicFactor: number, roughnessFactor: number) => ({
  pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor, roughnessFactor },
});
const materials = (line: string): Readonly<Record<SurfaceGroup, object>> => ({
  matte: painted(0, 0.88),
  shiny: painted(0.35, 0.34),
  glow: { ...painted(0, 1), emissiveTexture: { index: 0 }, emissiveFactor: [1, 1, 1] },
  tint: painted(0.05, 0.6),
  tint2: painted(0.05, 0.6),
  line: {
    pbrMetallicRoughness: {
      baseColorFactor: [
        ...[1, 3, 5].map((i) => (parseInt(line.slice(i, i + 2), 16) / 255) ** 2.2),
        1,
      ],
      metallicFactor: 0,
      roughnessFactor: 1,
    },
    extensions: { KHR_materials_unlit: {} },
  },
});

export function writeGlb(
  s: Solid,
  deflate: Deflate,
  look: { readonly pixel?: boolean; readonly line: string },
): Uint8Array {
  const chunks: Uint8Array[] = [];
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  let at = 0;
  const view = (b: Uint8Array, target?: number): number => {
    bufferViews.push({
      buffer: 0,
      byteOffset: at,
      byteLength: b.length,
      ...(target ? { target } : {}),
    });
    const pad = (4 - (b.length % 4)) % 4;
    chunks.push(b, new Uint8Array(pad));
    at += b.length + pad;
    return bufferViews.length - 1;
  };
  const accessor = (a: Numbers, type: string, n: number, o: object = {}, target?: number) => {
    accessors.push({
      bufferView: view(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), target),
      componentType: typeOf(a),
      count: a.length / n,
      type,
      ...o,
    });
    return accessors.length - 1;
  };
  const edge = (pick: (a: number, b: number) => number, from: number) =>
    [0, 1, 2].map((i) => s.pos.reduce((m, v, k) => (k % 3 === i ? pick(m, v) : m), from));
  const moves = s.clips.length > 0;
  const box = { min: edge(Math.min, Infinity), max: edge(Math.max, -Infinity) };
  const attributes = {
    POSITION: accessor(s.pos, "VEC3", 3, box, VERTICES),
    NORMAL: accessor(s.nor, "VEC3", 3, {}, VERTICES),
    TEXCOORD_0: accessor(s.uv, "VEC2", 2, {}, VERTICES),
    ...(moves
      ? {
          JOINTS_0: accessor(s.joints, "VEC4", 4, {}, VERTICES),
          WEIGHTS_0: accessor(s.weights, "VEC4", 4, { normalized: true }, VERTICES),
        }
      : {}),
  };
  const groups = SURFACE_GROUPS.filter((g) => s.index[g]?.length);
  const short = s.pos.length / 3 < 65536;
  const primitives = groups.map((g, material) => {
    const list = s.index[g]!;
    const a = short ? Uint16Array.from(list) : list;
    return { attributes, indices: accessor(a, "SCALAR", 1, {}, INDICES), material };
  });
  const image = view(encodePng(fewerColours(s.texture), deflate));

  const nodes: object[] = [{ name: "model", mesh: 0, ...(moves ? { skin: 0 } : {}) }];
  let moving: object = {};
  if (moves) {
    s.bones.forEach((b, i) => {
      const up = s.bones.findIndex((c) => c.name === b.parent);
      const children = s.bones.flatMap((c, k) => (c.parent === b.name && k !== i ? [k + 1] : []));
      nodes.push({
        name: `bone${i}`,
        translation: up < 0 ? b.at : sub(b.at, s.bones[up]!.at),
        ...(children.length ? { children } : {}),
      });
    });
    const ibm = new Float32Array(s.bones.length * 16);
    s.bones.forEach(({ at: p }, i) => {
      ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16);
    });
    moving = {
      skins: [
        {
          joints: s.bones.map((_, i) => i + 1),
          skeleton: 1,
          inverseBindMatrices: accessor(ibm, "MAT4", 16),
        },
      ],
      animations: clips(s, accessor),
    };
  }
  const filter = look.pixel
    ? { magFilter: 9728, minFilter: 9728 }
    : { magFilter: 9729, minFilter: 9985 };
  const all = materials(look.line);
  return pack(
    {
      asset: { version: "2.0" },
      ...(groups.includes("line") ? { extensionsUsed: ["KHR_materials_unlit"] } : {}),
      scene: 0,
      scenes: [{ nodes: moves ? [0, 1] : [0] }],
      nodes,
      meshes: [{ primitives }],
      materials: groups.map((g) => ({ name: g, ...all[g] })),
      textures: [{ source: 0, sampler: 0 }],
      samplers: [{ ...filter, wrapS: 33071, wrapT: 33071 }],
      images: [{ bufferView: image, mimeType: "image/png" }],
      ...moving,
      accessors,
      bufferViews,
      buffers: [{ byteLength: at }],
    },
    chunks,
    at,
  );
}

function clips(
  s: Solid,
  accessor: (a: Numbers, type: string, n: number, o?: object) => number,
): object[] {
  const body = Math.max(
    1,
    s.bones.findIndex((b) => b.name === "body"),
  );
  return s.clips.map((c) => {
    const input = accessor(Float32Array.from(c.times), "SCALAR", 1, {
      min: [0],
      max: [Math.fround(c.times.at(-1)!)],
    });
    const channels: object[] = [];
    const samplers: object[] = [];
    const track = (bone: number, path: string, v: readonly number[], type: string, n: number) => {
      const output = accessor(Float32Array.from(v), type, n);
      samplers.push({ input, output, interpolation: "LINEAR" });
      channels.push({ sampler: samplers.length - 1, target: { node: bone + 1, path } });
    };
    for (const [bone, q] of c.turns) track(bone, "rotation", q.flat(), "VEC4", 4);
    const lift = c.lift?.flatMap((y) => [0, y, 0]);
    if (lift) track(0, "translation", lift, "VEC3", 3);
    if (c.squash) track(body, "scale", c.squash.flat(), "VEC3", 3);
    return { name: c.name, channels, samplers };
  });
}

/** Header, JSON and bytes, as the GLB container has them. */
function pack(json: object, chunks: readonly Uint8Array[], size: number): Uint8Array {
  const text = JSON.stringify(json);
  const padded = text + " ".repeat((4 - (text.length % 4)) % 4);
  const out = new Uint8Array(28 + padded.length + size);
  const d = new DataView(out.buffer);
  d.setUint32(0, 0x46546c67, true);
  d.setUint32(4, 2, true);
  d.setUint32(8, out.length, true);
  d.setUint32(12, padded.length, true);
  d.setUint32(16, 0x4e4f534a, true);
  for (let i = 0; i < padded.length; i++) out[20 + i] = padded.charCodeAt(i);
  d.setUint32(20 + padded.length, size, true);
  d.setUint32(24 + padded.length, 0x004e4942, true);
  let o = 28 + padded.length;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
