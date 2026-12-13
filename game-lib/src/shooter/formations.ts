/**
 * Formations: a wave's members as offsets from one shared path. Each member follows the path
 * with its own offset, a delay (a chain on one path), a flip (it comes from the other side) and
 * a split (a stack that parts). Shooting every member of a formation earns its bonus.
 */
import type { FormationKind } from "./data.ts";

export interface Slot {
  /** Offset from the path, tiles. */
  readonly dx: number;
  readonly dy: number;
  /** Seconds behind the leader on the path. */
  readonly delay: number;
  /** Mirrored across the playfield's middle (it comes from the other side). */
  readonly flip: boolean;
  /** A stack that parts: drift this way after a while (-1, 0 or 1). */
  readonly split: number;
  /** A spiral: the offset turns round the path as it goes. */
  readonly turn: boolean;
}

const slot = (dx: number, dy: number, delay = 0, more: Partial<Slot> = {}): Slot => ({
  dx,
  dy,
  delay,
  flip: false,
  split: 0,
  turn: false,
  ...more,
});

/** The members of a formation of `count`, `spacing` tiles apart. */
export function formationSlots(kind: FormationKind, count: number, spacing: number): Slot[] {
  const out: Slot[] = [];
  const mid = (count - 1) / 2;
  for (let i = 0; i < count; i++) {
    switch (kind) {
      case "single":
      case "column":
        out.push(slot(0, 0, i * spacing * 0.2));
        break;
      case "snake":
        out.push(slot(0, 0, i * spacing * 0.15));
        break;
      case "v": {
        const k = Math.ceil(i / 2);
        const side = i % 2 === 1 ? -1 : 1;
        out.push(slot(i === 0 ? 0 : side * k * spacing * 0.8, -k * spacing * 0.6));
        break;
      }
      case "line":
        out.push(slot((i - mid) * spacing, 0));
        break;
      case "wall":
        out.push(slot((i - mid) * spacing, 0, Math.abs(i - mid) * 0.04));
        break;
      case "ring": {
        const r = Math.max(1.2, (spacing * count) / (2 * Math.PI));
        const a = (2 * Math.PI * i) / count;
        out.push(slot(Math.cos(a) * r, Math.sin(a) * r));
        break;
      }
      case "spiral": {
        const r = Math.max(1.2, (spacing * count) / (2 * Math.PI));
        const a = (2 * Math.PI * i) / count;
        out.push(slot(Math.cos(a) * r, Math.sin(a) * r, 0, { turn: true }));
        break;
      }
      case "pincer":
        // members alternate sides, each half a chain on the mirrored path
        out.push(slot(0, 0, Math.floor(i / 2) * spacing * 0.2, { flip: i % 2 === 1 }));
        break;
      case "stack":
        out.push(slot(0, -i * spacing * 0.7, 0, { split: i === 0 ? 0 : i % 2 === 1 ? -1 : 1 }));
        break;
      case "box": {
        const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
        const c = i % cols;
        const r = Math.floor(i / cols);
        out.push(slot((c - (cols - 1) / 2) * spacing, -r * spacing));
        break;
      }
    }
  }
  return out;
}

/** Where a member is, given the path's point at its own time `t` (already delayed). */
export function slotAt(
  s: Slot,
  pathX: number,
  pathY: number,
  t: number,
  out: { x: number; y: number },
): void {
  let dx = s.dx;
  let dy = s.dy;
  if (s.turn) {
    const a = t * 1.6;
    const c = Math.cos(a);
    const n = Math.sin(a);
    dx = s.dx * c - s.dy * n;
    dy = s.dx * n + s.dy * c;
  }
  if (s.split !== 0 && t > 1.4)
    dx += s.split * Math.min(1, (t - 1.4) / 0.8) * (2 + Math.abs(s.dy) * 0.6);
  const x = pathX + dx;
  out.x = s.flip ? 24 - x : x;
  out.y = pathY + dy;
}
