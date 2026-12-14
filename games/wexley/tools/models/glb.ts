/**
 * Writes a Wexley model (a node tree of meshes, materials with painted textures, and keyframe
 * clips) to a binary glTF with @gltf-transform/core. Everything is embedded (no `uri`), no
 * extensions are used, and the same model always gives the same bytes.
 */
import { Document, NodeIO, type Material, type Node, type Texture } from "@gltf-transform/core";
import { type Mesh, tris, vcount } from "./mesh.ts";

export interface MaterialSpec {
  /** Base colour factor (linear-ish 0 to 1), multiplied with the texture and vertex colours. */
  color?: [number, number, number, number?];
  /** Painted texture ids (from paint/), or none. */
  base?: string;
  normal?: string;
  rough?: number;
  metal?: number;
  emissive?: [number, number, number];
  /** Cut out where the base texture's alpha is under 0.5 (wings, frayed cloth). */
  cutout?: boolean;
  /** See-through (glass), blended. */
  blend?: boolean;
  double?: boolean;
}

export interface PartSpec {
  name: string;
  /** Mesh pieces by material name. */
  meshes?: { mesh: Mesh; material: string }[];
  t?: [number, number, number];
  r?: [number, number, number, number];
  s?: [number, number, number];
  children?: PartSpec[];
}

export interface Track {
  node: string;
  path: "translation" | "rotation" | "scale";
  times: number[];
  /** 3 numbers a key for translation and scale, 4 (a quaternion) for rotation. */
  values: number[];
}

export interface ClipSpec {
  name: string;
  tracks: Track[];
}

export interface ModelSpec {
  id: string;
  materials: Record<string, MaterialSpec>;
  root: PartSpec;
  clips?: ClipSpec[];
}

/** Painted textures by id: PNG or JPEG bytes. */
export type TextureBank = Record<string, Uint8Array>;

export interface ModelStats {
  triangles: number;
  vertices: number;
  nodes: number;
  clips: number;
}

export function stats(spec: ModelSpec): ModelStats {
  let triangles = 0,
    vertices = 0,
    nodes = 0;
  const walk = (p: PartSpec) => {
    nodes++;
    for (const m of p.meshes ?? []) {
      triangles += tris(m.mesh);
      vertices += vcount(m.mesh);
    }
    for (const c of p.children ?? []) walk(c);
  };
  walk(spec.root);
  return { triangles, vertices, nodes, clips: spec.clips?.length ?? 0 };
}

export async function writeGlb(spec: ModelSpec, textures: TextureBank): Promise<Uint8Array> {
  const doc = new Document();
  doc.getRoot().getAsset().generator = "wexley-models";
  const buffer = doc.createBuffer("data");
  const texCache = new Map<string, Texture>();
  const texture = (id: string): Texture => {
    const hit = texCache.get(id);
    if (hit) return hit;
    const png = textures[id];
    if (!png) throw new Error(`${spec.id}: no painted texture "${id}"`);
    const jpeg = png[0] === 0xff && png[1] === 0xd8;
    const t = doc
      .createTexture(id)
      .setImage(png)
      .setMimeType(jpeg ? "image/jpeg" : "image/png");
    texCache.set(id, t);
    return t;
  };
  const mats = new Map<string, Material>();
  for (const [name, m] of Object.entries(spec.materials)) {
    const c = m.color ?? [1, 1, 1, 1];
    const mat = doc
      .createMaterial(name)
      .setBaseColorFactor([c[0], c[1], c[2], c[3] ?? 1])
      .setRoughnessFactor(m.rough ?? 0.8)
      .setMetallicFactor(m.metal ?? 0)
      .setDoubleSided(m.double ?? false);
    if (m.base) mat.setBaseColorTexture(texture(m.base));
    if (m.normal) mat.setNormalTexture(texture(m.normal));
    if (m.emissive) mat.setEmissiveFactor(m.emissive);
    if (m.cutout) mat.setAlphaMode("MASK").setAlphaCutoff(0.5);
    if (m.blend) mat.setAlphaMode("BLEND");
    mats.set(name, mat);
  }
  const nodes = new Map<string, Node>();
  const build = (p: PartSpec): Node => {
    if (nodes.has(p.name)) throw new Error(`${spec.id}: two parts named "${p.name}"`);
    const node = doc.createNode(p.name);
    nodes.set(p.name, node);
    if (p.t) node.setTranslation(p.t);
    if (p.r) node.setRotation(p.r);
    if (p.s) node.setScale(p.s);
    const pieces = (p.meshes ?? []).filter((m) => m.mesh.i.length > 0);
    if (pieces.length) {
      const mesh = doc.createMesh(p.name);
      for (const { mesh: m, material } of pieces) {
        const mat = mats.get(material);
        if (!mat) throw new Error(`${spec.id}/${p.name}: no material "${material}"`);
        const acc = (
          type: "VEC2" | "VEC3" | "VEC4" | "SCALAR",
          arr: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
        ) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
        const prim = doc
          .createPrimitive()
          .setAttribute("POSITION", acc("VEC3", new Float32Array(m.p)))
          .setAttribute("NORMAL", acc("VEC3", new Float32Array(m.n)))
          .setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(m.uv)))
          .setAttribute("COLOR_0", acc("VEC4", new Float32Array(m.c)))
          .setIndices(
            acc("SCALAR", vcount(m) < 65536 ? new Uint16Array(m.i) : new Uint32Array(m.i)),
          )
          .setMaterial(mat);
        mesh.addPrimitive(prim);
      }
      node.setMesh(mesh);
    }
    for (const c of p.children ?? []) node.addChild(build(c));
    return node;
  };
  const scene = doc.createScene(spec.id);
  scene.addChild(build(spec.root));
  doc.getRoot().setDefaultScene(scene);
  for (const clip of spec.clips ?? []) {
    const anim = doc.createAnimation(clip.name);
    for (const tr of clip.tracks) {
      const node = nodes.get(tr.node);
      if (!node) throw new Error(`${spec.id}/${clip.name}: no node "${tr.node}"`);
      const width = tr.path === "rotation" ? 4 : 3;
      if (tr.values.length !== tr.times.length * width)
        throw new Error(`${spec.id}/${clip.name}/${tr.node}: ${tr.path} keys don't match times`);
      const sampler = doc
        .createAnimationSampler()
        .setInput(
          doc
            .createAccessor()
            .setType("SCALAR")
            .setArray(new Float32Array(tr.times))
            .setBuffer(buffer),
        )
        .setOutput(
          doc
            .createAccessor()
            .setType(width === 4 ? "VEC4" : "VEC3")
            .setArray(new Float32Array(tr.values))
            .setBuffer(buffer),
        )
        .setInterpolation("LINEAR");
      const channel = doc
        .createAnimationChannel()
        .setTargetNode(node)
        .setTargetPath(tr.path)
        .setSampler(sampler);
      anim.addSampler(sampler).addChannel(channel);
    }
  }
  return new NodeIO().writeBinary(doc);
}
