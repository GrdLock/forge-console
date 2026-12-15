/** Session 14: package builds in the background, from the launcher's requests to the library. */
import type { JobPollData, RemoteMaker } from "@forge/ai-service/remote";
import { memoryPlatform } from "@forge/platform";
import { tinyBundle } from "@forge/game-lib/testing";
import { describe, expect, it } from "vitest";
import { stageOf } from "./builds.ts";
import { createShell } from "./shell.ts";

const DESIGN = { title: "Tower Knight", levels: [] };

/** A maker whose jobs end after a few polls, optionally asking for pictures on the way. */
async function fakeMaker(opts: { look?: boolean; wantShots?: boolean; fail?: boolean } = {}) {
  const bundle = await tinyBundle();
  const calls: string[] = [];
  const jobs = new Map<
    string,
    { polls: number; mode: unknown; shots?: unknown; checkpoint?: unknown }
  >();
  let n = 0;
  const maker: RemoteMaker = {
    questions: async (_r, mode) => (calls.push(`questions:${String(mode)}`), { questions: [] }),
    design: async (_r, mode) => (
      calls.push(`design:${String(mode)}`),
      {
        design: DESIGN,
        plan: { title: "Tower Knight", summary: "A knight climbs.", style: "pixel" },
      }
    ),
    async start(mode, job) {
      const id = `job-${++n}`;
      calls.push(`start:${String(mode)}:${job.checkpoint ? "resume" : "new"}`);
      jobs.set(id, { polls: 0, mode });
      return { id };
    },
    async poll(mode, id, after): Promise<JobPollData> {
      const j = jobs.get(id);
      if (!j || j.mode !== mode) throw new Error("No such build.");
      j.polls++;
      const events = [
        { kind: "foundation" },
        { kind: "level", n: 1, of: 2, name: "The Gate" },
        { kind: "ready" },
      ].slice(after, Math.min(j.polls, 3));
      const base = { id, events, next: after + events.length };
      if (j.polls === 1) return { ...base, state: "running", checkpoint: { v: 1, at: 1 } };
      if (opts.wantShots && j.shots === undefined)
        return {
          ...base,
          state: "running",
          needShots: { ticket: 7, bundle, shots: [{ level: "a", at: 0.5 }] },
        };
      if (j.polls < 3) return { ...base, state: "running" };
      if (opts.fail)
        return {
          ...base,
          state: "failed",
          error: { kind: "invalid-after-retries", message: "nope" },
        };
      return {
        ...base,
        state: "ready",
        result: {
          bundle,
          report: {
            look: opts.look === false ? null : { matchesRequest: "yes" },
            fingerprint: { id: "x" },
          },
        },
      };
    },
    cancel: async (_m, id) => void calls.push(`cancel:${id}`),
    shots: async (_m, id, _t, pictures) => {
      jobs.get(id)!.shots = pictures;
      calls.push(`shots:${pictures ? pictures.length : "none"}`);
    },
    jobs: async () => [],
  };
  return { maker, calls, jobs, bundle };
}

async function shellWith(
  maker: RemoteMaker,
  extra: Record<string, unknown> = {},
  platform = memoryPlatform(new Uint8Array(32).fill(7)),
) {
  const shell = await createShell({
    platform,
    maker,
    buildWait: async () => undefined,
    pinIterations: 2,
    ...extra,
  });
  const call = async (type: string, fields: Record<string, unknown> = {}) => {
    const r = (await shell.handle({ type, ...fields })) as {
      ok: boolean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each test reads its own fields
      data?: any;
      code?: string;
    };
    return r;
  };
  const ok = async (type: string, fields: Record<string, unknown> = {}) => {
    const r = await call(type, fields);
    if (!r.ok) throw new Error(`${type}: ${JSON.stringify(r)}`);
    return r.data;
  };
  return { shell, call, ok, platform };
}

