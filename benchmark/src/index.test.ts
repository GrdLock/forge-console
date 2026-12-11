import { AiError, type AiService, NO_COST, type Plan } from "@forge/ai-service";
import { type Recipe, SAMPLES, TEMPLATES, validateRecipe } from "@forge/game-kit";
import { describe, expect, it } from "vitest";
import { MODULE_NAME } from "./index.ts";
import { compareRuns, toMarkdown, type SavedRun } from "./report.ts";
import { type BenchmarkRequest, REQUESTS, coreRequests, stretchRequests } from "./requests.ts";
import { type RequestResult, runBenchmark } from "./run.ts";
import { GATE, summarize } from "./score.ts";

const recipe = (json: unknown): Recipe => {
  const v = validateRecipe(json);
  if (!v.ok) throw new Error("bad sample");
  return v.recipe;
};
const cost = (usd: number) => ({ ...NO_COST, usd, turns: 2 });

/** A service that answers every request with a template, or fails as told. */
function fakeService(
  fail: Record<string, { at: "plan" | "build"; kind: "blocked" | "invalid-after-retries" }> = {},
): AiService {
  const pick = (text: string) =>
    /kart|race|drive/i.test(text)
      ? "kart-racer"
      : /walk|maze|key|gate|guard|beetle|forest|survive|beach/i.test(text)
        ? "topdown-adventure"
        : "platformer-3d";
  const failing = (text: string) => REQUESTS.find((r) => r.request === text || r.id === text);
  return {
    async plan(request) {
      const f = fail[failing(request)?.id ?? ""];
      if (f?.at === "plan") throw new AiError(f.kind, "stopped", cost(0.01));
      const plan: Plan = { template: pick(request), title: request.slice(0, 30), summary: request };
      return {
        result: plan,
        cost: cost(0.02),
        provider: "fake:model",
        filter: { allowed: true, reasons: [] },
        log: [],
      };
    },
    async build(plan) {
      const f = fail[failing(plan.summary)?.id ?? ""];
      if (f?.at === "build") throw new AiError(f.kind, "no luck", cost(0.05));
      return {
        result: recipe(TEMPLATES[plan.template]),
        cost: cost(0.1),
        provider: "fake:model",
        filter: { allowed: true, reasons: [] },
        log: [],
      };
    },
    async refine() {
      throw new Error("not used");
    },
  };
}

describe("@forge/benchmark", () => {
  it("loads", () => expect(MODULE_NAME).toBe("@forge/benchmark"));
});

describe("requests", () => {
  it("has 20 core and 5 stretch requests with unique ids", () => {
    expect(coreRequests()).toHaveLength(20);
    expect(stretchRequests()).toHaveLength(5);
    expect(new Set(REQUESTS.map((r) => r.id)).size).toBe(REQUESTS.length);
    for (const r of REQUESTS) expect(r.checks.length).toBeGreaterThan(0);
  });

  it("every check runs on every template and sample without throwing", () => {
    for (const json of Object.values({ ...TEMPLATES, ...SAMPLES }))
      for (const r of REQUESTS)
        for (const c of r.checks) expect(typeof c.test(recipe(json) as never)).toBe("boolean");
  });

  it("the samples fit the requests they were made for", () => {
    const fits = (id: string, sample: string) =>
      REQUESTS.find((r) => r.id === id)!
        .checks.filter((c) => !c.test(recipe(SAMPLES[sample]) as never))
        .map((c) => c.name);
    expect(fits("cat-fish", "cat-cloud-jump")).toEqual([]);
    expect(fits("star-drive", "beach-kart-race")).toContain("goal is goal.collect");
  });

  it("format 1 games have few stretch features", () => {
    const shop = REQUESTS.find((r) => r.id === "shop-levels")!;
    const passed = shop.checks.filter((c) => c.test(recipe(SAMPLES["cat-cloud-jump"]) as never));
    expect(passed).toEqual([]);
  });
});

