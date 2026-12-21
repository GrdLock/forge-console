import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ui = (f: string) => readFileSync(new URL(`../ui/${f}`, import.meta.url), "utf8");

describe("the launcher's look (session 17b)", () => {
  it("keeps the carousel cheap: transforms only, no reflect, no script-driven animation", () => {
    for (const f of ["home.ts", "theme.css"]) {
      const text = ui(f);
      expect(text, f).not.toMatch(/-webkit-box-reflect/);
      expect(text, f).not.toMatch(/requestAnimationFrame|setInterval/);
    }
  });

  it("loads fonts only from the library's files, never from the web", () => {
    const css = ui("theme.css");
    const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!.replace(/["']/g, ""));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u, u).toMatch(/^\.\.\/\.\.\/assets\/library\/fonts\/[\w-]+\.ttf$/);
    for (const f of ["index.html", "theme.css", "home.ts", "create.ts", "making.ts"])
      expect(ui(f), f).not.toMatch(/fonts\.googleapis|fonts\.gstatic|https?:\/\//);
  });

  it("does not make cartoon the first or the default look", () => {
    const create = ui("create.ts");
    expect(create).toContain('style: "auto"');
    expect(create).not.toMatch(/style:\s*"cartoon"/);
  });
});
