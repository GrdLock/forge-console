/** Painted pictures kept in memory and, if given a folder, on disk by the hash of their job. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPng } from "@forge/game-lib";
import type { Painted } from "./core.ts";

export interface PictureStore {
  get(key: string): Painted | undefined;
  set(key: string, picture: Painted): void;
}

const KEY = /^[0-9a-f]{20}$/;

export function pictureStore(dir?: string): PictureStore {
  const held = new Map<string, Painted>();
  if (dir) mkdirSync(dir, { recursive: true });
  return {
    get(key) {
      const hit = held.get(key);
      if (hit || !dir || !KEY.test(key)) return hit;
      const [meta, file] = [join(dir, `${key}.json`), join(dir, `${key}.png`)];
      if (!existsSync(meta) || !existsSync(file)) return undefined;
      try {
        const png = new Uint8Array(readFileSync(file));
        const p = { ...(JSON.parse(readFileSync(meta, "utf8")) as Painted), png };
        const size = readPng(png);
        if (typeof size === "string" || size.width !== p.w || size.height !== p.h) return undefined;
        held.set(key, p);
        return p;
      } catch {
        return undefined;
      }
    },
    set(key, picture) {
      held.set(key, picture);
      if (!dir || !picture.png || picture.error || !KEY.test(key)) return;
      const { png, ...meta } = picture;
      // the PNG first, then the note that says it is whole
      for (const [name, data] of [
        [`${key}.png`, png],
        [`${key}.json`, JSON.stringify(meta)],
      ] as const) {
        writeFileSync(join(dir, `${name}.tmp`), data);
        renameSync(join(dir, `${name}.tmp`), join(dir, name));
      }
    },
  };
}
