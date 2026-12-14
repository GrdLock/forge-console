import { describe, expect, it } from "vitest";
import { typecheckModules } from "./typecheck.ts";

describe("type check of a package's code", () => {
  it("passes a platformer's define call", () => {
    expect(
      typecheckModules({
        "src/main.ts": `import { definePlatformer } from "forge:lib";\nexport default definePlatformer({ player: "knight", intro: "intro" });\n`,
      }),
    ).toEqual([]);
  });

  it("names a misspelt option with its line", () => {
    const problems = typecheckModules({
      "src/main.ts": `import { definePlatformer } from "forge:lib";\n\nexport default definePlatformer({ plyer: "knight" });\n`,
    });
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toMatchObject({ file: "src/main.ts", line: 3 });
    expect(problems.map((p) => p.message).join(" ")).toMatch(/plyer/);
  });

  it("refuses a function the library doesn't have", () => {
    const problems = typecheckModules({
      "src/main.ts": `import { definePuzzle } from "forge:lib";\nexport default definePuzzle({});\n`,
    });
    expect(problems.map((p) => p.message).join(" ")).toMatch(/definePuzzle/);
  });

  it("follows the game's own modules", () => {
    expect(
      typecheckModules({
        "src/main.ts": `import { defineShooter } from "forge:lib";\nimport { craft } from "./ids.ts";\nexport default defineShooter({ craft });\n`,
        "src/ids.ts": `export const craft = "kestrel";\n`,
      }),
    ).toEqual([]);
    const wrong = typecheckModules({
      "src/main.ts": `import { defineShooter } from "forge:lib";\nimport { craft } from "./ids.ts";\nexport default defineShooter({ craft });\n`,
      "src/ids.ts": `export const craft = 3;\n`,
    });
    expect(wrong.length).toBeGreaterThan(0);
  });
});
