/* eslint-disable @typescript-eslint/no-explicit-any -- tests poke at bundles as loose JSON */
import { describe, expect, it } from "vitest";
import { tinyBundle, tinyFolder } from "../testing-bundle.ts";
import { buildBundle } from "../build/bundle.ts";
import { checkPackage, collectPackageText, stringsThatCouldBeText } from "./load.ts";
import { PACKAGE_LIMITS } from "./limits.ts";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const mutate = async (fn: (b: Record<string, any>) => void) => {
  const b = clone(await tinyBundle()) as Record<string, any>;
  fn(b);
  return checkPackage(b);
};
const failsWith = (r: Awaited<ReturnType<typeof checkPackage>>, re: RegExp) => {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.errors.join("\n")).toMatch(re);
};

describe("the package loader", () => {
  it("accepts a good bundle", async () => {
    expect((await checkPackage(await tinyBundle())).ok).toBe(true);
  });

  it("10. refuses unknown manifest fields and a wrong format", async () => {
    failsWith(await mutate((b) => (b.manifest.sneaky = 1)), /manifest/);
    failsWith(await mutate((b) => (b.manifest.format = "game/2")), /manifest/);
    expect((await checkPackage({ format: "other" })).ok).toBe(false);
    expect((await checkPackage(null)).ok).toBe(false);
  });

  it("11. refuses each limit at one over", async () => {
    failsWith(
      await mutate((b) => (b.manifest.title = "x".repeat(PACKAGE_LIMITS.title + 1))),
      /title/,
    );
    failsWith(
      await mutate((b) => (b.text["hud.big"] = "x".repeat(PACKAGE_LIMITS.textBytes))),
      /text.json is too big/,
    );
    failsWith(
      await mutate((b) => {
        for (let i = 0; i <= PACKAGE_LIMITS.textKeys; i++) b.text[`k${i}`] = "a";
      }),
      /too many text keys/,
    );
    failsWith(
      await mutate((b) => (b.code = "x".repeat(PACKAGE_LIMITS.codeBytes + 1))),
      /game.js is too big/,
    );
    failsWith(
      await mutate(
        (b) => (b.data["data/looks.json"] = { pad: "x".repeat(PACKAGE_LIMITS.dataFileBytes) }),
      ),
      /too big/,
    );
    failsWith(await mutate((b) => (b.assets.extra = "AAAA")), /not in the manifest/);
    failsWith(
      await mutate((b) => (b.manifest.save.maxBytes = PACKAGE_LIMITS.saveBytes + 1)),
      /manifest/,
    );
  });

  it("12. refuses a changed module, data file or game.js", async () => {
    failsWith(
      await mutate((b) => (b.sources["src/main.ts"] += "\n")),
      /module src\/main.ts was changed/,
    );
    failsWith(await mutate((b) => (b.code += "\n")), /game.js was changed/);
    failsWith(await mutate((b) => (b.data["data/looks.json"].dot.size = [1, 1])), /was changed/);
  });

  it("13. refuses a data file that fails its schema", async () => {
    const folder = tinyFolder({
      data: { "data/looks.json": { dot: { size: [1, 1], parts: [] } } },
    });
    const r = await buildBundle(folder);
    expect(r.errors.join()).toMatch(/data\/looks.json/);
  });

  it("14. refuses a newer library major or minor", async () => {
    const r = await buildBundle(
      tinyFolder({ manifest: { ...tinyFolder().manifest, library: "2.0" } }),
    );
    expect(r.errors.join()).toMatch(/library/);
    const r2 = await buildBundle(
      tinyFolder({ manifest: { ...tinyFolder().manifest, library: "1.9" } }),
    );
    expect(r2.errors.join()).toMatch(/library/);
  });

  it("15. refuses a manifest title or description that differs from text.json", async () => {
    failsWith(await mutate((b) => (b.text["game.title"] = "Other")), /title/);
    failsWith(await mutate((b) => (b.text["game.description"] = "Other")), /description/);
  });

  it("16. collectPackageText has every string a player can see, and data can't hide text", async () => {
    const b = await tinyBundle();
    const all = collectPackageText(b);
    for (const v of Object.values(b.text)) expect(all).toContain(v);
    expect(all).toContain(b.manifest.title);
    // Data may hold ids, keys and colours, never a sentence.
    expect(Object.values(b.data).flatMap((v) => stringsThatCouldBeText(v))).toEqual([]);
    expect(stringsThatCouldBeText({ a: "Hello there" })).toEqual(["Hello there"]);
    expect(stringsThatCouldBeText({ "Hello there": 1 })).toEqual(["Hello there"]);
    expect(stringsThatCouldBeText({ rows: ["#..^ P"] })).toEqual([]);
    failsWith(
      await mutate((b2) => {
        b2.data["data/looks.json"].dot.note = "Hi kids";
      }),
      /./,
    );
  });

  it("17. ignores madeIn in a bundle: the shell sets it", async () => {
    const b = clone(await tinyBundle()) as Record<string, any>;
    b.manifest.madeIn = "adult";
    const r = await checkPackage(b);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.bundle.manifest.madeIn).toBeUndefined();
  });
});
