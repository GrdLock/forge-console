/**
 * Checks every look in `looks.ts` against the game library's schema.
 *
 *   node games/tansy/tools/check-looks.ts
 */
import { looksFileSchema } from "@forge/game-lib";
import { LOOKS, LOOK_IDS } from "./looks.ts";

const result = looksFileSchema.safeParse(LOOKS);
if (!result.success) {
  for (const issue of result.error.issues.slice(0, 40)) {
    console.error(`${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}
console.log(`${LOOK_IDS.length} looks ok`);
