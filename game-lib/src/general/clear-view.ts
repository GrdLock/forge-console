/**
 * A camera that sees the one it is about (session 15, M7). The cameras of `camera.ts` say who
 * that is; before a frame goes out the camera is pulled in to the near side of whatever block
 * stands between them, as the racing family's does. The playtest looks at the finished frames
 * with `ViewWatch`, so a camera a game works out for itself is held to the same.
 */
import type { FrameScene3D } from "../scene/protocol3d.ts";
import { type Solid, raycast } from "./body3d.ts";
import type { Camera3D } from "./camera.ts";

const ROOM = 0.35;
/** Never nearer than this to whom it is about. */
const NEAREST = 1.2;
/** A camera looking down this steeply (metres down a metre along) sees over walls. */
const STEEP = 1.6;

const holds = (s: Solid, x: number, y: number, z: number, m = 0): boolean =>
  Math.abs(x - s.x) < s.w / 2 + m &&
  Math.abs(y - s.y) < s.h / 2 + m &&
  Math.abs(z - s.z) < s.d / 2 + m;

/** The camera, moved along its own line of sight until nothing is in the way. */
export function clearView(c: Camera3D, solids: readonly Solid[]): Camera3D {
  if (!c.on || !solids.length) return c;
  const [x, y, z] = c.on;
  const [dx, dy, dz] = [c.x - x, c.y - y, c.z - z];
  const far = Math.hypot(dx, dy, dz);
  if (far <= NEAREST || dy > Math.hypot(dx, dz) * STEEP) return c;
  // what they stand in or on (a ramp is a whole box here) is never in the way
  const others = solids.filter((s) => !holds(s, x, y, z));
  const hit = raycast(others, x, y, z, dx, dy, dz, far + ROOM);
  if (!hit) return c;
  const k = Math.max(NEAREST, hit.t - ROOM) / far;
  return k >= 1 ? c : { ...c, x: x + dx * k, y: y + dy * k, z: z + dz * k };
}

/** Watches a level's frames for a camera inside something, or a hero nobody can see. */
export class ViewWatch {
  private inside = 0;
  private looks = 0;
  private readonly seen = new Map<string, number>();
  private readonly rows: { id: string; hidden: boolean }[][] = [];

  private readonly solids: readonly Solid[];
  /** Frames between two looks. */
  private readonly every: number;

  constructor(solids: readonly Solid[], every: number) {
    this.solids = solids;
    this.every = every;
  }

  look(f: FrameScene3D): void {
    const c = f.camera;
    this.looks++;
    if (this.solids.some((s) => !s.ramp && holds(s, c.x, c.y, c.z, -0.02))) this.inside++;
    const [dx, dy, dz] = [c.tx - c.x, c.ty - c.y, c.tz - c.z];
    const far = Math.hypot(dx, dy, dz) || 1;
    // the hero is what stays by the line the camera looks along; whom that is shows over time
    const row = f.objects.flatMap((o) => {
      const [ox, oy, oz] = [o.x - c.x, o.y + 0.8 - c.y, o.z - c.z];
      const along = (ox * dx + oy * dy + oz * dz) / far;
      if (along < 1 || along > far + 2) return [];
      const k = along / far;
      if (Math.hypot(ox - dx * k, oy - dy * k, oz - dz * k) > 2.2) return [];
      this.seen.set(o.id, (this.seen.get(o.id) ?? 0) + 1);
      const d = Math.hypot(ox, oy, oz);
      const others = this.solids.filter((s) => !s.ramp && !holds(s, o.x, o.y + 0.8, o.z, 0.1));
      const behind = (up: number) =>
        raycast(others, c.x, c.y, c.z, ox, oy + up, oz, d - 0.3) !== null;
      return [{ id: o.id, hidden: behind(0) && behind(0.7) }];
    });
    this.rows.push(row);
  }

  problems(): { readonly detail: string; readonly blocks: boolean }[] {
    const out: { detail: string; blocks: boolean }[] = [];
    const part = (n: number) => `${Math.round((n / this.looks) * 100)}%`;
    if (this.inside >= 2)
      out.push({
        detail: `the camera is inside a block ${part(this.inside)} of the time: use camera.chase or camera.orbit (they keep clear by themselves), or bring it nearer`,
        blocks: this.inside > this.looks * 0.05,
      });
    const hero = [...this.seen].sort((a, b) => b[1] - a[1])[0];
    if (!hero || hero[1] < this.looks * 0.6) return out;
    let [run, longest, hidden] = [0, 0, 0];
    for (const row of this.rows) {
      run = row.some((r) => r.id === hero[0] && r.hidden) ? run + 1 : 0;
      if (run) hidden++;
      longest = Math.max(longest, run);
    }
    if (longest * this.every > 60)
      out.push({
        detail: `"${hero[0]}" is behind a block for ${((longest * this.every) / 60).toFixed(1)}s at a time, where the player can't see it`,
        blocks: hidden > this.looks * 0.15,
      });
    return out;
  }
}
