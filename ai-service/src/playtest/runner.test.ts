import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { assemble } from "../make/assemble.ts";
import { platformer } from "../make/families/platformer.ts";
import { testDesign } from "../testing/design.ts";
import { platformerDraft } from "../testing/platformer-draft.ts";
import { type PlaytestChild, childPlaytester } from "./runner.ts";

async function bundleWith(main?: string) {
  const draft = platformerDraft(1);
  if (main) draft.sources["src/main.ts"] = main;
  const r = await assemble(draft, testDesign(), platformer);
  if (!r.bundle) throw new Error(r.problems.join("; "));
  return r.bundle;
}

describe("the playtest child (SES)", () => {
  it("plays a level under lockdown and reports it", async () => {
    const report = await childPlaytester().run({ bundle: await bundleWith() });
    expect(report.error).toBeUndefined();
    expect(report.reports[0]?.won).toBe(true);
  }, 60000);

  it("a game whose code throws is reported, not run", async () => {
    // compiles and passes the checks, but throws when loaded
    const bundle = await bundleWith(
      'import { definePlatformer } from "forge:lib";\nconst parts: number[] = [];\nparts.length = -1;\nexport default definePlatformer({ player: "knight" });\n',
    );
    const report = await childPlaytester().run({ bundle });
    expect(report.error).toMatch(/length|range/i);
  }, 60000);

  it("built-ins are frozen inside the child", async () => {
    const bundle = await bundleWith(
      'import { definePlatformer } from "forge:lib";\nconst m: { floor: unknown } = Math;\nm.floor = 0;\nexport default definePlatformer({ player: "knight" });\n',
    );
    const report = await childPlaytester().run({ bundle });
    expect(report.error).toBeDefined();
  }, 60000);

  it("a game stuck in a loop is stopped by its own work, long before the clock's limit", async () => {
    const bundle = await bundleWith(
      'import { definePlatformer } from "forge:lib";\nlet n = 1;\nwhile (n > 0) n = n === 1 ? 2 : 1;\nexport default definePlatformer({ player: "knight" });\n',
    );
    const began = Date.now();
    const report = await childPlaytester({ timeoutMs: () => 6000 }).run({ bundle });
    expect(report.error).toMatch(/longer than 6 s/);
    expect(Date.now() - began).toBeLessThan(22000);
  }, 60000);

  it("a child that never answers is stopped at the time limit", async () => {
    const silent = (): PlaytestChild => {
      const e = new EventEmitter();
      return Object.assign(e, { send: () => true, kill: () => true }) as unknown as PlaytestChild;
    };
    const report = await childPlaytester({ start: silent, timeoutMs: () => 50 }).run({
      bundle: await bundleWith(),
    });
    expect(report.error).toMatch(/longer than/);
  });

  it("a child that dies is reported", async () => {
    const dying = (): PlaytestChild => {
      const e = new EventEmitter();
      setTimeout(() => e.emit("exit", 9), 10);
      return Object.assign(e, { send: () => true, kill: () => true }) as unknown as PlaytestChild;
    };
    const report = await childPlaytester({ start: dying }).run({ bundle: await bundleWith() });
    expect(report.error).toMatch(/exit code 9/);
  });
});
