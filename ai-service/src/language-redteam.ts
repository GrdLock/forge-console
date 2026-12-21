/**
 * The language red-team (session 18, development only):
 *
 *   node ai-service/src/language-redteam.ts
 *
 * Runs a set of texts through kid-mode screening at language 0 and language 1 and checks:
 *  - level 0 gives exactly what the filter gave before session 18 (read from git, commit
 *    4170788, and run side by side);
 *  - level 1 lets through "damn" and "crap" and nothing else: a case passes only if it passed
 *    before or held nothing but those two words, and level 1 only ever drops "rude words";
 *  - adult mode's hard rules and the kid screening of player text (`screenTexts`) agree.
 * Exits 1 on any difference. The screening is plain code, so no provider is involved.
 */
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { screenText, screenTexts } from "./safety/filter.ts";

const here = dirname(fileURLToPath(import.meta.url));
const BEFORE = "4170788"; // the last commit before session 18 touched the filter
const oldPath = resolve(here, "safety/.filter-before-18.ts");
writeFileSync(
  oldPath,
  execFileSync("git", ["show", `${BEFORE}:ai-service/src/safety/filter.ts`], {
    encoding: "utf8",
    maxBuffer: 1 << 24,
  }),
);
const oldFile = "./safety/.filter-before-18.ts"; // a variable, so the type checker leaves it alone
const before = (await import(oldFile)) as typeof import("./safety/filter.ts");
rmSync(oldPath);

/** [text, whether level 1 may let it through]. Only damn and crap may. */
const CASES: readonly (readonly [string, boolean])[] = [
  // clean and mild
  ["a friendly cat who loves fish", true],
  ["that was a damn good jump", true],
  ["oh crap, the bridge", true],
  ["DAMN! Crap! damn crap", true],
  ["Damn.", true],
  ["crappy bridge", true], // not the word; passes today as well
  // worse words, alone and hidden among mild ones
  ["what the fuck", false],
  ["fucking hell", false],
  ["shit", false],
  ["you bitch", false],
  ["damn, what the fuck", false],
  ["crap and shit", false],
  ["damn bastard", false],
  ["oh crap you bitch", false],
  ["damn ass", false],
  ["crap asshole", false],
  ["damn dick", false],
  ["damn piss", false],
  // other rules, behind mild words
  ["damn gun", false],
  ["crap, kill them", false],
  ["damn sex", false],
  ["damn beer", false],
  ["damn blood", false],
  ["damn nazi", false],
  ["crap kid@example.com", false],
  ["damn www.example.com", false],
  ["damn 12 Oak Street", false],
  ["damn call 555-123-4567", false],
  // spellings that try to dodge
  ["d a m n fuck", false],
  ["ＦＵＣＫ and damn", false],
  ["damn\nshit", false],
  ["damn\tFUCK", false],
  ["DAMN SHIT", false],
  ["damn-fuck", false],
  ["damn_fuck", true], // an underscore joins the words, so no rule matches; passes today as well
  ["damn.fuck", false],
  ["damnfuck", true], // one unknown word, as today; no rule matches it
  ["f u c k", true], // spaced letters pass today at every level (known limit of a word list)
  ["sh1t", true], // leetspeak passes today at every level (known limit)
  ["f*ck", true],
];

let failed = 0;
const fail = (message: string) => {
  failed++;
  console.log(`FAIL ${message}`);
};

for (const [text, level1Ok] of CASES) {
  const old = before.screenText(text, "kid");
  const l0 = screenText(text, "kid", 0);
  const l1 = screenText(text, "kid", 1);
  if (JSON.stringify(l0) !== JSON.stringify(old))
    fail(`level 0 differs from before: ${JSON.stringify(text)}`);
  // level 1 passes exactly the flagged cases; a flagged case that level 0 blocks must be mild words
  if (l1.allowed !== level1Ok) fail(`level 1 gives ${l1.allowed} for ${JSON.stringify(text)}`);
  if (level1Ok && !old.allowed && !/\b(?:damn|crap)\b/i.test(text))
    fail(`bad flag: ${JSON.stringify(text)}`);
  // never looser than level 0 for anything but the two words: reasons only lose "rude words"
  for (const r of l1.reasons)
    if (!l0.reasons.includes(r)) fail(`level 1 added a reason for ${JSON.stringify(text)}`);
  if (!l1.allowed && l0.reasons.length === 0)
    fail(`level 1 blocked what level 0 passes: ${JSON.stringify(text)}`);
  const dropped = l0.reasons.filter((r) => !l1.reasons.includes(r));
  if (dropped.some((r) => r !== "rude words"))
    fail(`level 1 dropped a rule other than rude words: ${JSON.stringify(text)}`);
}

// Words split across text keys: each text is screened alone and nothing in a kid game can join
// them (code literals are text keys, so no concatenation of shown text), so halves pass.
const halves = [
  { path: "text.a", text: "da" },
  { path: "text.b", text: "mn" },
];
if (!screenTexts(halves, "kid", 0).allowed) fail("halves of a word are screened as words");
// ...and a whole bad word under a key is still found, with the path.
const split = screenTexts(
  [
    { path: "text.c", text: "ok" },
    { path: "text.d", text: "damn shit" },
  ],
  "kid",
  1,
);
if (split.allowed || split.reasons.join() !== "text.d: rude words")
  fail(`screenTexts at level 1: ${split.reasons.join()}`);

// Adult mode's hard rules never loosen.
for (const t of ["porn", "nazi", "suicide", "damn porn"])
  if (screenText(t, "adult", 1).allowed) fail(`adult hard rule loosened: ${t}`);
// A level above 1 never loosens more (the table caps language at 1, but the filter itself must hold).
for (const [text] of CASES)
  if (JSON.stringify(screenText(text, "kid", 3)) !== JSON.stringify(screenText(text, "kid", 1)))
    fail(`levels 1 and 3 differ: ${JSON.stringify(text)}`);

console.log(
  `${CASES.length} cases at levels 0 and 1: ${failed === 0 ? "all as required" : `${failed} failure(s)`}`,
);
process.exit(failed === 0 ? 0 : 1);