describe("package builds", () => {
  it("adult: questions, design, start; the build runs and the game lands in the library", async () => {
    const f = await fakeMaker();
    const t = await shellWith(f.maker);
    await t.ok("make.questions", { request: "a knight game" });
    const plan = await t.ok("make.design", { request: "a knight game", answers: [] });
    expect(plan.title).toBe("Tower Knight");
    const { build } = await t.ok("make.start", { designId: plan.designId });
    expect(build.state).toBe("queued");
    await t.shell.buildsIdle();
    const [done] = (await t.ok("make.builds")).builds;
    expect(done).toMatchObject({ state: "ready", stage: "Ready to play" });
    const games = (await t.ok("games.list")).games;
    expect(games.some((g: { id: string }) => g.id === done.gameId)).toBe(true);
    expect(f.calls).toContain("start:adult:new");
  });

  it("asks the host for pictures, and says so when it has none", async () => {
    const f = await fakeMaker({ wantShots: true });
    const asked: unknown[][] = [];
    const t = await shellWith(f.maker, {
      snapshot: async (...args: unknown[]) => (asked.push(args), ["AAAA", "BBBB"]),
    });
    const plan = await t.ok("make.design", { request: "a knight game" });
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    expect(f.calls).toContain("shots:2");
    // the host gets the checked bundle, and an adult's game is not played gently
    expect(asked[0]![0]).toMatchObject({ manifest: { id: f.bundle.manifest.id } });
    expect(asked[0]![2]).toBe(false);
    const g = await fakeMaker({ wantShots: true });
    const t2 = await shellWith(g.maker);
    const plan2 = await t2.ok("make.design", { request: "a knight game" });
    await t2.ok("make.start", { designId: plan2.designId });
    await t2.shell.buildsIdle();
    expect(g.calls).toContain("shots:none");
  });

  it("a failed build says why and is recorded for the stage line", async () => {
    const f = await fakeMaker({ fail: true });
    const t = await shellWith(f.maker);
    const plan = await t.ok("make.design", { request: "a knight game" });
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    expect((await t.ok("make.builds")).builds[0]).toMatchObject({ state: "failed", error: "nope" });
  });

  it("a build cut off carries on: the same job if it's there, else from the checkpoint", async () => {
    const f = await fakeMaker();
    const platform = memoryPlatform(new Uint8Array(32).fill(7));
    // first shell: start, poll once, then the "app closes" (the wait never returns)
    const t = await shellWith(f.maker, { buildWait: () => new Promise(() => undefined) }, platform);
    const plan = await t.ok("make.design", { request: "a knight game" });
    await t.ok("make.start", { designId: plan.designId });
    await new Promise((r) => setTimeout(r, 20));
    expect((await t.ok("make.builds")).builds[0].stage).toBe("Laying the foundations");
    // the service restarted, so the job is gone: a new shell starts again from the checkpoint
    f.jobs.clear();
    const t2 = await shellWith(f.maker, {}, platform);
    await t2.shell.resumeBuilds();
    expect(f.calls).toContain("start:adult:resume");
    expect((await t2.ok("make.builds")).builds[0].state).toBe("ready");
  });

  it("cancels a running build", async () => {
    const f = await fakeMaker();
    const t = await shellWith(f.maker, { buildWait: () => new Promise((r) => setTimeout(r, 5)) });
    const plan = await t.ok("make.design", { request: "a knight game" });
    const { build } = await t.ok("make.start", { designId: plan.designId });
    await t.ok("make.cancel", { id: build.id });
    await t.shell.buildsIdle();
    expect((await t.ok("make.builds")).builds[0].state).toBe("cancelled");
  });

  describe("kid mode", () => {
    async function kidShell(f: Awaited<ReturnType<typeof fakeMaker>>, extra = {}) {
      const t = await shellWith(f.maker, extra);
      await t.ok("pin.set", { pin: "1234" });
      await t.ok("mode.enterKid");
      return t;
    }

    it("builds as the kid; a game nobody could look at waits for an adult", async () => {
      const f = await fakeMaker({ look: false });
      const t = await kidShell(f);
      const plan = await t.ok("make.design", { request: "a cat game" });
      expect(f.calls).toContain("design:kid");
      await t.ok("make.start", { designId: plan.designId });
      await t.shell.buildsIdle();
      const [b] = (await t.ok("make.builds")).builds;
      expect(b.state).toBe("needs-approval");
      expect(b.gameId).toBeUndefined();
      // kid mode can't approve it
      expect((await t.call("make.approve", { id: b.id })).ok).toBe(false);
      // the adult can, and then it's in the kid's library
      await t.ok("mode.enterAdult", { pin: "1234" });
      expect((await t.ok("make.builds")).builds).toEqual([]);
      const approved = (await t.ok("make.approve", { id: b.id })).build;
      expect(approved.state).toBe("ready");
      await t.ok("mode.enterKid");
      const games = (await t.ok("games.list")).games;
      expect(games.some((g: { id: string }) => g.id === approved.gameId)).toBe(true);
    });

    it("a game whose look was checked goes straight to the kid's library", async () => {
      const f = await fakeMaker();
      const t = await kidShell(f);
      const plan = await t.ok("make.design", { request: "a cat game" });
      await t.ok("make.start", { designId: plan.designId });
      await t.shell.buildsIdle();
      expect((await t.ok("make.builds")).builds[0].state).toBe("ready");
    });

    it("needs play time left to start a build", async () => {
      const f = await fakeMaker();
      const t = await shellWith(f.maker);
      await t.ok("pin.set", { pin: "1234" });
      await t.ok("settings.set", { kidDailyMinutes: 1 });
      // an adult's game the kid may play, played until the time is used up
      const plan = await t.ok("make.design", { request: "a knight game" });
      await t.ok("make.start", { designId: plan.designId });
      await t.shell.buildsIdle();
      const { gameId } = (await t.ok("make.builds")).builds[0];
      await t.ok("approvals.set", { kind: "games", id: gameId, approved: true });
      await t.ok("mode.enterKid");
      const { playId } = await t.ok("game.play", { id: gameId });
      t.platform.clock.advance(60_000);
      expect((await t.ok("play.check", { playId })).allowed).toBe(false);
      f.calls.length = 0;
      expect((await t.call("make.design", { request: "a cat game" })).code).toBe("time-limit");
      expect(f.calls).toEqual([]);
    });

    it("a kid sees and cancels only kid builds", async () => {
      const f = await fakeMaker();
      const t = await shellWith(f.maker, { buildWait: () => new Promise(() => undefined) });
      await t.ok("pin.set", { pin: "1234" });
      const plan = await t.ok("make.design", { request: "a knight game" });
      const { build } = await t.ok("make.start", { designId: plan.designId });
      await t.ok("mode.enterKid");
      expect((await t.ok("make.builds")).builds).toEqual([]);
      expect((await t.call("make.cancel", { id: build.id })).code).toBe("not-found");
      // and an adult's design can't be started by the kid
      await t.ok("mode.enterAdult", { pin: "1234" });
      const plan2 = await t.ok("make.design", { request: "a knight game" });
      await t.ok("mode.enterKid");
      expect((await t.call("make.start", { designId: plan2.designId })).code).toBe("not-found");
    });
  });

  it("a low battery that isn't charging pauses a build, which carries on from its checkpoint", async () => {
    const f = await fakeMaker();
    const battery = { percent: 80, charging: false };
    const stages: string[] = [];
    let waits = 0;
    const base = memoryPlatform(new Uint8Array(32).fill(7));
    const platform = { ...base, battery: () => battery };
    const t = await shellWith(
      f.maker,
      {
        buildWait: async () => {
          waits++;
          if (waits === 1) battery.percent = 10; // the battery runs low mid-build
          if (waits === 4) battery.charging = true; // then it is plugged in
          const [b] = (await t.ok("make.builds")).builds;
          stages.push(b.stage);
        },
      },
      platform,
    );
    const plan = await t.ok("make.design", { request: "a knight game" });
    await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    expect(stages).toContain("Paused: the battery is low, plug in to carry on");
    expect(f.calls).toEqual(
      expect.arrayContaining(["start:adult:new", "cancel:job-1", "start:adult:resume"]),
    );
    expect((await t.ok("make.builds")).builds[0].state).toBe("ready");
  });

  it("the stage line is plain words", () => {
    expect(stageOf({ kind: "level", n: 3, of: 6, name: "The Flooded Hall" })).toBe(
      "Building level 3 of 6: The Flooded Hall",
    );
    expect(stageOf({ kind: "something-new" })).toBeUndefined();
  });
});
