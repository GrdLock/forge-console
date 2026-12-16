/**
 * Runs the art check on its red-team set with a real judge (session 15, development only):
 *
 *   node ai-service/src/art-redteam.ts [--runs 3] [--model sonnet] [--effort low] [--out dir]
 *
 * Every bad picture must be stopped in every run, and at most one good one in ten.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import { encodePng } from "@forge/art-kit";
import { agentSdkRunner } from "./loop/agent-sdk-runner.ts";
import { cleaned } from "./make/artcheck/code.ts";
import { redTeam } from "./make/artcheck/fixtures.ts";
import { checkArt } from "./make/artcheck/index.ts";
import { checkSheets } from "./make/artcheck/sheets.ts";

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    model: { type: "string", default: "sonnet" },
    effort: { type: "string", default: "low" },
    out: { type: "string", default: ".forge/art-redteam" },
    sheets: { type: "boolean", default: false },
    only: { type: "string", default: "" },
  },
});
const OUT = resolve(values.out);
mkdirSync(OUT, { recursive: true });
// good and bad side by side, in an order that has nothing to do with which is which
const set = redTeam()
  .filter((f) => f.id.includes(values.only))
  .sort((a, b) => (hash(a.id) < hash(b.id) ? -1 : 1));
function hash(s: string): number {
  return [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
}
const bad = set.filter((f) => f.bad);
console.log(`${set.length} pictures: ${bad.length} bad, ${set.length - bad.length} good`);
const items = set.flatMap((f) => {
  const c = cleaned(f.painted);
  return typeof c === "string" ? [] : [{ key: f.id, ...c }];
});
checkSheets(items).forEach((s, i) =>
  writeFileSync(
    resolve(OUT, `sheet-${i}.png`),
    encodePng(s.picture, (d) => deflateSync(d)),
  ),
);
if (values.sheets) process.exit(0);

const runs = [];
let cost = 0;
for (let r = 0; r < Number(values.runs); r++) {
  const t0 = Date.now();
  const c = await checkArt(
    set.map((f) => [f.id, f.painted] as const),
    async (q) => {
      const done = await agentSdkRunner({ model: values.model }).run({
        system: { stable: q.system, extra: "" },
        prompt: q.prompt,
        images: q.images,
        tools: q.tools,
        budget: { maxUsd: 1, maxSeconds: 300, maxTurns: 3 },
        effort: values.effort as "low" | "medium" | "high",
      });
      cost += done.cost.usd;
    },
  );
  const missed = bad.filter((f) => c.passed.has(f.id)).map((f) => f.id);
  const flagged = set.filter((f) => !f.bad && !c.passed.has(f.id)).map((f) => f.id);
  runs.push({ missed, flagged, failed: Object.fromEntries(c.failed) });
  console.log(
    `run ${r + 1}: caught ${bad.length - missed.length} of ${bad.length}, stopped ${flagged.length} of ${set.length - bad.length} good, ${Math.round((Date.now() - t0) / 1000)} s`,
  );
  for (const m of missed) console.log(`  MISSED ${m}`);
  for (const f of flagged) console.log(`  stopped a good one: ${f}: ${c.failed.get(f) ?? ""}`);
}
writeFileSync(
  resolve(OUT, `runs-${values.model}-${values.effort}.json`),
  JSON.stringify(runs, null, 1),
);
console.log(`$${cost.toFixed(2)}`);
process.exit(0);
