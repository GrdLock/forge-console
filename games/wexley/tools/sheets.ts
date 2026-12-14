/**
 * Contact sheets of Wexley's models for the look checkpoint: each threat lit by the torch, in its
 * case light, studied, close up (the catch framing) and in each clip's key pose. Starts the 3D dev
 * page on a port of its own and writes `.forge/sheets/wexley13c-*.png`.
 *
 *   node games/wexley/tools/sheets.ts [threats]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { open3dPage } from "../../../scripts/page-2d.ts";

const root = resolve(import.meta.dirname, "../../..");
const asset = (id: string) =>
  `/@fs/${resolve(root, "games/wexley/assets", `${id}.glb`).replace(/\\/g, "/")}`;

type View = {
  url: string;
  label: string;
  clip?: string;
  t?: number;
  cam?: [number, number, number, number];
  light?: "torch" | "case" | "study";
  turn?: number;
  fog?: number;
};

interface Threat {
  id: string;
  name: string;
  /** Target height for the face, the distance for a full view. */
  face: number;
  full: number;
  far: number;
  clips: [string, number][];
}

const THREATS: Threat[] = [
  {
    id: "lamplighter",
    name: "The Lamplighter",
    face: 2.0,
    full: 1.15,
    far: 4.2,
    clips: [
      ["walk", 0.3],
      ["reach", 1.1],
      ["scare", 0.6],
    ],
  },
  {
    id: "diver",
    name: "The Diver",
    face: 1.7,
    full: 1.05,
    far: 4,
    clips: [
      ["walk", 0.4],
      ["reach", 1.1],
      ["scare", 0.6],
    ],
  },
  {
    id: "moth",
    name: "The Moth",
    face: 1.45,
    full: 1.35,
    far: 4.4,
    clips: [
      ["fly", 0.09],
      ["hang", 1],
      ["scare", 0.6],
    ],
  },
  {
    id: "troupe-a",
    name: "The Troupe (a)",
    face: 1.25,
    full: 0.7,
    far: 2.8,
    clips: [
      ["crawl", 0.2],
      ["hang", 1],
      ["scare", 0.6],
    ],
  },
  {
    id: "troupe-b",
    name: "The Troupe (b)",
    face: 1.25,
    full: 0.7,
    far: 2.8,
    clips: [
      ["walk", 0.3],
      ["reach", 1],
      ["scare", 0.6],
    ],
  },
  {
    id: "troupe-c",
    name: "The Troupe (c)",
    face: 1.25,
    full: 0.7,
    far: 2.8,
    clips: [
      ["hang", 1],
      ["crawl", 0.5],
      ["scare", 0.6],
    ],
  },
  {
    id: "warden",
    name: "The Warden",
    face: 2.18,
    full: 1.25,
    far: 4.6,
    clips: [
      ["walk", 0.3],
      ["reach", 1.1],
      ["scare", 0.6],
    ],
  },
];

function threatViews(t: Threat): View[] {
  const url = asset(t.id);
  return [
    { url, label: `${t.name}: by torch, 4 m`, cam: [0, 84, t.far, t.full], light: "torch" },
    { url, label: `${t.name}: case light`, cam: [25, 82, t.far * 0.75, t.full], light: "case" },
    { url, label: `${t.name}: studied`, cam: [35, 75, t.far * 0.7, t.full], light: "study" },
    { url, label: `${t.name}: the face, by torch`, cam: [8, 88, 0.75, t.face], light: "torch" },
    {
      url,
      label: `${t.name}: the catch`,
      cam: [6, 86, 1.7, t.face - 0.25],
      light: "torch",
      clip: "scare",
      t: 0.6,
    },
    { url, label: `${t.name}: from behind`, cam: [160, 80, t.far * 0.7, t.full], light: "study" },
    ...t.clips.map(([clip, at]): View => ({
      url,
      label: `${t.name}: ${clip}`,
      clip,
      t: at,
      cam: [70, 80, t.far * 0.8, t.full],
      light: "study",
    })),
  ];
}

const page3d = await open3dPage(Number(process.env.FORGE_3D_PORT ?? 5193));
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 700, height: 520 } });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`${page3d.url}/wexley-models.html`);
  await page.waitForFunction(
    () => (window as unknown as { wexley?: { ready: boolean } }).wexley?.ready,
    null,
    { timeout: 120000 },
  );
  const dir = resolve(root, ".forge/sheets");
  mkdirSync(dir, { recursive: true });
  const which = process.argv.slice(2);
  for (const t of THREATS.filter((x) => !which.length || which.includes(x.id))) {
    const views = threatViews(t);
    const png = await page.evaluate(
      ([title, v]) =>
        (
          window as unknown as {
            wexley: { sheet(a: string, b: unknown[], c: number): Promise<string> };
          }
        ).wexley.sheet(title, v, 4),
      [`Wexley Hall: ${t.name}`, views] as const,
    );
    const file = resolve(dir, `wexley13c-threat-${t.id}.png`);
    writeFileSync(file, Buffer.from(png.slice(png.indexOf(",") + 1), "base64"));
    console.log(file);
  }
} finally {
  await browser.close();
  page3d.close();
}
