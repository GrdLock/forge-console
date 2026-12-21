import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DATA_SCHEMAS, shooter as sh } from "@forge/game-lib";
import { testDesign } from "../../testing/design.ts";
import { newDraft } from "../draft.ts";
import { shooterFamily } from "./shooter.ts";

const world = DATA_SCHEMAS["shooter.world"]! as {
  parse(v: unknown): { stages: string[]; map: Record<string, [number, number]> };
};

const draftWith = (n: number) => {
  const d = newDraft({
    id: "t",
    family: "shooter",
    dimension: "2d",
    library: shooterFamily.library,
    mode: "adult",
    content: {
      scary: 0,
      violence: 0,
      jumpScares: 0,
      cartoonViolence: 0,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    },
  });
  for (let i = 0; i < n; i++)
    d.files[shooterFamily.levelPath(i, `s${i}`)] = {
      schema: "shooter.stage",
      value: { rows: Array.from({ length: 200 }, () => " ".repeat(24)) },
    };
  return d;
};

/** Sparkwing's own files as the check sees a bundle (no build needed). */
function sparkwing() {
  const root = join(import.meta.dirname, "../../../../games/sparkwing");
  const manifest = JSON.parse(readFileSync(join(root, "forge-game.json"), "utf8")) as {
    data: Record<string, { schema: string }>;
  };
  const data = Object.fromEntries(
    Object.keys(manifest.data).map((p) => [p, JSON.parse(readFileSync(join(root, p), "utf8"))]),
  );
  return {
    manifest,
    data,
    text: JSON.parse(readFileSync(join(root, "text.json"), "utf8")) as Record<string, string>,
    code: readFileSync(join(root, "src/main.ts"), "utf8"),
  };
}

describe("the shooter family", () => {
  it("writes a world file the schema takes: the stages in order, a map and the title scene", () => {
    const value = shooterFamily.orderFiles(testDesign(), draftWith(4))["data/world.json"]!.value;
    const w = world.parse(value);
    expect(w.stages).toEqual(["01-s0", "02-s1", "03-s2", "04-s3"]);
    expect(Object.keys(w.map)).toEqual(w.stages);
    expect(shooterFamily.orderFiles(testDesign(), draftWith(0))).toEqual({});
  });

  it("checks a package with the library's stage check (Sparkwing passes)", () => {
    expect(shooterFamily.familyProblems(sparkwing() as never)).toEqual([]);
  });

  it("lets a foundation with no stages yet through (the world file comes with the stages)", () => {
    const s = sparkwing();
    for (const [p, d] of Object.entries(s.manifest.data))
      if (d.schema === "shooter.stage" || d.schema === "shooter.world") {
        delete s.manifest.data[p];
        delete (s.data as Record<string, unknown>)[p];
      }
    expect(shooterFamily.familyProblems(s as never)).toEqual([]);
  });

  it("finds what a broken one lacks", () => {
    const s = sparkwing();
    delete (s.data as Record<string, unknown>)["data/bosses.json"];
    expect(shooterFamily.familyProblems(s as never).length).toBeGreaterThan(0);
  });

  it("asks for the runtime's text keys and callsigns, and gives a stage its band", () => {
    expect(shooterFamily.requiredText(draftWith(0))).toContain("cs.12");
    expect(shooterFamily.depthTargets(3)).toMatch(/22 waves/);
  });
});

describe("shooter signatures", () => {
  it("offers the design only signatures the library knows and a boss fight can use", () => {
    // a boss with every phase and part, so only the signature decides
    const any = {
      parts: ["core", "armour", "shell"].map((role) => ({ role })),
      phases: ["launch", "burrow", "shell", "floe"].map((mode) => ({ mode, launch: [{}] })),
    };
    for (const s of shooterFamily.signatures) {
      expect(sh.SIGNATURES).toContain(s);
      expect(sh.bossCannotUse(any, s)).toBeNull();
    }
    const left = sh.SIGNATURES.filter((s) => !shooterFamily.signatures.includes(s));
    for (const s of left) expect(sh.bossCannotUse(any, s)).not.toBeNull();
  });
});
