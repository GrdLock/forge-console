/**
 * The kid's ROM folder in the OS image. ROM files are the adult's (`/data/forge/roms`, which the
 * kid user can't even list). For each game an adult approved, the root helper puts a hard link
 * in a second folder that the kid user can read, and takes it away when the approval goes. So
 * what kid mode can open is the approved list, enforced by the file system and not only by the
 * launcher.
 *
 * A link is made only for a file the emulator's own catalog lists: a regular file inside the ROM
 * folder, never a symbolic link, never a path from a request. Anything that can't be linked is
 * simply not there for the kid.
 */
import {
  chmodSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  rmdirSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createRomCatalog } from "@forge/emulator";

/** Folders in the mirror: root's, open for reading. */
const DIR_MODE = 0o755;
/** What a linked file's mode gains: reading, for the kid user. Never writing. */
const READ_BITS = 0o044;

export interface RomMirrorOptions {
  /** The adult's ROM folder. */
  readonly romsDir: string;
  /** The folder the kid user reads. It must be on the same file system as `romsDir`. */
  readonly mirrorDir: string;
  /** The approved ROM ids (`snes/Game.sfc`). */
  readonly approved: readonly string[];
}

export interface RomMirrorResult {
  /** The ids that are in the mirror now. */
  readonly linked: string[];
  /** Approved ids that could not be linked (the file is gone, or the link failed). */
  readonly missing: string[];
}

const sameFile = (a: string, b: string): boolean => {
  try {
    const [x, y] = [statSync(a), statSync(b)];
    return x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false;
  }
};

/** Every file below `dir`, as paths relative to it with "/" between the parts. */
function filesIn(dir: string, relative = ""): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => {
    const here = relative ? `${relative}/${e.name}` : e.name;
    return e.isDirectory() ? filesIn(join(dir, e.name), here) : [here];
  });
}

function removeEmptyDirs(dir: string, top = true): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) if (e.isDirectory()) removeEmptyDirs(join(dir, e.name), false);
  if (top) return;
  try {
    rmdirSync(dir); // Fails, rightly, when something is still in it.
  } catch {
    // Not empty.
  }
}

export async function syncRomMirror(options: RomMirrorOptions): Promise<RomMirrorResult> {
  const { romsDir, mirrorDir } = options;
  const approved = new Set(options.approved);
  const roms = (await createRomCatalog({ romsDir }).list()).filter((r) => approved.has(r.id));
  const wanted = new Map(roms.map((r) => [r.id, r.path]));

  mkdirSync(mirrorDir, { recursive: true });

  // First take away what is no longer approved (or no longer there): that must never wait on
  // anything else going right.
  for (const id of filesIn(mirrorDir)) {
    const source = wanted.get(id);
    if (source !== undefined && sameFile(source, join(mirrorDir, id))) continue;
    try {
      rmSync(join(mirrorDir, id), { force: true });
    } catch {
      // Left behind; reported below as not matching.
    }
  }
  removeEmptyDirs(mirrorDir);

  const linked: string[] = [];
  for (const [id, source] of wanted) {
    const target = join(mirrorDir, id);
    try {
      const info = lstatSync(source);
      if (!info.isFile()) continue; // A link or anything odd that appeared since the listing.
      if (!sameFile(source, target)) {
        const parts = dirname(id).split("/");
        parts.forEach((_, i) => {
          const dir = join(mirrorDir, ...parts.slice(0, i + 1));
          mkdirSync(dir, { recursive: true });
          chmodSync(dir, DIR_MODE);
        });
        linkSync(source, target);
      }
      // A hard link is the same file, so the mode is the file's own: let the kid user read it.
      // The adult's ROM folder stays closed, so this opens nothing but the linked copies.
      if ((info.mode & READ_BITS) !== READ_BITS) chmodSync(source, (info.mode & 0o777) | READ_BITS);
      linked.push(id);
    } catch {
      // Not linked: kid mode just doesn't have this game.
    }
  }
  linked.sort();
  return {
    linked,
    missing: [...approved].filter((id) => !linked.includes(id)).sort(),
  };
}
