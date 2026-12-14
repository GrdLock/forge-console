/** File serving helpers for the packaged app: stay inside one folder, and name the content type. */
import { extname, resolve, sep } from "node:path";

/** The file `relative` names inside `dir`, or undefined if it would land anywhere else. */
export function insideDir(dir: string, relative: string): string | undefined {
  if (!relative || relative.includes("\0")) return undefined;
  const base = resolve(dir);
  const file = resolve(base, relative);
  return file.startsWith(base + sep) ? file : undefined;
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ttf": "font/ttf",
  ".md": "text/plain; charset=utf-8",
};

export function contentType(file: string): string {
  return TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
}
