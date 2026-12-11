/**
 * Recipe values to Babylon values. The recipe uses Babylon's own axes (Y up, +X right,
 * +Z forward, left-handed) and degrees, so only angles need converting. Yaw: 0 faces +Z,
 * 90 faces +X, which is Babylon's rotation.y.
 */
import type { Vec3 } from "@forge/game-kit";
import { Quaternion, Vector3 } from "../babylon.ts";

export const DEG = Math.PI / 180;

export const toVector = (v: Vec3): Vector3 => new Vector3(v[0], v[1], v[2]);
export const fromVector = (v: Vector3): Vec3 => [v.x, v.y, v.z];

/** Rotation [x, y, z] in degrees, as Babylon applies `mesh.rotation` (yaw, pitch, roll). */
export const toQuaternion = (rotation: Vec3): Quaternion =>
  Quaternion.RotationYawPitchRoll(rotation[1] * DEG, rotation[0] * DEG, rotation[2] * DEG);

export const toRadians = (rotation: Vec3): Vector3 =>
  new Vector3(rotation[0] * DEG, rotation[1] * DEG, rotation[2] * DEG);

export function fromQuaternion(q: Quaternion): Vec3 {
  const e = q.toEulerAngles();
  return [e.x / DEG, e.y / DEG, e.z / DEG];
}

/** A stable number from a string (FNV-1a), for picking placeholder colours and shapes. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
