/**
 * The data schemas as JSON Schema, for the AI's prompts (session 14): the Zod schemas in
 * `DATA_SCHEMAS` stay the one source, this only turns them into the form a model reads.
 */
import { z } from "zod";
import { DATA_SCHEMAS } from "./data-schemas.ts";

const cache = new Map<string, Record<string, unknown>>();

/** One data schema as JSON Schema (the input form: what a file may contain). */
export function dataJsonSchema(name: string): Record<string, unknown> {
  const hit = cache.get(name);
  if (hit) return hit;
  const schema = DATA_SCHEMAS[name];
  if (!schema) throw new Error(`no data schema "${name}"`);
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    reused: "ref",
  }) as Record<string, unknown>;
  delete json.$schema;
  cache.set(name, json);
  return json;
}

/** Every data schema whose name is in `names` (or all of them), by name. */
export function dataJsonSchemas(
  names?: readonly string[],
): Record<string, Record<string, unknown>> {
  const list = names ?? Object.keys(DATA_SCHEMAS);
  return Object.fromEntries(list.map((n) => [n, dataJsonSchema(n)]));
}
