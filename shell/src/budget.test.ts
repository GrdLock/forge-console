/** Session 17: the month's AI limit, what builds cost, and what a kid may and may not see of it. */
import { estimateBuild, roughMinutes } from "@forge/ai-service/estimate";
import type { JobPollData, RemoteMaker } from "@forge/ai-service/remote";
import { tinyBundle, tinyFolder } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { addSpend, loadSpend, monthOf } from "./adult-data.ts";
import { createShell } from "./shell.ts";

/** A maker whose jobs end on the second poll, reporting what they cost. */
async function costlyMaker(usd: number, family = "platformer") {
  const base = tinyFolder();
  const bundle = await tinyBundle({
    manifest: { ...base.manifest, title: "Tower Knight" },
    text: { ...base.text, "game.title": "Tower Knight" },
  });
  const started: { mode: unknown; profile?: string; maxUsd?: number }[] = [];
  let polls = 0;
  const maker: RemoteMaker = {
    drawn: async () => ({ picture: "", hashes: [] }),
    drawing: async () => ({ ok: true }),
    hero: async () => ({}),
    questions: async () => ({ questions: [] }),
    design: async () => ({
      design: { title: "Tower Knight", family, levels: [] },
      plan: { title: "Tower Knight", summary: "A knight climbs.", style: "pixel" },
    }),
    async start(mode, job) {
      started.push({
        mode,
        ...(job.profile ? { profile: job.profile } : {}),
        ...(job.maxUsd ? { maxUsd: job.maxUsd } : {}),
      });
      return { id: "job" };
    },
    async poll(_mode, id): Promise<JobPollData> {
      polls++;
      if (polls < 2) return { id, state: "running", events: [], next: 0 };
      return {
        id,
        state: "ready",
        events: [{ kind: "ready" }],
        next: 1,
        result: {
          bundle,
          report: {
            look: { matchesRequest: "yes" },
            fingerprint: { id: "x" },
            design: { title: "Tower Knight", levels: [] },
            cost: { usd },
          },
        },
      };
    },
    cancel: async () => undefined,
    shots: async () => undefined,
    jobs: async () => [],
  };
  return { maker, started };
}

async function shellWith(
  maker: RemoteMaker,
  platform = memoryPlatform(new Uint8Array(32).fill(7)),
) {
  const shell = await createShell({
    platform,
    maker,
    buildWait: async () => undefined,
    pinIterations: 2,
  });
  const call = async (type: string, fields: Record<string, unknown> = {}) =>
    (await shell.handle({ type, ...fields })) as {
      ok: boolean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each test reads its own fields
      data?: any;
      code?: string;
    };
  const ok = async (type: string, fields: Record<string, unknown> = {}) => {
    const r = await call(type, fields);
    if (!r.ok) throw new Error(`${type}: ${JSON.stringify(r)}`);
    return r.data;
  };
  return { shell, call, ok, platform };
}

const designFor = async (t: Awaited<ReturnType<typeof shellWith>>) =>
  (await t.ok("make.design", { request: "a knight game" })) as {
    designId: string;
    minutes: number;
  };

