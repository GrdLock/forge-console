/**
 * Finds the ROMs an adult put on the device. The folder is the system (`roms/snes/Game.sfc`).
 * Symbolic links are skipped, so a link can't point a listing, and so a launch, outside the ROM
 * folder. A request never supplies a path: the shell hands over an id and it is looked up here.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { systemByFolder } from "./systems.ts";
import type { RomCatalog, RomEntry } from "./types.ts";

/** Sub-folders below a system folder that are searched. */
export const MAX_DEPTH = 3;
export const MAX_ROMS = 2000;
/** The approved list stores ids, and the shell caps an id at 200 characters. */
export const MAX_ID_LENGTH = 200;

/** `Super Mario World (USA) [!].sfc` -> `Super Mario World`. */
export function titleFromFile(file: string): string {
  const dot = file.lastIndexOf(".");
  const base = dot > 0 ? file.slice(0, dot) : file;
  const cleaned = base
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || base).slice(0, 80);
}

const extensionOf = (file: string) => {
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(dot + 1).toLowerCase() : "";
};

export interface RomCatalogOptions {
  readonly romsDir: string;
  /** Whether a ROM of this system can run (RetroArch and the core are installed). Default: yes. */
  readonly isPlayable?: (system: string) => boolean;
}

export function createRomCatalog(options: RomCatalogOptions): RomCatalog {
  const { romsDir } = options;

  async function scan(): Promise<RomEntry[]> {
    const found: RomEntry[] = [];
    let folders;
    try {
      folders = await readdir(romsDir, { withFileTypes: true });
    } catch {
      return found; // No ROM folder yet: nothing to list.
    }
    for (const folder of folders) {
      if (!folder.isDirectory()) continue; // Also false for symbolic links.
      const system = systemByFolder(folder.name);
      if (!system) continue;
      const playable = options.isPlayable?.(system.id) ?? true;

      const walk = async (dir: string, relative: string[], depth: number): Promise<void> => {
        let entries;
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
          if (found.length >= MAX_ROMS) return;
          const here = [...relative, entry.name];
          if (entry.isDirectory()) {
            if (depth < MAX_DEPTH) await walk(join(dir, entry.name), here, depth + 1);
          } else if (entry.isFile() && system.extensions.includes(extensionOf(entry.name))) {
            const id = `${system.id}/${here.join("/")}`;
            if (id.length > MAX_ID_LENGTH) continue;
            found.push({
              id,
              title: titleFromFile(entry.name),
              system: system.id,
              systemName: system.name,
              path: join(romsDir, folder.name, ...here),
              playable,
            });
          }
        }
      };
      await walk(join(romsDir, folder.name), [], 0);
    }
    return found.sort(
      (a, b) =>
        a.systemName.localeCompare(b.systemName) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
  }

  return {
    list: scan,
    async get(id) {
      if (typeof id !== "string") return undefined;
      return (await scan()).find((r) => r.id === id);
    },
  };
}
