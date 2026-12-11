/**
 * The library schemas a package's data files are checked against, by the name the manifest
 * gives (`"schema": "platformer.level"`). Each family registers its own.
 */
import type { ZodType } from "zod";
import { looksFileSchema } from "../looks/schema.ts";

export const DATA_SCHEMAS: Record<string, ZodType> = {
  looks: looksFileSchema,
};

export function registerDataSchema(name: string, schema: ZodType): void {
  DATA_SCHEMAS[name] = schema;
}
