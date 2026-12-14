import { NodeIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { MODEL_LIMITS } from "../games/wexley/tools/models/build.ts";
import { type ModelSpec, stats, writeGlb } from "../games/wexley/tools/models/glb.ts";
import {
  box,
  ellipsoid,
  lathe,
  merge,
  transform,
  T,
  tris,
  vcount,
} from "../games/wexley/tools/models/mesh.ts";
import { padClips } from "../games/wexley/tools/models/rig.ts";
import { THREATS, THREAT_TEXTURES } from "../games/wexley/tools/models/threats.ts";

// a 1x1 grey PNG stands in for every painted texture (painting needs a browser)
const PIXEL = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);
const bank = () => {
  const out: Record<string, Uint8Array> = {};
  for (const j of THREAT_TEXTURES) {
    out[j.id] = PIXEL;
    if (j.normal) out[`${j.id}-n`] = PIXEL;
  }
  return out;
};

describe("Wexley's mesh kit", () => {
  it("builds closed, indexed meshes with matching attributes", () => {
    for (const m of [
      box(1, 1, 1, 0.1),
      ellipsoid(1, 2, 1, 12, 8),
      lathe(
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        10,
      ),
    ]) {
      const n = vcount(m);
      expect(m.n.length).toBe(n * 3);
      expect(m.uv.length).toBe(n * 2);
      expect(tris(m)).toBeGreaterThan(0);
      expect(Math.max(...m.i)).toBeLessThan(n);
    }
  });

  it("merges and moves meshes", () => {
    const a = box(1, 1, 1);
    const b = transform(box(1, 1, 1), T(3, 0, 0));
    const m = merge(a, b);
    expect(tris(m)).toBe(tris(a) * 2);
    expect(Math.max(...m.p.filter((_, k) => k % 3 === 0))).toBeCloseTo(3.5);
  });
});

describe("Wexley's threat models", () => {
  const specs: ModelSpec[] = THREATS.map((f) => f());

  it("are distinct and within the package model limits", () => {
    expect(new Set(specs.map((s) => s.id)).size).toBe(specs.length);
    for (const s of specs) {
      const st = stats(s);
      expect(st.triangles, s.id).toBeLessThanOrEqual(MODEL_LIMITS.triangles);
      expect(st.nodes, s.id).toBeLessThanOrEqual(256);
      expect(s.clips?.length ?? 0, s.id).toBeLessThanOrEqual(16);
    }
    for (const j of THREAT_TEXTURES) expect(j.size).toBeLessThanOrEqual(MODEL_LIMITS.texture);
  });

  it("each has a scare and an idle, and every clip keys every moving joint", () => {
    for (const s of specs) {
      const clips = padClips(s.root, s.clips ?? []);
      const names = clips.map((c) => c.name);
      expect(names, s.id).toContain("idle");
      expect(names, s.id).toContain("scare");
      const sets = clips.map((c) => new Set(c.tracks.map((t) => `${t.node}|${t.path}`)));
      for (const set of sets) expect(set.size, s.id).toBe(sets[0]!.size);
    }
  });

  it("write a self-contained glTF that reads back with its nodes and clips", async () => {
    const s = specs.find((x) => x.id === "warden")!;
    padClips(s.root, s.clips ?? []);
    const bytes = await writeGlb(s, bank());
    expect(bytes.length).toBeLessThan(MODEL_LIMITS.bytes);
    const doc = await new NodeIO().readBinary(bytes);
    const root = doc.getRoot();
    expect(root.listExtensionsUsed()).toEqual([]);
    expect(root.listBuffers().every((b) => !b.getURI())).toBe(true);
    expect(root.listAnimations().map((a) => a.getName())).toEqual(s.clips!.map((c) => c.name));
    expect(root.listNodes().map((n) => n.getName())).toContain("key");
    // the same model gives the same bytes
    expect(await writeGlb(s, bank())).toEqual(bytes);
  });
});
