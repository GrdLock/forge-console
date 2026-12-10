/** Stepping along a path of points, shared by moving platforms and patrolling enemies. */

/** The next point to head for after reaching point `index`. */
export function nextPathIndex(
  count: number,
  index: number,
  dir: 1 | -1,
  mode: "pingpong" | "loop",
): { pathIndex: number; pathDir: 1 | -1 } {
  if (mode === "loop") return { pathIndex: (index + 1) % count, pathDir: 1 };
  const next = index + dir;
  if (next >= count) return { pathIndex: count - 2, pathDir: -1 };
  if (next < 0) return { pathIndex: 1, pathDir: 1 };
  return { pathIndex: next, pathDir: dir };
}