describe("runBenchmark", () => {
  const only = (...ids: string[]): BenchmarkRequest[] => REQUESTS.filter((r) => ids.includes(r.id));

  it("plans, builds and tests each request, keeping request order", async () => {
    let t = 0;
    const results = await runBenchmark({
      service: fakeService(),
      requests: only("cat-fish", "key-gate", "beach-race"),
      concurrency: 3,
      clock: () => (t += 5),
    });
    expect(results.map((r) => r.id)).toEqual(["cat-fish", "key-gate", "beach-race"]);
    for (const r of results) {
      expect(r.stage).toBe("done");
      expect(r.playable).toBe(true);
      expect(r.cost.usd).toBeCloseTo(0.12);
      expect(r.provider).toBe("fake:model");
      expect(r.seconds).toBeGreaterThan(0);
    }
    expect(results[1]!.checks).toEqual([
      { name: "player is player.topdown", passed: true },
      { name: "at least 3 pickups showing lib:key", passed: true },
      { name: "a rule that does despawn", passed: true },
    ]);
  });

  it("records where and why a request stopped, with what it cost so far", async () => {
    const results = await runBenchmark({
      service: fakeService({
        "cat-fish": { at: "plan", kind: "blocked" },
        "key-gate": { at: "build", kind: "invalid-after-retries" },
      }),
      requests: only("cat-fish", "key-gate"),
    });
    expect(results[0]).toMatchObject({
      stage: "plan",
      playable: false,
      error: { kind: "blocked" },
    });
    expect(results[0]!.cost.usd).toBeCloseTo(0.01);
    expect(results[1]).toMatchObject({
      stage: "build",
      error: { kind: "invalid-after-retries" },
    });
    expect(results[1]!.cost.usd).toBeCloseTo(0.07);
  });

  it("a game the bot rejects is built but not playable", async () => {
    const [r] = await runBenchmark({
      service: fakeService(),
      requests: only("cat-fish"),
      test: () => ({
        ok: false,
        findings: [{ kind: "softlock", message: "stuck" }],
        notes: [],
        stats: { frames: 1, outcome: "running", wonAt: null, areas: 1 },
      }),
    });
    expect(r).toMatchObject({ stage: "done", playable: false, findings: [{ kind: "softlock" }] });
  });
});

describe("scoring and reports", () => {
  const result = (over: Partial<RequestResult>): RequestResult => ({
    id: "x",
    tier: "core",
    mode: "kid",
    request: "x",
    stage: "done",
    error: null,
    plan: null,
    playable: true,
    findings: [],
    notes: [],
    checks: [
      { name: "a", passed: true },
      { name: "b", passed: false },
    ],
    cost: cost(0.1),
    seconds: 20,
    provider: "fake",
    recipe: null,
    ...over,
  });

  it("scores the core tier against the gate", () => {
    const results = Array.from({ length: 20 }, (_, i) =>
      result({ id: `c${i}`, playable: i < GATE, seconds: i * 3 }),
    );
    const s = summarize(results);
    expect(s.gate).toBe(true);
    expect(s.core).toMatchObject({ requests: 20, playable: 16, passRate: 80, score: 40 });
    expect(s.core!.usdPerGame).toBeCloseTo(0.1);
    expect(s.core!.usdPerPlayable).toBeCloseTo(0.125);
    expect(s.core!.medianSeconds).toBe(30);
    expect(s.core!.underTarget).toBe(11);
    expect(s.core!.failures).toEqual({ "bot: unknown": 4 });
    expect(summarize(results.slice(1)).gate).toBeNull();
  });

  it("scores stretch features only for playable games", () => {
    const s = summarize([
      result({ tier: "stretch", checks: [{ name: "a", passed: true }] }),
      result({ tier: "stretch", playable: false, checks: [{ name: "a", passed: true }] }),
    ]);
    expect(s.stretch!.score).toBe(50);
    expect(s.core).toBeNull();
  });

  it("writes a readable report and a comparison table", () => {
    const run: SavedRun = {
      info: {
        id: "run-1",
        date: "2026-12-11T00:00:00Z",
        provider: "fake",
        model: "m",
        formatVersion: 1,
      },
      summary: summarize([
        result({}),
        result({
          id: "y",
          playable: false,
          error: { kind: "blocked", message: "no | way" },
          stage: "plan",
        }),
      ]),
      results: [],
    };
    const md = toMarkdown({ ...run, results: [result({})] });
    expect(md).toMatch(/Playable: \*\*1 \/ 2\*\*/);
    expect(md).toMatch(/plan: blocked × 1/);
    expect(md).toMatch(/\| x \| core \| kid \| yes \| 1\/2 \|/);
    expect(compareRuns([run])).toMatch(/\| run-1 \| fake m \| 1 \| 1\/2 \|/);
  });
});
