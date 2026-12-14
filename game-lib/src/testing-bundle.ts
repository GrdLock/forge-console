/** A tiny valid game folder for tests of the loader, the checks and the hosts. */
import { type GameFolder, buildBundle } from "./build/bundle.ts";

export const tinyFolder = (over: Partial<GameFolder> = {}): GameFolder => ({
  manifest: {
    format: "game/1",
    id: "tiny",
    title: "Tiny",
    description: "A tiny test game.",
    dimension: "2d",
    family: "custom",
    library: "1.0",
    entry: "src/main.ts",
    modules: [{ path: "src/main.ts" }],
    data: { "data/looks.json": { schema: "looks" } },
    assets: {},
    save: { maxBytes: 4096 },
    content: { scary: 0, violence: 0 },
  },
  text: { "game.title": "Tiny", "game.description": "A tiny test game.", "hud.hello": "Hello" },
  data: {
    "data/looks.json": {
      dot: {
        size: [0.5, 0.5],
        parts: [{ shapes: [{ t: "circle", x: 0, y: -0.5, r: 0.5, fill: "#ff0000" }] }],
      },
    },
  },
  sources: { "src/main.ts": 'const answer = 42;\nexport default { answer, key: "hud.hello" };\n' },
  ...over,
});

export async function tinyBundle(over: Partial<GameFolder> = {}) {
  const r = await buildBundle(tinyFolder(over));
  if (!r.bundle) throw new Error(`tiny bundle failed: ${r.errors.join("; ")}`);
  return r.bundle;
}

export { makeTestGlb } from "./package/glb-fixture.ts";
