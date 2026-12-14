/**
 * The check on a package's own 3D models (session 13d, B1), engine-neutral: it reads the GLB
 * container and its JSON, never decodes a mesh, and refuses anything the page would have to fetch
 * or decode with extra code. Runs in `games:build`, the package check and the page.
 */
import { readPng } from "./png.ts";

export const GLB_LIMITS = {
  bytes: 4 * 1024 * 1024,
  triangles: 30_000,
  trianglesAll: 200_000,
  nodes: 256,
  animations: 16,
  joints: 64,
  textureSide: 1024,
} as const;

/** Extensions a model may use: none needs a decoder in the page. */
export const GLB_EXTENSIONS: ReadonlySet<string> = new Set([
  "KHR_materials_emissive_strength",
  "KHR_texture_transform",
  "KHR_mesh_quantization",
  "KHR_materials_unlit",
]);

export interface GlbFacts {
  readonly triangles: number;
  readonly animations: readonly string[];
  readonly nodes: number;
}

interface Accessor {
  count?: number;
}
interface Gltf {
  asset?: { version?: string };
  buffers?: { uri?: string; byteLength?: number }[];
  bufferViews?: { buffer?: number; byteOffset?: number; byteLength?: number }[];
  accessors?: Accessor[];
  images?: { uri?: string; bufferView?: number; mimeType?: string }[];
  meshes?: {
    primitives?: { indices?: number; attributes?: { POSITION?: number }; mode?: number }[];
  }[];
  nodes?: unknown[];
  animations?: { name?: string }[];
  skins?: { joints?: unknown[] }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    // start of frame (baseline, progressive...), not DHT, JPG or DAC
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
    i += 2 + len;
  }
  return null;
}

/** UTF-8 to a string (the library runs with no DOM or Node, so no TextDecoder). */
function utf8(b: Uint8Array): string {
  let out = "";
  for (let i = 0; i < b.length;) {
    const c = b[i++]!;
    let cp = c;
    if (c >= 0xf0)
      cp = ((c & 7) << 18) | ((b[i++]! & 63) << 12) | ((b[i++]! & 63) << 6) | (b[i++]! & 63);
    else if (c >= 0xe0) cp = ((c & 15) << 12) | ((b[i++]! & 63) << 6) | (b[i++]! & 63);
    else if (c >= 0xc0) cp = ((c & 31) << 6) | (b[i++]! & 63);
    out += String.fromCodePoint(cp);
  }
  return out;
}

/** Reads and checks one GLB. Returns its facts, or why it is refused. */
export function checkGlb(bytes: Uint8Array): GlbFacts | string {
  if (bytes.length > GLB_LIMITS.bytes) return `over ${String(GLB_LIMITS.bytes / 1048576)} MB`;
  if (bytes.length < 20) return "a broken model";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) return "not a GLB model";
  if (view.getUint32(4, true) !== 2) return "not glTF 2";
  if (view.getUint32(8, true) !== bytes.length) return "a broken model (length)";
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLength > bytes.length)
    return "a broken model (no JSON first)";
  let gltf: Gltf;
  try {
    gltf = JSON.parse(utf8(bytes.subarray(20, 20 + jsonLength))) as Gltf;
  } catch {
    return "a broken model (JSON)";
  }
  let bin: Uint8Array | null = null;
  const binAt = 20 + jsonLength;
  if (binAt + 8 <= bytes.length) {
    const binLength = view.getUint32(binAt, true);
    if (view.getUint32(binAt + 4, true) !== 0x004e4942 || binAt + 8 + binLength > bytes.length)
      return "a broken model (BIN)";
    bin = bytes.subarray(binAt + 8, binAt + 8 + binLength);
  }
  if (gltf.asset?.version !== "2.0") return "not glTF 2";
  for (const e of [...(gltf.extensionsUsed ?? []), ...(gltf.extensionsRequired ?? [])])
    if (!GLB_EXTENSIONS.has(e)) return `uses ${e}, which needs a decoder`;
  // everything is inside the file: nothing to fetch
  if ((gltf.buffers ?? []).some((b) => b.uri !== undefined)) return "a buffer outside the file";
  if ((gltf.images ?? []).some((im) => im.uri !== undefined)) return "a picture outside the file";
  if ((gltf.nodes ?? []).length > GLB_LIMITS.nodes) return "too many nodes";
  if ((gltf.animations ?? []).length > GLB_LIMITS.animations) return "too many animations";
  if ((gltf.skins ?? []).some((s) => (s.joints ?? []).length > GLB_LIMITS.joints))
    return "too many joints";

  let triangles = 0;
  const accessors = gltf.accessors ?? [];
  for (const mesh of gltf.meshes ?? [])
    for (const p of mesh.primitives ?? []) {
      const mode = p.mode ?? 4;
      const at = p.indices ?? p.attributes?.POSITION;
      const count = at === undefined ? 0 : (accessors[at]?.count ?? 0);
      triangles +=
        mode === 4 ? Math.floor(count / 3) : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0;
    }
  if (triangles > GLB_LIMITS.triangles) return `over ${String(GLB_LIMITS.triangles)} triangles`;

  for (const im of gltf.images ?? []) {
    const bv = im.bufferView === undefined ? undefined : gltf.bufferViews?.[im.bufferView];
    if (!bv || !bin) return "a picture with no bytes";
    const start = bv.byteOffset ?? 0;
    const data = bin.subarray(start, start + (bv.byteLength ?? 0));
    const png = readPng(data);
    const size = typeof png === "string" ? jpegSize(data) : png;
    if (!size) return "a picture that isn't PNG or JPEG";
    if (size.width > GLB_LIMITS.textureSide || size.height > GLB_LIMITS.textureSide)
      return `a picture over ${String(GLB_LIMITS.textureSide)} px`;
  }
  return {
    triangles,
    nodes: (gltf.nodes ?? []).length,
    animations: (gltf.animations ?? []).map((a, i) => a.name ?? `animation${String(i)}`),
  };
}
