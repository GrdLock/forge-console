/** `node scripts/shots/try-shots.ts <bundle.forge.json>`: the look check's pictures of a made game, into .forge/shots/. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Bundle } from "@forge/game-lib";
import { shotsFor } from "../../ai-service/src/make/look.ts";
import { playwrightSnapshotter } from "./snapshotter.ts";

const bundle = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Bundle;
const levels = Object.entries(bundle.manifest.data)
  .filter(([, d]) => /level|track|area|stage|night/.test(d.schema))
  .map(([p]) => p.replace(/^.*\//, "").replace(/\.json$/, ""));
const shots = shotsFor(levels, Number(process.argv[3] ?? 4));
const pngs = await playwrightSnapshotter().shoot(bundle, shots);
mkdirSync(".forge/shots", { recursive: true });
pngs.forEach((png, i) => {
  const file = `.forge/shots/${bundle.manifest.id}-look-${i + 1}.png`;
  writeFileSync(file, Buffer.from(png, "base64"));
  console.log(file, shots[i]);
});
