/**
 * Golden scene hashes (session 13d, decision 9): Lumi, Tansy and the shooter fixture send exactly
 * the scenes they sent before the art-style work. Each run steps the game with fixed presses from
 * a fresh save, then starts a few levels and lets the game's own pilot play, hashing every scene
 * it sends. A changed hash means a game's scenes changed: fix the code, don't refresh the hashes.
 * `FORGE_UPDATE_GOLDEN=1` writes them (only when a change to the scenes is meant).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type Bundle,
  type GameInstance,
  NO_BUTTONS,
  type PadState,
  type RuntimeContext,
  createAdventureRuntime,
  createPlatformerRuntime,
  createShooterRuntime,
  defineAdventure,
  definePlatformer,
  defineShooter,
} from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";
import { fixtureContext } from "../game-lib/src/shooter/fixture.ts";

const GOLDEN = resolve("tests/golden/scene-hashes.json");
const update = process.env.FORGE_UPDATE_GOLDEN === "1";
const golden: Record<string, string> = existsSync(GOLDEN)
  ? (JSON.parse(readFileSync(GOLDEN, "utf8")) as Record<string, string>)
  : {};
const found: Record<string, string> = {};

async function bundleOf(id: string): Promise<Bundle> {
  const r = await buildBundle(readGameFolder(resolve("games", id)));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  return r.bundle;
}

function ctxOf(
  definition: unknown,
  data: Record<string, unknown>,
  schemas: Record<string, string>,
  text: Record<string, string>,
): RuntimeContext {
  return {
    definition,
    data,
    schemas,
    textKeys: new Set(Object.keys(text)),
    textLengths: Object.fromEntries(Object.entries(text).map(([k, v]) => [k, v.length])),
    save: null,
    seed: 1,
    assist: { invulnerable: true },
    maxSaveBytes: 4096,
  };
}
const fromBundle = (definition: unknown, b: Bundle): RuntimeContext =>
  ctxOf(
    definition,
    b.data as Record<string, unknown>,
    Object.fromEntries(Object.entries(b.manifest.data).map(([p, d]) => [p, d.schema])),
    b.text as Record<string, string>,
  );

/** A press of A (and Start) every so often, to walk through the title and the story. */
const pressAt = (i: number): PadState =>
  i % 40 === 20 ? { ...NO_BUTTONS, a: true, start: i % 120 === 20 } : NO_BUTTONS;

function hashRun(make: () => GameInstance, levels: number, steps: number): string {
  const h = createHash("sha256");
  const flow = make();
  for (let i = 0; i < 1200; i++) {
    for (const s of flow.step(pressAt(i)).scenes) h.update(JSON.stringify(s));
  }
  const inst = make();
  for (const level of inst.test.levels().slice(0, levels)) {
    inst.test.start(level, { seed: 1, assist: { invulnerable: true } });
    for (let i = 0; i < steps; i++) {
      inst.test.step(inst.test.pilot());
      if (i % 5 === 0) h.update(JSON.stringify(inst.test.scene()));
    }
  }
  return h.digest("hex");
}

function expectGolden(name: string, hash: string): void {
  found[name] = hash;
  if (update || !(name in golden)) {
    writeFileSync(GOLDEN, `${JSON.stringify({ ...golden, ...found }, null, 2)}\n`);
    return;
  }
  expect(hash, `${name}'s scenes changed`).toBe(golden[name]);
}

describe("golden scenes (the old look sends the same scenes)", () => {
  it("Lumi", async () => {
    const b = await bundleOf("lumi");
    const def = definePlatformer({ player: "lumi", intro: "intro", ending: "ending" });
    expectGolden(
      "lumi",
      hashRun(() => createPlatformerRuntime(fromBundle(def, b)), 3, 900),
    );
  }, 120_000);

  it("Tansy", async () => {
    const b = await bundleOf("tansy");
    const def = defineAdventure({ hero: "tansy", intro: "intro", ending: "ending" });
    expectGolden(
      "tansy",
      hashRun(() => createAdventureRuntime(fromBundle(def, b)), 2, 900),
    );
  }, 120_000);

  it("the shooter fixture", () => {
    const fx = fixtureContext();
    const def = defineShooter({ craft: "craft", intro: "intro", ending: "ending" });
    expectGolden(
      "shooter-fixture",
      hashRun(() => createShooterRuntime(ctxOf(def, fx.data, fx.schemas, fx.text)), 2, 1500),
    );
  }, 120_000);
});
