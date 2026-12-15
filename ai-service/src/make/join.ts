/**
 * Joins drafts that were worked on side by side (session 14b). Every branch started from the
 * same `base`; what a branch changed wins over the base, a file two branches changed is joined
 * entry by entry (looks.json gains one task's looks and the other's), and where two changed the
 * very same entry the later branch wins, except that a stand-in never replaces a drawing.
 */
import { ART_FILES, type ArtItem, artKey, kindOfSchema } from "./art.ts";
import { type Draft, type DraftFile, cloneDraft } from "./draft.ts";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Changes of one record against its base: set keys and removed keys. */
function joinRecord<T>(
  base: Readonly<Record<string, T>>,
  into: Record<string, T>,
  branch: Readonly<Record<string, T>>,
  merge?: (key: string, now: T, theirs: T, was: T | undefined) => T,
): void {
  for (const [k, v] of Object.entries(branch)) {
    if (k in base && same(base[k], v)) continue;
    const now = into[k];
    into[k] =
      merge && now !== undefined && !same(now, base[k]) && !same(now, v)
        ? merge(k, now, v, base[k])
        : v;
  }
  for (const k of Object.keys(base)) if (!(k in branch)) delete into[k];
}

export function joinDrafts(base: Draft, branches: readonly Draft[]): Draft {
  const out = cloneDraft(base);
  const art: Record<string, ArtItem> = { ...base.art };
  for (const b of branches) {
    const theirArt = b.art ?? {};
    joinRecord(base.text, out.text, b.text);
    joinRecord(base.sources, out.sources, b.sources);
    joinRecord<DraftFile>(base.files, out.files, b.files, (_path, now, theirs, was) => {
      if (!isRecord(now.value) || !isRecord(theirs.value)) return theirs;
      const before = isRecord(was?.value) ? was.value : {};
      const value = { ...now.value };
      const kind = kindOfSchema(theirs.schema);
      for (const [id, v] of Object.entries(theirs.value)) {
        if (id in before && same(before[id], v)) continue;
        // a stand-in of theirs never replaces what another branch drew
        if (kind && artKey(kind, id) in theirArt && id in value && !same(value[id], before[id]))
          continue;
        value[id] = v;
      }
      for (const id of Object.keys(before)) if (!(id in theirs.value)) delete value[id];
      return { schema: theirs.schema, value };
    });
    for (const k of Object.keys(base.art ?? {})) if (!(k in theirArt)) delete art[k];
    for (const [k, item] of Object.entries(theirArt)) if (!(k in (base.art ?? {}))) art[k] = item;
  }
  // something one branch asked for and another drew meanwhile is drawn
  for (const [k, item] of Object.entries(art))
    for (const b of branches) {
      const file = b.files[ART_FILES[item.kind].path]?.value;
      if (isRecord(file) && item.id in file && !(k in (b.art ?? {}))) delete art[k];
    }
  return { ...out, art };
}
