import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { readPng } from "@forge/game-lib";
import type { SandboxChild } from "../sandbox/launch.ts";
import { PAINTER_EXAMPLE } from "../prompts/painter.ts";
import { checkPainter } from "./check.ts";
import type { PaintJob } from "./core.ts";
import { painterPool } from "./runner.ts";

const job = (id: string, body: string): PaintJob => ({
  id,
  source: `function paint(art) {\n${body}\n}`,
  width: 60,
  height: 90,
  scale: 2,
  seed: 1,
  style: { medium: "gouache", line: 1.5 },
});
const DOT = 'art.shape(art.ellipse(30, 40, 10, 10), { color: "#808080" });';

describe("the painter child (SES)", () => {
  it("paints the guide's own example and gives a real PNG", async () => {
    const source = PAINTER_EXAMPLE.slice(PAINTER_EXAMPLE.indexOf("function paint"));
    expect(checkPainter(source)).toEqual([]);
    const [p] = await painterPool().paint([{ ...job("lantern", ""), source }]);
    expect(p?.error).toBeUndefined();
    expect(readPng(p!.png!)).toMatchObject({ width: p!.w, height: p!.h });
  }, 60000);

  it("gives the code nothing but the kit: no process, files, network, clock or chance", async () => {
    const probes = ["process", "require", "fetch", "Worker", "WebAssembly", "console"];
    const out = await painterPool().paint([
      ...probes.map((p) =>
        job(p, `if (typeof ${p} !== "undefined") throw new Error("leak"); ${DOT}`),
      ),
      job("chance", `${DOT} Math.random();`),
      job("clock", `${DOT} Date.now();`),
      job("escape", `${DOT} art.shape.constructor("return process")();`),
      job("frozen", `${DOT} art.shape = 1;`),
      job("other-job", `${DOT} Object.prototype.bad = 1;`),
    ]);
    for (const p of probes) expect(out.find((o) => o.id === p)?.error, p).toBeUndefined();
    for (const id of ["chance", "clock", "escape", "frozen", "other-job"])
      expect(out.find((o) => o.id === id)?.error, id).toBeDefined();
  }, 60000);

  it("stops endless code, and the picture beside it still comes", async () => {
    const out = await painterPool({ jobMs: 1500, workers: 2 }).paint([
      job("stuck", "let n = 1; while (n > 0) n = n === 1 ? 2 : 1;"),
      job("fine", DOT),
    ]);
    expect(out[0]?.error).toMatch(/too long/);
    expect(out[1]?.error).toBeUndefined();
  }, 60000);

  it("takes nothing from a child that isn't the picture it says", async () => {
    const liar = (): SandboxChild => {
      const e = new EventEmitter();
      return Object.assign(e, {
        kill: () => true,
        send: () => {
          const part = { name: "main", z: 0, pivot: [0, 0], box: [0, 0, 1, 1], cell: [0, 0, 4, 4] };
          e.emit("message", { id: "a", w: 4, h: 4, png: new Uint8Array(90), parts: [part] });
          e.emit("message", { id: "not-asked-for", parts: [] });
          e.emit("message", { end: true });
        },
      }) as unknown as SandboxChild;
    };
    const out = await painterPool({ start: liar }).paint([job("a", DOT)]);
    expect(out).toEqual([{ id: "a", w: 0, h: 0, parts: [], error: "the picture is damaged" }]);
  });

  it("every child for AI-written code starts in one place, so one wrap covers both", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    for (const f of ["runner.ts", "../playtest/runner.ts"]) {
      const s = readFileSync(resolve(here, f), "utf8");
      expect(s).toContain("startSandbox(");
      expect(s).not.toContain("node:child_process");
    }
  });
});

describe("the painter check", () => {
  it("lets path data, ids and colours through, and no words", () => {
    const ok = (body: string) => checkPainter(`function paint(art) {\n${body}\n}`);
    expect(ok('art.path("M10 20 C1,2 3-4 5.5 6 Z"); art.shape(1, { color: "$tint" });')).toEqual(
      [],
    );
    expect(ok('const a = "Hello there";')[0]).toMatch(/string/);
    expect(ok("const a = `x`;")[0]).toMatch(/template/);
    expect(ok('fetch("x");')[0]).toMatch(/fetch/);
    expect(ok('import("fs");').length).toBeGreaterThan(0);
    expect(checkPainter("const x = 1;")[0]).toMatch(/function paint/);
  });
});
