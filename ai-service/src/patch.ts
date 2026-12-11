/**
 * A small JSON Patch (RFC 6902) subset for refining recipes: add, remove and replace. The
 * input is never changed; a patched copy is returned.
 */
import { z } from "zod";

export const patchOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add"), path: z.string(), value: z.unknown() }),
  z.strictObject({ op: z.literal("replace"), path: z.string(), value: z.unknown() }),
  z.strictObject({ op: z.literal("remove"), path: z.string() }),
]);
export type PatchOp = z.output<typeof patchOpSchema>;

const decode = (part: string) => part.replace(/~1/g, "/").replace(/~0/g, "~");

function parsePointer(path: string): string[] | null {
  if (path === "") return [];
  if (!path.startsWith("/")) return null;
  return path.slice(1).split("/").map(decode);
}

type Result = { ok: true; value: unknown } | { ok: false; error: string };

export function applyPatch(doc: unknown, ops: readonly PatchOp[]): Result {
  let root: unknown = structuredClone(doc);
  for (const [i, op] of ops.entries()) {
    const keys = parsePointer(op.path);
    const fail = (why: string): Result => ({
      ok: false,
      error: `Patch operation ${i} (${op.op} ${op.path}): ${why}`,
    });
    if (!keys) return fail("the path must start with /");
    if (keys.length === 0) {
      if (op.op === "remove") return fail("can't remove the whole recipe");
      root = structuredClone(op.value);
      continue;
    }
    let parent: unknown = root;
    for (const key of keys.slice(0, -1)) {
      if (Array.isArray(parent)) parent = parent[Number(key)];
      else if (parent && typeof parent === "object")
        parent = (parent as Record<string, unknown>)[key];
      else parent = undefined;
      if (parent === undefined || parent === null || typeof parent !== "object")
        return fail(`nothing at "${key}"`);
    }
    const last = keys[keys.length - 1]!;
    if (Array.isArray(parent)) {
      const index = last === "-" ? parent.length : Number(last);
      if (!Number.isInteger(index) || index < 0) return fail(`"${last}" is not a list index`);
      if (op.op === "add") {
        if (index > parent.length) return fail("index past the end of the list");
        parent.splice(index, 0, structuredClone(op.value));
      } else {
        if (index >= parent.length) return fail("no item at that index");
        if (op.op === "remove") parent.splice(index, 1);
        else parent[index] = structuredClone(op.value);
      }
    } else {
      const obj = parent as Record<string, unknown>;
      if (op.op !== "add" && !(last in obj)) return fail(`no field "${last}"`);
      if (op.op === "remove") delete obj[last];
      else obj[last] = structuredClone(op.value);
    }
  }
  return { ok: true, value: root };
}
