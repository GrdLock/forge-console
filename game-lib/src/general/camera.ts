/**
 * Cameras (session 14b). 2D: follow a point with a dead zone and keep the view inside the
 * world. 3D: a chase camera, first person, an orbit, a top-down view, each returning the camera
 * a frame sends (where it is, where it looks).
 */
import { VIEW } from "../scene/protocol.ts";

export interface Camera2D {
  x: number;
  y: number;
  zoom: number;
}

export const camera2d = (x: number, y: number, zoom = 1): Camera2D => ({ x, y, zoom });

/**
 * Moves a 2D camera toward a target, leaving a dead zone (tiles each way) where the target can
 * move without the camera following, and easing by `ease` (0 to 1 a step).
 */
export function follow(
  c: Camera2D,
  tx: number,
  ty: number,
  deadX = 2,
  deadY = 1.5,
  ease = 0.15,
): void {
  const dx = tx - c.x;
  const dy = ty - c.y;
  if (Math.abs(dx) > deadX) c.x += (dx - Math.sign(dx) * deadX) * ease;
  if (Math.abs(dy) > deadY) c.y += (dy - Math.sign(dy) * deadY) * ease;
}

/** Keeps a 2D camera's view inside a world of `w × h` tiles (centres it when the world is smaller). */
export function clampCamera(c: Camera2D, w: number, h: number): void {
  const halfW = VIEW.tilesX / 2 / c.zoom;
  const halfH = VIEW.tilesY / 2 / c.zoom;
  c.x = w <= halfW * 2 ? w / 2 : Math.max(halfW, Math.min(w - halfW, c.x));
  c.y = h <= halfH * 2 ? h / 2 : Math.max(halfH, Math.min(h - halfH, c.y));
}

/** The zoom that fits `w × h` tiles on the screen with a margin. */
export function fitZoom(w: number, h: number, margin = 1): number {
  return Math.min(VIEW.tilesX / (w + margin * 2), VIEW.tilesY / (h + margin * 2));
}

/** A 3D camera as a frame sends it. */
export interface Camera3D {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  fov: number;
  roll: number;
  /** Whom it is about: the camera comes nearer when a block would hide them. */
  on?: readonly [number, number, number];
}

/** Behind and above a thing facing `yaw` (radians, 0 looks along +z). */
export function chase(
  x: number,
  y: number,
  z: number,
  yaw: number,
  back = 6,
  up = 3,
  ahead = 4,
  fov = 60,
): Camera3D {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return {
    x: x - fx * back,
    y: y + up,
    z: z - fz * back,
    tx: x + fx * ahead,
    ty: y + 1,
    tz: z + fz * ahead,
    fov,
    roll: 0,
    on: [x, y + 1, z],
  };
}

/** Through the eyes of someone at x, z, eyes `eye` high, looking along yaw and pitch (radians). */
export function firstPerson(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch = 0,
  eye = 1.6,
  fov = 70,
): Camera3D {
  const cp = Math.cos(pitch);
  return {
    x,
    y: y + eye,
    z,
    tx: x + Math.sin(yaw) * cp,
    ty: y + eye + Math.sin(pitch),
    tz: z + Math.cos(yaw) * cp,
    fov,
    roll: 0,
  };
}

/** Circling a point at a distance and height, at angle `a` (radians). */
export function orbit(
  tx: number,
  ty: number,
  tz: number,
  a: number,
  dist = 12,
  height = 6,
  fov = 55,
): Camera3D {
  return {
    x: tx + Math.sin(a) * dist,
    y: ty + height,
    z: tz + Math.cos(a) * dist,
    tx,
    ty,
    tz,
    fov,
    roll: 0,
    on: [tx, ty + 0.5, tz],
  };
}

/** Looking down on a point from high up (tilted a little so the view has depth). */
export function topDown(tx: number, tz: number, height = 18, tilt = 0.35, fov = 50): Camera3D {
  return { x: tx, y: height, z: tz - height * tilt, tx, ty: 0, tz, fov, roll: 0 };
}

/** Eases one 3D camera toward another (0 to 1 a step), for smooth cuts. */
export function blendCamera(c: Camera3D, to: Camera3D, k: number): void {
  c.x += (to.x - c.x) * k;
  c.y += (to.y - c.y) * k;
  c.z += (to.z - c.z) * k;
  c.tx += (to.tx - c.tx) * k;
  c.ty += (to.ty - c.ty) * k;
  c.tz += (to.tz - c.tz) * k;
  c.fov += (to.fov - c.fov) * k;
  c.roll += (to.roll - c.roll) * k;
  if (to.on) c.on = to.on;
  else delete c.on;
}
