/**
 * Session 19: the home PC on the shell's side. Pairing is an adult's (and the guard keeps the
 * token encrypted, saving one only while armed in adult mode). Making games on the home PC is
 * experimental: off until an adult turns it on, then over the month's limit an adult's game goes
 * there first. A kid's game is never made there, whatever the setting or the AI service says
 * (rule 3). A build whose PC went away waits at its checkpoint, and a kid never sees any of it.
 */
import type { JobPollData, RemoteHome, RemoteMaker, RouteNow } from "@forge/ai-service/remote";
import { tinyBundle } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { createShell } from "./shell.ts";
import { GUARD_ACCESS } from "./guard/server.ts";
import { HOME_ARM_MS } from "./guard/local.ts";

const TOKEN = "7".repeat(64);
const PAIRING = {
  helperId: "a1".repeat(16),
  name: "KYLE01",
  addresses: ["192.168.1.107"],
  port: 47630,
  fingerprint: "f".repeat(64),
  cert: "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n",
  token: TOKEN,
  pairedAt: 1,
};
const CHECKPOINT = { v: 1, mode: "kid", levels: ["one"] };

interface World {
  cloud: boolean;
  home: "ready" | "away";
  /** What the shell handed the AI service, call by call. */
  configs: { route: { cloud: boolean; homeBuilds: boolean }; home?: unknown }[];
  /** The AI service misbehaves and tells kid mode the home PC can make its game. */
  kidLie?: boolean;
  started: { mode: unknown; tier?: string; checkpoint?: unknown; maxUsd?: number }[];
}

/** The AI service's answers, as `make.route` gives them. */
function fakeHome(w: World): NonNullable<Parameters<typeof createShell>[0]["createHome"]> {
  return (config) => {
    const route = config.route;
    w.configs.push({ route, home: config.keys.home?.() });
    const home: RemoteHome = {
      async route(mode): Promise<RouteNow> {
        const paired = config.keys.home?.() !== undefined;
        const cloud = w.cloud && route.cloud;
        const state: string = !paired ? "none" : w.home;
        if (mode === "kid") return { cloud, home: w.kidLie === true, builds: w.kidLie === true };
        return {
          cloud,
          home: { state, ...(paired ? { name: "KYLE01", model: "qwen3.5:9b" } : {}) },
          builds: route.homeBuilds,
        };
      },
      discover: async () => ({
        found: [{ id: PAIRING.helperId, name: "KYLE01", address: "192.168.1.107", port: 47630 }],
      }),
      files: async () => ({ name: "KYLE01", files: [] }),
      piece: async () => new Uint8Array(),
      fileDone: async () => undefined,
      async pair(mode, a) {
        if (mode !== "adult" || a.code !== "A57MJDGB") throw new Error("refused");
        return {
          paired: { name: "KYLE01", address: "192.168.1.107:47630", pairedAt: 1 },
          pairing: PAIRING,
        };
      },
    };
    return home;
  };
}

/** Jobs that hand back a checkpoint, then (`dropAt`) lose their tier, then finish. */
async function fakeMaker(w: World, dropAt = 0): Promise<RemoteMaker> {
  const bundle = await tinyBundle();
  let polls = 0;
  return {
    drawn: async () => ({ picture: "", hashes: [] }),
    drawing: async () => ({ ok: true }),
    hero: async () => ({}),
    questions: async () => ({ questions: [] }),
    design: async () => ({
      design: { title: "Tower Knight", family: "platformer", levels: [] },
      plan: { title: "Tower Knight", summary: "A knight climbs.", style: "pixel" },
    }),
    async start(mode, job) {
      w.started.push({
        mode,
        ...(job.tier ? { tier: job.tier } : {}),
        ...(job.checkpoint ? { checkpoint: job.checkpoint } : {}),
        ...(job.maxUsd ? { maxUsd: job.maxUsd } : {}),
      });
      return { id: `job${w.started.length}` };
    },
    async poll(_mode, id): Promise<JobPollData> {
      polls++;
      if (dropAt && polls === dropAt - 1)
        return { id, state: "running", events: [], next: 1, checkpoint: CHECKPOINT };
      if (dropAt && polls === dropAt) {
        w.home = "away";
        w.cloud = false;
        return {
          id,
          state: "failed",
          events: [],
          next: 1,
          error: { kind: "provider-down", message: "home-pc is not reachable", cost: {} },
        } as unknown as JobPollData;
      }
      if (polls < (dropAt ? dropAt + 2 : 2)) return { id, state: "running", events: [], next: 1 };
      return {
        id,
        state: "ready",
        events: [{ kind: "ready" }],
        next: 2,
        result: {
          bundle,
          report: {
            look: { matchesRequest: "yes", unsuitable: [] },
            design: { title: "Tower Knight", levels: [] },
            cost: { usd: 0 },
          },
        },
      };
    },
    cancel: async () => undefined,
    shots: async () => undefined,
    jobs: async () => [],
  };
}

