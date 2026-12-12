/**
 * Scenery as instance data: the (x, y, z, yaw, scale) tuples a level scene carries become
 * 4 x 4 matrices, sorted into square chunks so that only the chunks near the camera are drawn
 * (a few draw calls instead of tens of thousands, and the far ones cost nothing). Pure.
 */

/** Babylon's row-major matrix for scale `k`, a turn of `yawDeg` about Y and a move to (x, y, z). */
export function instanceMatrix(
  out: Float32Array | number[],
  at: number,
  x: number,
  y: number,
  z: number,
  yawDeg: number,
  k: number,
): void {
  const a = (yawDeg * Math.PI) / 180;
  const c = Math.cos(a) * k;
  const s = Math.sin(a) * k;
  out[at] = c;
  out[at + 1] = 0;
  out[at + 2] = -s;
  out[at + 3] = 0;
  out[at + 4] = 0;
  out[at + 5] = k;
  out[at + 6] = 0;
  out[at + 7] = 0;
  out[at + 8] = s;
  out[at + 9] = 0;
  out[at + 10] = c;
  out[at + 11] = 0;
  out[at + 12] = x;
  out[at + 13] = y;
  out[at + 14] = z;
  out[at + 15] = 1;
}

export interface SceneryChunk {
  readonly cx: number;
  readonly cz: number;
  /** Instances in this chunk. */
  readonly count: number;
  /** 16 floats per instance. */
  readonly matrices: Float32Array;
  /** Where the instances are: min and max of x, y, z. */
  readonly bounds: readonly [number, number, number, number, number, number];
}

/** Splits a batch (`x, y, z, yaw, scale` per instance) into chunks of `cell` metres. */
export function chunkScenery(t: readonly number[], cell = 160): SceneryChunk[] {
  const groups = new Map<string, number[]>();
  const n = Math.floor(t.length / 5);
  for (let i = 0; i < n; i++) {
    const key = `${Math.floor(t[i * 5]! / cell)},${Math.floor(t[i * 5 + 2]! / cell)}`;
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(i);
  }
  const out: SceneryChunk[] = [];
  for (const [key, list] of groups) {
    const [cx, cz] = key.split(",").map(Number) as [number, number];
    const matrices = new Float32Array(list.length * 16);
    const b: [number, number, number, number, number, number] = [
      Infinity,
      Infinity,
      Infinity,
      -Infinity,
      -Infinity,
      -Infinity,
    ];
    list.forEach((i, k) => {
      const x = t[i * 5]!;
      const y = t[i * 5 + 1]!;
      const z = t[i * 5 + 2]!;
      instanceMatrix(matrices, k * 16, x, y, z, t[i * 5 + 3]!, Math.max(0.01, t[i * 5 + 4]!));
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.min(b[2], z);
      b[3] = Math.max(b[3], x);
      b[4] = Math.max(b[4], y);
      b[5] = Math.max(b[5], z);
    });
    out.push({ cx, cz, count: list.length, matrices, bounds: b });
  }
  return out;
}

/**
 * Stands scenery on the drawn ground. The library gives each instance the height of the road
 * nearest to it, which is right on the road and wrong beside it (a hill or a cliff edge is
 * metres away from that), so every instance is set to the terrain's height unless it is on the
 * road itself, where its own height is kept. Returns a new list.
 */
export function snapScenery(
  t: readonly number[],
  ground: (x: number, z: number) => number,
  onRoad: (x: number, y: number, z: number) => boolean,
): number[] {
  const out = t.slice();
  const n = Math.floor(t.length / 5);
  for (let i = 0; i < n; i++) {
    const x = t[i * 5]!;
    const y = t[i * 5 + 1]!;
    const z = t[i * 5 + 2]!;
    if (!onRoad(x, y, z)) out[i * 5 + 1] = ground(x, z);
  }
  return out;
}
