/**
 * Writes game-kit/schema/recipe.v<N>.schema.json from the Zod source. Run with `pnpm schema`.
 * Lives outside game-kit because game-kit may not use Node built-ins.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { recipeJsonSchema } from "../game-kit/src/recipe/json-schema.ts";
import { RECIPE_FORMAT_VERSION } from "../game-kit/src/recipe/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "game-kit", "schema", `recipe.v${RECIPE_FORMAT_VERSION}.schema.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(recipeJsonSchema(), null, 2)}\n`);
console.log(`Wrote ${out}`);
