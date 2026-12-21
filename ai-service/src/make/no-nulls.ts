/**
 * A value with every object field that is `null` left out (session 19). Small local models write
 * `"d": null` for a field they mean to leave out; the schemas take a missing optional field, not a
 * null. A design or data file that fails as written is tried once more this way, and the mended
 * copy is kept only if it then passes, so a field that may be null keeps its null when it can.
 */
export function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, withoutNulls(v)]),
  );
}

export const hasNulls = (value: unknown): boolean => JSON.stringify(value ?? 0).includes("null");
