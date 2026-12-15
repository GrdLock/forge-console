/**
 * A small game of its own for tests (session 14b): the example in the library's guide, read out of
 * the guide itself, so the tests prove that what the AI is shown compiles, plays and passes.
 */
import { guideSection } from "../prompts/guide.ts";
import type { Design } from "../make/design.ts";
import { testDesign } from "./design.ts";
import type { Call } from "./scripted-tasks.ts";

export function guideExample(): string {
  const text = guideSection("The contract (`defineGame`)");
  const code = /```ts\n([\s\S]*?)\n```/.exec(text)?.[1];
  if (!code) throw new Error("the guide's example is gone");
  return code;
}

export function plumDesign(over: Partial<Design> = {}): Design {
  const level = (id: string, name: string, challenge: number) => ({
    id,
    name,
    challenge,
    signature: "falling",
    setPiece: "a shower of plums",
    twist: "they fall faster",
    notes: "speed and gap",
  });
  return testDesign({
    title: "Plum Catch",
    premise: "Catch the plums the wind shakes from the trees before they land.",
    summary: "Run under falling plums and dodge the stones. Want that?",
    fit: { coreLoop: "Run left and right to catch what falls.", why: "No family catches things." },
    family: "custom",
    cast: [],
    levels: [
      level("orchard", "The Orchard", 1),
      level("windy-hill", "Windy Hill", 2),
      level("storm", "The Storm", 3),
    ],
    music: [],
    custom: {
      dimension: "2d",
      camera: "a still view of the orchard",
      goal: "win",
      controls: [
        { button: "left", does: "Run" },
        { button: "right", does: "Run" },
        { button: "a", does: "Dash" },
      ],
      rules: ["Plums give ten points.", "A stone takes a heart.", "Two hundred points win."],
      mechanics: [
        { id: "falling", what: "plums and stones fall", from: "orchard" },
        { id: "wind", what: "they fall faster", from: "windy-hill" },
      ],
      pilot: { kind: "code", how: "run to the lowest plum" },
      facts: ["points", "hearts"],
    },
    sheet: {
      looks: [
        { id: "picker", what: "a child with a basket", w: 1, h: 1.6 },
        { id: "plum", what: "a purple plum", w: 0.8, h: 0.8 },
        { id: "rock", what: "a grey stone", w: 0.8, h: 0.8 },
        { id: "heart", what: "a red heart", w: 1, h: 1 },
      ],
      themes: [],
      backgrounds: [{ id: "orchard", what: "fruit trees on a hill" }],
      models: [],
      environments: [],
      sounds: [],
      songs: [{ id: "harvest", what: "a cheerful tune" }],
    },
    ...over,
  });
}

/** The rules task: the guide's code with this design's levels, its words and level 1. */
export function coreCalls(source = guideExample()): Call[] {
  return [
    [
      "write_text",
      {
        entries: {
          "ctl.run": "Run",
          "ctl.dash": "Dash",
          "hud.plus": "+{0}",
          "hud.points": "{0} of {1}",
        },
      },
    ],
    [
      "write_code",
      {
        path: "src/main.ts",
        source: source.replace(
          'levels: ["01-orchard", "02-windy-hill"]',
          'levels: ["01-orchard", "02-windy-hill", "03-storm"]',
        ),
      },
    ],
    ["write_data", { path: "data/levels/01-orchard.json", json: { speed: 5, target: 140 } }],
    ["try_game", {}],
    ["submit_core", {}],
  ];
}

const box = (fill: string, w: number, h: number) => ({
  size: [w / 2, h],
  parts: [{ shapes: [{ t: "ellipse", x: 0, y: -h / 2, rx: w / 2, ry: h / 2, fill }] }],
});

/** The art task: every entry of the sheet. */
export function artCalls(): Call[] {
  return [
    [
      "write_art",
      {
        kind: "looks",
        entries: {
          picker: box("#c9a227", 1, 1.6),
          plum: box("#7a2e6e", 0.8, 0.8),
          rock: box("#8a8f99", 0.8, 0.8),
          heart: box("#cc3344", 1, 1),
        },
      },
    ],
    [
      "write_art",
      { kind: "backgrounds", entries: { orchard: { sky: ["#88bbee", "#ddeeff"], layers: [] } } },
    ],
    [
      "write_art",
      {
        kind: "songs",
        entries: {
          harvest: {
            tempo: 120,
            patterns: { a: { pluck: [60, 0, 64, 0, 67, 0, 64, 0, 60, 0, 64, 0, 67, 0, 64, 0] } },
            order: ["a"],
          },
        },
      },
    ],
    ["submit_art", {}],
  ];
}

/** A level task: the level its prompt asks for, as data. */
export function levelCalls(prompt: string, json: object = { speed: 6, target: 180 }): Call[] {
  const path = /Write it to (data\/levels\/[a-z0-9.-]+\.json)/.exec(prompt)![1]!;
  return [
    ["write_data", { path, json }],
    ["playtest_level", {}],
    ["submit_level", {}],
  ];
}