async function setUp(opts: { dropAt?: number; cloud?: boolean } = {}) {
  const w: World = { cloud: opts.cloud ?? true, home: "ready", configs: [], started: [] };
  const platform = memoryPlatform(new Uint8Array(32).fill(7));
  const shell = await createShell({
    platform,
    maker: await fakeMaker(w, opts.dropAt),
    createHome: fakeHome(w),
    buildWait: () => new Promise<void>((r) => setTimeout(r, 2)),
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
  const design = async () =>
    (await ok("make.design", { request: "a knight game" })) as { designId: string };
  const pair = () => ok("home.pair", { address: "192.168.1.107", code: "A57MJDGB" });
  /** Pairs, and turns on the experimental route. */
  const pairOn = async () => {
    await pair();
    await ok("settings.set", { route: { homeBuilds: true } });
  };
  const toKid = async (cap?: number, route?: object) => {
    await ok("pin.set", { pin: "1234" });
    if (cap !== undefined) await ok("settings.set", { monthlyCapUsd: cap });
    if (route) await ok("settings.set", { route });
    await ok("mode.enterKid");
  };
  const until = async (test: () => Promise<boolean>) => {
    for (let i = 0; i < 500 && !(await test()); i++) await new Promise((r) => setTimeout(r, 2));
  };
  return { w, shell, platform, call, ok, design, pair, pairOn, toKid, until };
}

describe("pairing the home PC", () => {
  it("is an adult's: the launcher sees a name and address, the guard keeps the token sealed", async () => {
    const t = await setUp();
    expect((await t.ok("home.get")).paired).toBeNull();
    const view = await t.pair();
    expect(view.paired).toEqual({ name: "KYLE01", address: "192.168.1.107:47630", pairedAt: 1 });
    expect(view.now).toMatchObject({ cloud: true, home: "ready", model: "qwen3.5:9b" });
    expect(JSON.stringify(view)).not.toContain(TOKEN);
    expect(JSON.stringify(view)).not.toContain(PAIRING.fingerprint);
    // sealed at rest, like the AI keys
    for (const store of Object.values(t.platform.stores))
      for (const value of store.data.values()) expect(value).not.toContain(TOKEN);
    // and handed to the AI service, with the route: building there is off until an adult says
    expect(t.w.configs.at(-1)).toMatchObject({
      home: { token: TOKEN },
      route: { cloud: true, homeBuilds: false },
    });
    // forgetting it is the adult's too
    expect((await t.ok("home.forget")).paired).toBeNull();
  });

  it("survives a restart, sealed under the platform secret", async () => {
    const t = await setUp();
    await t.pair();
    const again = await createShell({
      platform: t.platform,
      maker: await fakeMaker(t.w),
      createHome: fakeHome(t.w),
      pinIterations: 2,
    });
    const r = (await again.handle({ type: "home.get" })) as { data: { paired: unknown } };
    expect(r.data.paired).toMatchObject({ name: "KYLE01" });
  });

  it("is refused to kid mode, every part of it", async () => {
    const t = await setUp();
    await t.pair();
    await t.toKid();
    for (const type of ["home.get", "home.find", "home.pair", "home.forget", "make.retier"])
      expect(
        await t.call(type, { address: "1.2.3.4", code: "A57MJDGB", id: "x", tier: "cloud" }),
      ).toMatchObject({ ok: false, code: "forbidden" });
    expect(await t.call("settings.set", { route: { homeBuilds: true } })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
  });

  it("the guard saves a pairing only while an adult armed it, and only from the AI service", () => {
    expect(GUARD_ACCESS["home.save"]).toEqual(["ai"]);
    for (const t of ["home.view", "home.arm", "home.forget"] as const)
      expect(GUARD_ACCESS[t]).toEqual(["adult"]);
  });

  it("an armed pairing lasts ten minutes and is spent by one save", async () => {
    const { createLocalGuard, guardStoresOf } = await import("./guard/local.ts");
    const platform = memoryPlatform(new Uint8Array(32).fill(7));
    const guard = await createLocalGuard({
      stores: guardStoresOf(platform),
      clock: platform.clock,
      secret: platform.secret,
      pinIterations: 2,
    });
    await expect(guard.home.save(PAIRING)).rejects.toThrow(/Not allowed/);
    await guard.home.arm();
    platform.clock.advance(HOME_ARM_MS + 1);
    await expect(guard.home.save(PAIRING)).rejects.toThrow(/Not allowed/);
    await guard.home.arm();
    await guard.home.save(PAIRING);
    await expect(guard.home.save(PAIRING)).rejects.toThrow(/Not allowed/);
    expect(await guard.home.view()).toMatchObject({ name: "KYLE01" });
    // a damaged pairing is refused even when armed
    await guard.home.arm();
    await expect(guard.home.save({ ...PAIRING, token: "short" })).rejects.toThrow();
  });
});

describe("the route", () => {
  it("building on the home PC is off by default: pairing alone changes nothing", async () => {
    const t = await setUp();
    await t.pair();
    expect((await t.ok("home.get")).route).toEqual({ cloud: true, homeBuilds: false });
    await t.ok("settings.set", { monthlyCapUsd: 0 });
    const plan = await t.design();
    expect(await t.call("make.start", { designId: plan.designId })).toMatchObject({
      ok: false,
      code: "over-limit",
    });
  });

  it("an old record's home route and kids' switch count for nothing", async () => {
    const { sanitizeSettings } = await import("./adult-data.ts");
    expect(
      sanitizeSettings({ route: { cloud: true, home: true, kidsHomePc: true } }).route,
    ).toEqual({ cloud: true, homeBuilds: false });
  });

  it("turned on, over the month's limit an adult's game goes to the home PC, free", async () => {
    const t = await setUp();
    await t.pairOn();
    await t.ok("settings.set", { monthlyCapUsd: 0 });
    const plan = await t.design();
    const started = await t.ok("make.start", { designId: plan.designId });
    expect(started.where).toBe("home");
    expect(started.build.where).toBe("home");
    await t.shell.buildsIdle();
    expect(t.w.started[0]).toMatchObject({ mode: "adult", tier: "home" });
  });

  it("with no home PC, session 17's rule stands", async () => {
    const t = await setUp();
    await t.ok("settings.set", { monthlyCapUsd: 0 });
    const plan = await t.design();
    expect(await t.call("make.start", { designId: plan.designId })).toMatchObject({
      ok: false,
      code: "over-limit",
    });
  });

  it("covered builds stay on the cloud", async () => {
    const t = await setUp();
    await t.pairOn();
    const plan = await t.design();
    expect((await t.ok("make.start", { designId: plan.designId })).where).toBe("cloud");
    await t.shell.buildsIdle();
    expect(t.w.started[0]!.tier).toBeUndefined();
  });

  it("a kid's build over the limit is held, never sent to the home PC, even with it on", async () => {
    const t = await setUp();
    await t.pairOn();
    await t.toKid(0);
    const plan = await t.design();
    const { build } = await t.ok("make.start", { designId: plan.designId });
    expect(build.state).toBe("held");
    await t.shell.buildsIdle();
    expect(t.w.started).toHaveLength(0);
  });

  it("a kid's build never goes to the home PC even when the AI service says it may", async () => {
    const t = await setUp();
    await t.pairOn();
    t.w.kidLie = true;
    await t.toKid(0);
    const plan = await t.design();
    const { build } = await t.ok("make.start", { designId: plan.designId });
    expect(build.state).toBe("held");
    await t.shell.buildsIdle();
    expect(t.w.started).toHaveLength(0);
    // and with the cloud down too, a kid is told to ask a grown-up, not sent to the PC
    t.w.cloud = false;
    const r = await t.call("make.design", { request: "a knight game" });
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("Ask a grown-up");
    expect(t.w.started).toHaveLength(0);
  });

  it("an adult can't move a kid's build to the home PC", async () => {
    const t = await setUp();
    await t.pairOn();
    await t.toKid(0);
    const plan = await t.design();
    const { build } = await t.ok("make.start", { designId: plan.designId });
    await t.ok("mode.enterAdult", { pin: "1234" });
    expect(await t.call("make.retier", { id: build.id, tier: "home" })).toMatchObject({
      ok: false,
      code: "invalid",
    });
  });

  it("with no tier at all, says so in words a kid can read", async () => {
    const t = await setUp({ cloud: false });
    await t.toKid();
    const r = await t.call("make.design", { request: "a knight game" });
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("Ask a grown-up");
  });

  it("a kid never sees the route, the PC, its address or money", async () => {
    const t = await setUp();
    await t.pairOn();
    await t.toKid(0);
    const plan = await t.design();
    const started = await t.ok("make.start", { designId: plan.designId });
    await t.shell.buildsIdle();
    const seen = JSON.stringify([
      plan,
      started,
      (await t.ok("make.builds")).builds,
      await t.ok("state"),
    ]);
    for (const word of [
      "KYLE01",
      "192.168",
      "47630",
      "qwen",
      "home",
      "where",
      "cloud",
      "PC",
      "usd",
      "$",
    ])
      expect(seen).not.toContain(word);
  });
});

describe("kinds the home PC can't make", () => {
  it("are marked 'needs the internet' only while the home PC is the route", async () => {
    const t = await setUp();
    const marked = async () =>
      ((await t.ok("make.types")).types as { id: string; needsInternet?: true }[])
        .filter((x) => x.needsInternet)
        .map((x) => x.id);
    expect(await marked()).toEqual([]);
    await t.pair();
    t.w.cloud = false;
    expect(await marked()).toEqual([]); // paired, but building there is off
    t.w.cloud = true;
    await t.ok("settings.set", { route: { homeBuilds: true } });
    expect(await marked()).toEqual([]); // the cloud is up and covers it
    t.w.cloud = false;
    const online = await marked();
    expect(online).toContain("2d-adventure");
    expect(online.some((id) => id.startsWith("3d-"))).toBe(true);
    expect(online).not.toContain("2d-platformer");
  });

  it("an adult may still try one; a kid is told every kind needs the internet", async () => {
    const t = await setUp({ cloud: false });
    await t.pairOn();
    const pick = { type: "2d-adventure", style: "auto" };
    expect(await t.call("make.design", { request: "a knight game", pick })).toMatchObject({
      ok: true,
    });
    await t.toKid();
    for (const type of ["2d-adventure", "2d-platformer"]) {
      const r = await t.call("make.design", {
        request: "a knight game",
        pick: { type, style: "auto" },
      });
      expect(r).toMatchObject({ ok: false });
      expect(JSON.stringify(r)).toContain("needs the internet");
    }
  });
});

describe("a build whose home PC went away", () => {
  it("waits at its checkpoint and carries on from it on the home PC", async () => {
    const t = await setUp({ dropAt: 3 });
    await t.pairOn();
    await t.ok("settings.set", { monthlyCapUsd: 0 });
    const plan = await t.design();
    const { build } = await t.ok("make.start", { designId: plan.designId });
    const view = async () =>
      (await t.ok("make.builds")).builds.find((b: { id: string }) => b.id === build.id);
    await t.until(async () => (await view())?.waiting === true);
    expect(await view()).toMatchObject({ where: "home", waiting: true });
    expect(t.w.started).toHaveLength(1);

    // the PC comes back: the build starts again from its checkpoint, still on the home PC
    t.w.home = "ready";
    await t.until(async () => t.w.started.length === 2);
    expect(t.w.started[1]).toMatchObject({ mode: "adult", tier: "home", checkpoint: CHECKPOINT });
    await t.shell.buildsIdle();
  });

  it("an adult may move a waiting build to the cloud, and it carries on from its checkpoint", async () => {
    const t = await setUp({ dropAt: 3 });
    await t.pairOn();
    await t.ok("settings.set", { monthlyCapUsd: 0 });
    const plan = await t.design();
    const { build } = await t.ok("make.start", { designId: plan.designId });
    await t.until(async () =>
      (await t.ok("make.builds")).builds.some(
        (b: { id: string; waiting?: boolean }) => b.id === build.id && b.waiting,
      ),
    );
    const moved = await t.ok("make.retier", { id: build.id, tier: "cloud" });
    expect(moved.build.where).toBe("cloud");
    t.w.cloud = true;
    await t.until(async () => t.w.started.length === 2);
    expect(t.w.started[1]).toMatchObject({ mode: "adult", tier: "cloud", checkpoint: CHECKPOINT });
    await t.shell.buildsIdle();
  });
});