describe("the month's AI limit (adult)", () => {
  it("the default settings cover a Quick build of any family, and the estimate says so", async () => {
    for (const family of [
      "platformer",
      "racing",
      "adventure",
      "shooter",
      "horror",
      "custom",
      "x",
    ]) {
      const f = await costlyMaker(3, family);
      const t = await shellWith(f.maker);
      const plan = await designFor(t);
      const e = await t.ok("make.estimate", { designId: plan.designId });
      expect(e).toMatchObject({ profile: "quick", covered: true, monthlyCapUsd: 20, spentUsd: 0 });
      expect(e.perGameUsd).toBeCloseTo(6.97);
    }
  });

  it("flags a family that was never measured in the profile", async () => {
    const t = await shellWith((await costlyMaker(3, "horror")).maker);
    const plan = await designFor(t);
    expect((await t.ok("make.estimate", { designId: plan.designId })).measured).toBe(false);
    const t2 = await shellWith((await costlyMaker(3, "racing")).maker);
    const plan2 = await designFor(t2);
    expect((await t2.ok("make.estimate", { designId: plan2.designId })).measured).toBe(true);
  });

  it("refuses a build the limit doesn't cover, unless the adult says anyway", async () => {
    const f = await costlyMaker(3);
    const t = await shellWith(f.maker);
    await t.ok("settings.set", { monthlyCapUsd: 5 });
    const plan = await designFor(t);
    expect((await t.ok("make.estimate", { designId: plan.designId })).covered).toBe(false);
    const refused = await t.call("make.start", { designId: plan.designId });
    expect(refused).toMatchObject({ ok: false, code: "over-limit" });
    expect(f.started).toHaveLength(0);
    await t.ok("make.start", { designId: plan.designId, anyway: true });
    await t.shell.buildsIdle();
    expect(f.started).toHaveLength(1);
  });

  it("hands the AI service the per-game cap, so the limit is a real limit on the build", async () => {
    const f = await costlyMaker(3);
    const t = await shellWith(f.maker);
    const plan = await designFor(t);
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    expect(f.started[0]).toMatchObject({ profile: "quick", maxUsd: 6.97 });
    const g = await costlyMaker(3);
    const t2 = await shellWith(g.maker);
    await t2.ok("settings.set", { monthlyCapUsd: 100, gamesPerMonth: 2 });
    const plan2 = await designFor(t2);
    await t2.ok("make.start", { designId: plan2.designId });
    await t2.shell.buildsIdle();
    expect(g.started[0]!.maxUsd).toBe(50);
  });

  it("picks a cheaper or dearer profile for one game, and starts the build with it", async () => {
    const f = await costlyMaker(3);
    const t = await shellWith(f.maker);
    const plan = await designFor(t);
    const std = await t.ok("make.estimate", { designId: plan.designId, profile: "standard" });
    expect(std).toMatchObject({ profile: "standard", covered: false });
    await t.ok("make.start", { designId: plan.designId, profile: "standard", anyway: true });
    await t.shell.buildsIdle();
    expect(f.started[0]!.profile).toBe("standard");
  });

  it("gives one rough time everywhere: the plan, the estimate and the progress screen agree", async () => {
    const f = await costlyMaker(3);
    const t = await shellWith(f.maker);
    const plan = await designFor(t);
    const quick = await t.ok("make.estimate", { designId: plan.designId });
    const std = await t.ok("make.estimate", { designId: plan.designId, profile: "standard" });
    // the plan's figure is the adult's profile (quick); another profile changes it
    expect(plan.minutes).toBe(quick.minutes);
    expect(std.minutes).toBeGreaterThan(quick.minutes);
    expect(std.minutes).toBe(roughMinutes(estimateBuild("standard", "platformer")));
    const started = await t.ok("make.start", {
      designId: plan.designId,
      profile: "standard",
      anyway: true,
    });
    expect(started.build.minutes).toBe(std.minutes);
    const listed = await t.ok("make.builds", {});
    expect(listed.builds[0]!.minutes).toBe(std.minutes);
  });

  it("lists a finished game under the title the plan promised, not an id or a placeholder", async () => {
    const f = await costlyMaker(3);
    const t = await shellWith(f.maker);
    const plan = await designFor(t);
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    const titles = (await t.ok("games.list", {})).games.map((g: { title: string }) => g.title);
    expect(titles).toContain("Tower Knight");
  });

  it("counts what a build cost against the month, and leaves less for the next", async () => {
    const f = await costlyMaker(8.5);
    const t = await shellWith(f.maker);
    const plan = await designFor(t);
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    const next = await designFor(t);
    const e = await t.ok("make.estimate", { designId: next.designId });
    expect(e.spentUsd).toBe(8.5);
    expect(e.leftUsd).toBe(11.5);
    // 11.5 left is enough for a 6.97 game; one more big build and it is not
    expect(e.covered).toBe(true);
  });

  it("shows an adult what was spent this month, and refuses a kid", async () => {
    const f = await costlyMaker(2.5);
    const t = await shellWith(f.maker);
    expect(await t.ok("budget.get")).toMatchObject({ spentUsd: 0, monthlyCapUsd: 20 });
    const plan = await designFor(t);
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    expect(await t.ok("budget.get")).toMatchObject({ spentUsd: 2.5, profile: "quick" });
    await t.ok("pin.set", { pin: "1234" });
    await t.ok("mode.enterKid");
    expect(await t.call("budget.get")).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("validates the settings an adult sets", async () => {
    const t = await shellWith((await costlyMaker(1)).maker);
    for (const bad of [
      { buildProfile: "ultra" },
      { monthlyCapUsd: -1 },
      { monthlyCapUsd: 99999 },
      { monthlyCapUsd: "20" },
      { gamesPerMonth: 0 },
      { gamesPerMonth: 2.5 },
    ])
      expect(await t.call("settings.set", bad)).toMatchObject({ ok: false, code: "invalid" });
    expect(
      await t.ok("settings.set", { buildProfile: "standard", monthlyCapUsd: 50 }),
    ).toMatchObject({
      buildProfile: "standard",
      monthlyCapUsd: 50,
      gamesPerMonth: 5,
    });
  });
});

describe("the spend record", () => {
  it("starts again each month", async () => {
    const store = memoryPlatform(new Uint8Array(32).fill(7)).stores.adult;
    const dec = Date.UTC(2026, 11, 20);
    const jan = Date.UTC(2027, 0, 1, 0, 0, 1);
    await addSpend(store, dec, 4.1);
    await addSpend(store, dec, 2.2);
    expect(await loadSpend(store, dec)).toBe(6.3);
    expect(await loadSpend(store, jan)).toBe(0);
    await addSpend(store, jan, 1);
    expect(await loadSpend(store, jan)).toBe(1);
    // going back does not bring December back
    expect(await loadSpend(store, dec)).toBe(0);
    expect(monthOf(jan)).toBe("2027-01");
  });

  it("ignores nonsense amounts and damaged data", async () => {
    const store = memoryPlatform(new Uint8Array(32).fill(7)).stores.adult;
    const now = Date.UTC(2026, 11, 20);
    await addSpend(store, now, Number.NaN);
    await addSpend(store, now, -5);
    expect(await loadSpend(store, now)).toBe(0);
    await store.set("spend", "{ not json");
    expect(await loadSpend(store, now)).toBe(0);
  });
});

describe("kid mode and the limit", () => {
  async function kidShell(maker: RemoteMaker, cap?: number) {
    const t = await shellWith(maker);
    await t.ok("pin.set", { pin: "1234" });
    if (cap !== undefined) await t.ok("settings.set", { monthlyCapUsd: cap });
    await t.ok("mode.enterKid");
    return t;
  }

  it("never sees money, caps, profiles or the estimate", async () => {
    const f = await costlyMaker(3);
    const t = await kidShell(f.maker);
    const plan = await designFor(t);
    expect(plan.minutes).toBeGreaterThan(0);
    expect(JSON.stringify(plan)).not.toMatch(/usd|cap|profile|\$/i);
    expect(await t.call("make.estimate", { designId: plan.designId })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    expect(await t.call("settings.get")).toMatchObject({ ok: false, code: "forbidden" });
    expect(await t.call("settings.set", { monthlyCapUsd: 1000 })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    const { build } = await t.ok("make.start", {
      designId: plan.designId,
      profile: "deep",
      anyway: true,
    });
    await t.shell.buildsIdle();
    const all = JSON.stringify([build, (await t.ok("make.builds")).builds, await t.ok("state")]);
    expect(all).not.toMatch(/usd|monthly|spent|profile|\$/i);
    // a kid can't pick the profile: the adult's (quick) was used
    expect(f.started[0]!.profile).toBe("quick");
  });

  it("a build the limit doesn't cover waits for an adult and never starts by itself", async () => {
    const f = await costlyMaker(3);
    const t = await kidShell(f.maker, 5);
    const plan = await designFor(t);
    const { build } = await t.ok("make.start", { designId: plan.designId });
    expect(build.state).toBe("held");
    expect(build.stage).not.toMatch(/\$|limit|usd/i);
    await t.shell.buildsIdle();
    expect(f.started).toHaveLength(0);
    // the kid can't let it go
    expect(await t.call("make.approve", { id: build.id })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    // a grown-up can, and then it builds as a kid build
    await t.ok("mode.enterAdult", { pin: "1234" });
    const released = await t.ok("make.approve", { id: build.id });
    expect(released.build.state).toBe("queued");
    await t.shell.buildsIdle();
    expect(f.started).toEqual([{ mode: "kid", profile: "quick", maxUsd: 6.97 }]);
  });

  it("an adult sees the kid's held build and nobody else can ask", async () => {
    const f = await costlyMaker(3);
    const t = await kidShell(f.maker, 5);
    const plan = await designFor(t);
    await t.ok("make.start", { designId: plan.designId });
    expect(await t.call("make.kidBuilds")).toMatchObject({ ok: false, code: "forbidden" });
    await t.ok("mode.enterAdult", { pin: "1234" });
    const seen = (await t.ok("make.kidBuilds")).builds;
    expect(seen).toHaveLength(1);
    expect(seen[0].state).toBe("held");
    // the adult's own list holds none of the kid's
    expect((await t.ok("make.builds")).builds).toHaveLength(0);
  });

  it("a held build can be stopped, and a covered kid build starts at once", async () => {
    const f = await costlyMaker(3);
    const t = await kidShell(f.maker, 5);
    const plan = await designFor(t);
    const { build } = await t.ok("make.start", { designId: plan.designId });
    await t.ok("make.cancel", { id: build.id });
    expect((await t.ok("make.builds")).builds[0].state).toBe("cancelled");
    const g = await costlyMaker(3);
    const t2 = await kidShell(g.maker);
    const plan2 = await designFor(t2);
    expect((await t2.ok("make.start", { designId: plan2.designId })).build.state).toBe("queued");
    await t2.shell.buildsIdle();
    expect(g.started).toHaveLength(1);
  });

  it("a kid's build costs count against the same month", async () => {
    const f = await costlyMaker(4);
    const t = await kidShell(f.maker);
    const plan = await designFor(t);
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    await t.ok("mode.enterAdult", { pin: "1234" });
    const next = await designFor(t);
    expect((await t.ok("make.estimate", { designId: next.designId })).spentUsd).toBe(4);
  });
});
