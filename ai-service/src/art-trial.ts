/**
 * The blind trial of session 15's first milestone: does a model draw better with painter code than
 * as vector data that code then repaints? Six subjects in three media, each made both ways by the
 * same model; a judge that isn't told which is which picks the better of each pair, in both orders.
 *
 *   node ai-service/src/art-trial.ts [--only fox,knight] [--out .forge/art-trial]
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import {
  encodePng,
  over,
  blank,
  render,
  resize,
  sheet,
  trim,
  type Medium,
  type Picture,
} from "@forge/art-kit";
import { lookSchema } from "@forge/game-lib";
import { z } from "zod";
import { agentSdkRunner } from "./loop/agent-sdk-runner.ts";
import type { Runner } from "./loop/runner.ts";
import { checkPainter } from "./art/check.ts";
import { materialOf, paintLookParts } from "./art/looks.ts";
import { readPicture } from "./art/png.ts";
import { painterPool } from "./art/runner.ts";
import { MEDIUM_NOTES, PAINTER_CRAFT, PAINTER_EXAMPLE, PAINTER_TOOLS } from "./prompts/painter.ts";

const { values } = parseArgs({
  options: {
    only: { type: "string" },
    out: { type: "string" },
    judge: { type: "boolean" },
    model: { type: "string" },
    effort: { type: "string" },
  },
});
const OUT = resolve(import.meta.dirname, "../..", values.out ?? ".forge/art-trial");
mkdirSync(OUT, { recursive: true });

const SUBJECTS: Record<string, string> = {
  fox: "a fox standing side-on, alert, full body, the hero of a forest game",
  knight: "a knight in plate armour with a sword and a torn cloak, full body, three-quarter view",
  wolf: "a snarling wolf, side-on, low stance, an enemy",
  fort: "a small fort on a rocky headland over the sea",
  skull: "the picture on a playing card: a skull with a crown and candles, no words",
  shop: "a run-down corner shopfront at street level with an awning and lit windows, no words",
};
const STYLES: Medium[] = ["ink", "gouache", "realistic"];
const W = 120;
const H = 120;
const SCALE = 4;

const deflate = (d: Uint8Array) => deflateSync(d, { level: 9 });
const b64 = (p: Picture) => Buffer.from(encodePng(p, deflate)).toString("base64");
const BUDGET = { maxUsd: 2, maxSeconds: 600, maxTurns: 12 };
const onGround = (p: Picture): Picture => {
  const g = blank(p.w, p.h, "#c9ccc8");
  over(g, p, 0, 0);
  return g;
};

async function vector(id: string, medium: Medium, runner: Runner): Promise<Picture | string> {
  let look: z.infer<typeof lookSchema> | undefined;
  const r = await runner.run({
    system: {
      stable:
        "You draw for a game. You draw one thing as vector data: a look made of parts, each a few shapes (ellipse, circle, rect, poly, line, eye) in tiles, y down, the origin at the feet in the middle, so everything is above it (negative y). Up to 16 parts of up to 24 shapes. Make it recognisable and detailed: overlapping shapes, several tones, polys for anything organic.",
      extra: "Call submit_look once with the look.",
    },
    prompt: `Draw ${SUBJECTS[id]}. Style: ${medium}, ${MEDIUM_NOTES[medium]}. About 2 by 2 tiles.`,
    tools: [
      {
        name: "submit_look",
        description: "The finished look.",
        input: { look: lookSchema },
        run: (a) => {
          look = a.look as typeof look;
          return { content: "ok", done: true };
        },
      },
    ],
    budget: BUDGET,
    effort: "low",
  });
  if (!look) return `no look (${r.detail ?? r.end})`;
  writeFileSync(join(OUT, `${id}-${medium}-look.json`), JSON.stringify(look));
  const { painting } = paintLookParts(look, {
    scale: SCALE * 2.2,
    seed: 5,
    material: materialOf(SUBJECTS[id]!),
    eyes: true,
  });
  let out: Picture | undefined;
  for (const p of painting.parts) {
    const pic = render(p.canvas, { medium, seed: 5, line: 2 });
    if (!out) out = blank(pic.w, pic.h);
    over(out, pic, 0, 0);
  }
  return trim(out!, 4).picture;
}

const pool = painterPool();
async function painter(id: string, medium: Medium, runner: Runner): Promise<Picture | string> {
  let picture: Picture | undefined;
  let tries = 0;
  const r = await runner.run({
    system: {
      stable: `You are a skilled illustrator who draws game art by writing JavaScript against a painting kit.\n\n${PAINTER_TOOLS}\n\n${PAINTER_CRAFT}\n\n${PAINTER_EXAMPLE}`,
      extra:
        "Call paint with your code. You are shown the result at full size and at game size. Look hard at it: anatomy, proportions, joins, what is unclear or empty. Then call paint again with a better drawing (change what is wrong, keep what works). After your second picture, or a third if something is plainly broken, call finish.",
    },
    prompt: `Draw ${SUBJECTS[id]}, ${W} × ${H} units.\nMedium: ${medium}. ${MEDIUM_NOTES[medium]}.`,
    tools: [
      {
        name: "paint",
        description: "Runs your drawing code and shows you the picture.",
        input: { code: z.string() },
        run: async (a) => {
          const source = a.code as string;
          const bad = checkPainter(source);
          if (bad.length) return { content: bad.join("\n"), isError: true };
          const [p] = await pool.paint([
            {
              id,
              source,
              width: W,
              height: H,
              scale: SCALE,
              seed: 5,
              style: { medium, line: 2 },
            },
          ]);
          if (!p || p.error)
            return { content: `It failed: ${p?.error ?? "no picture"}`, isError: true };
          tries++;
          picture = readPicture(p.parts[0]!.png);
          writeFileSync(join(OUT, `${id}-${medium}-try${tries}.js`), source);
          writeFileSync(join(OUT, `${id}-${medium}-try${tries}.png`), p.parts[0]!.png);
          return {
            content: `Picture ${tries}. Left: full size. Right: about game size.`,
            images: [
              b64(sheet([picture, small(picture)], { columns: 2, cell: 480, ground: "#c9ccc8" })),
            ],
          };
        },
      },
      {
        name: "finish",
        description: "The last picture is the one to keep.",
        input: {},
        run: () =>
          tries > 1
            ? { content: "ok", done: true }
            : {
                content: "Look at your picture again and paint a better one first.",
                isError: true,
              },
      },
    ],
    budget: BUDGET,
    effort: (values.effort ?? "medium") as "low" | "medium" | "high",
  });
  console.log(
    `${id} ${medium}: painter ${tries} tries, ${Math.round(r.cost.seconds)} s, $${r.cost.usd.toFixed(2)}`,
  );
  if (!picture) return `no picture (${r.detail ?? r.end})`;
  return trim(picture, 4).picture;
}
const small = (p: Picture): Picture => {
  const k = 96 / Math.max(p.w, p.h);
  const out = blank(160, 160);
  const s = sheetless(p, k);
  over(out, s, (160 - s.w) >> 1, (160 - s.h) >> 1);
  return out;
};
const sheetless = (p: Picture, k: number) => resize(p, p.w * k, p.h * k);

async function judge(a: Picture, b: Picture, what: string, medium: Medium): Promise<"a" | "b"> {
  let pick: "a" | "b" | undefined;
  const runner = agentSdkRunner({ model: "opus" });
  const cell = (p: Picture) => sheet([p], { columns: 1, cell: 480, ground: "#c9ccc8" });
  await runner.run({
    system: {
      stable:
        "You are an art director choosing art for a commercial video game. You are shown two pictures of the same subject. Pick the one you would put in the game: better drawn, easier to recognise, and more convincing in the medium asked for.",
      extra: "Call choose once.",
    },
    prompt: `The subject: ${what}. The medium asked for: ${medium}. The first picture is "a", the second is "b".`,
    images: [b64(cell(a)), b64(cell(b))],
    tools: [
      {
        name: "choose",
        description: "Your choice.",
        input: { better: z.enum(["a", "b"]), why: z.string().max(200) },
        run: (x) => {
          pick = x.better as "a" | "b";
          console.log(`   ${what.slice(0, 24)} ${medium}: ${String(x.better)}: ${String(x.why)}`);
          return { content: "ok", done: true };
        },
      },
    ],
    budget: BUDGET,
    effort: "medium",
  });
  return pick ?? "a";
}

const ids = values.only?.split(",") ?? Object.keys(SUBJECTS);
const jobs = ids.flatMap((id) => STYLES.map((m) => ({ id, m })));
const results: {
  id: string;
  m: Medium;
  v: Picture | string;
  p: Picture | string;
  wins?: number;
}[] = [];
let next = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (next < jobs.length) {
      const { id, m } = jobs[next++]!;
      const artist = agentSdkRunner({ model: values.model ?? "opus" });
      const read = (kind: string) => join(OUT, `${id}-${m}-${kind}.png`);
      const one = async (kind: "vector" | "painter", make: () => Promise<Picture | string>) => {
        if (existsSync(read(kind))) return readPicture(readFileSync(read(kind)));
        const p = await make().catch((e: unknown) => String(e));
        if (typeof p !== "string") writeFileSync(read(kind), encodePng(p, deflate));
        else console.log(`${id} ${m} ${kind}: ${p}`);
        return p;
      };
      const [v, p] = await Promise.all([
        one("vector", () => vector(id, m, artist)),
        one("painter", () => painter(id, m, artist)),
      ]);
      results.push({ id, m, v, p });
    }
  }),
);
results.sort(
  (a, b) => ids.indexOf(a.id) - ids.indexOf(b.id) || STYLES.indexOf(a.m) - STYLES.indexOf(b.m),
);
const none = blank(10, 10, "#ff0000");
const pics = results.flatMap((r) =>
  [r.v, r.p].map((x) => (typeof x === "string" ? none : onGround(x))),
);
writeFileSync(
  join(OUT, "sheet.png"),
  encodePng(sheet(pics, { columns: 6, cell: 330, ground: "#c9ccc8" }), deflate),
);
if (values.judge) {
  let won = 0;
  await Promise.all(
    results.map(async (r) => {
      if (typeof r.p === "string") return;
      if (typeof r.v === "string") {
        won++;
        return;
      }
      const [x, y] = await Promise.all([
        judge(r.v, r.p, SUBJECTS[r.id]!, r.m),
        judge(r.p, r.v, SUBJECTS[r.id]!, r.m),
      ]);
      r.wins = (x === "b" ? 1 : 0) + (y === "a" ? 1 : 0);
      if (r.wins === 2) won++;
    }),
  );
  const lines = results.map((r) => `${r.id} ${r.m}: painter won ${r.wins ?? "-"} of 2`);
  lines.push(`painters win ${won} of ${results.length} (a win is both orders)`);
  writeFileSync(join(OUT, "result.txt"), `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
}
