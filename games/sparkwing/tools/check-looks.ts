/** Checks Sparkwing's looks against the library's schema: `node games/sparkwing/tools/check-looks.ts`. */
import { looksFileSchema } from "../../../game-lib/src/looks/schema.ts";
import { LOOKS } from "./looks.ts";

const r = looksFileSchema.safeParse(LOOKS);
if (r.success) console.log(`${Object.keys(LOOKS).length} looks, all valid`);
else {
  for (const i of r.error.issues.slice(0, 30)) console.log(i.path.join("."), i.message);
  process.exitCode = 1;
}
