/**
 * A small GLB written from code, for tests (session 13d, B1): a box with an embedded 1x1 PNG
 * texture and one animation clip. No download. `over` changes the glTF JSON to make a bad one.
 */

/** A 1x1 opaque PNG. */
const DOT_PNG = [
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 104, 72, 112, 248, 15, 0, 4, 164,
  2, 32, 247, 69, 76, 118, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
];

const f32 = (a: number[]) => new Uint8Array(new Float32Array(a).buffer);
const u16 = (a: number[]) => new Uint8Array(new Uint16Array(a).buffer);
const pad4 = (n: number) => (4 - (n % 4)) % 4;

export interface GlbOptions {
  /** Changes to the glTF JSON (shallow, on the top level). */
  readonly over?: Record<string, unknown>;
  /** The clip's name. */
  readonly clip?: string;
}

export function makeTestGlb(o: GlbOptions = {}): Uint8Array {
  // a unit box: 8 corners, 12 triangles
  const p = [
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 1, -0.5, -0.5, 1, -0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1,
    0.5, -0.5, 1, 0.5,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  const idx = [
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2,
    6, 1, 6, 5,
  ];
  const times = [0, 1];
  const rot = [0, 0, 0, 1, 0, 0.7071, 0, 0.7071];
  const parts = [f32(p), f32(uv), u16(idx), f32(times), f32(rot), new Uint8Array(DOT_PNG)];
  const views: { byteOffset: number; byteLength: number; buffer: 0 }[] = [];
  let length = 0;
  for (const part of parts) {
    views.push({ buffer: 0, byteOffset: length, byteLength: part.length });
    length += part.length + pad4(part.length);
  }
  const bin = new Uint8Array(length);
  parts.forEach((part, i) => bin.set(part, views[i]!.byteOffset));
  const gltf = {
    asset: { version: "2.0", generator: "forge test" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: "box" }],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 5, mimeType: "image/png" }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 8,
        type: "VEC3",
        min: [-0.5, 0, -0.5],
        max: [0.5, 1, 0.5],
      },
      { bufferView: 1, componentType: 5126, count: 8, type: "VEC2" },
      { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR" },
      { bufferView: 3, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
      { bufferView: 4, componentType: 5126, count: 2, type: "VEC4" },
    ],
    bufferViews: views,
    buffers: [{ byteLength: length }],
    animations: [
      {
        name: o.clip ?? "Spin",
        samplers: [{ input: 3, output: 4, interpolation: "LINEAR" }],
        channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
      },
    ],
    ...o.over,
  };
  const json = new Uint8Array([...JSON.stringify(gltf)].map((c) => c.charCodeAt(0)));
  const jsonLen = json.length + pad4(json.length);
  const total = 12 + 8 + jsonLen + 8 + bin.length;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, total, true);
  v.setUint32(12, jsonLen, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  out.fill(0x20, 20 + json.length, 20 + jsonLen);
  v.setUint32(20 + jsonLen, bin.length, true);
  v.setUint32(24 + jsonLen, 0x004e4942, true);
  out.set(bin, 28 + jsonLen);
  return out;
}
