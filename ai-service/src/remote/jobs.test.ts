/** Builds as jobs over the remote protocol: started, polled, given pictures, cancelled, per mode. */
import { describe, expect, it } from "vitest";
import { testDesign } from "../testing/design.ts";
import { AiError, NO_COST } from "../types.ts";
import type { Maker } from "../make/maker.ts";
import { remoteMaker } from "./client.ts";
import type { AiSend } from "./protocol.ts";
import { type AiResolver, fixedResolver, serveAi } from "./server.ts";
import { createJobs } from "../make/jobs.ts";

const ACCESS = { main: "claude", keys: { anthropic: "sk-test-0123456789abcdef" } };
const notUsed = () => ({}) as never;

/** A maker whose build waits on a gate, asks for pictures once, then finishes. */
function fakeMaker(opts: { fail?: boolean; wantShots?: boolean; previews?: number } = {}) {
  const gate: { open?: () => void } = {};
  const seen: { pictures?: string[]; aborted?: boolean } = {};
  const maker: Maker = {
    questions: async () => ({ questions: [], cost: NO_COST }),
    design: async () => ({
      design: testDesign(),
      plan: { title: "Tower Knight", summary: "s", style: "pixel" },
      cost: NO_COST,
      provider: "fake",
    }),
    async build(design, _mode, o = {}) {
      o.onEvent?.({ kind: "foundation", at: 1, cost: NO_COST });
      o.onCheckpoint?.({
        v: 1,
        design,
        mode: "kid",
        profile: "quick",
        stage: "levels",
        level: 0,
        draft: null,
        dropped: [],
        fixRound: 0,
        cost: NO_COST,
        steps: [],
      });
      for (let n = 1; n <= (opts.previews ?? 0); n++)
        o.onPreview?.({
          bundle: { manifest: { id: "t" } } as never,
          levels: Array.from({ length: n }, (_, i) => `level-${String(i + 1)}`),
          of: 4,
          look: { ok: true, problems: [], unsuitable: ["a frightening face"] } as never,
        });
      await new Promise<void>((r) => (gate.open = r));
      o.signal?.throwIfAborted?.();
      if (o.signal?.aborted) {
        seen.aborted = true;
        throw new AiError("over-budget", "The build was cancelled.");
      }
      if (opts.wantShots)
        seen.pictures = await o.snapshotter!.shoot({ manifest: { id: "t" } } as never, [
          { level: "a", at: 0.5 },
        ]);
      if (opts.fail) throw new AiError("invalid-after-retries", "nope");
      o.onEvent?.({ kind: "ready", at: 2, cost: NO_COST });
      return {
        bundle: { manifest: { id: "t" } },
        sources: {},
        pictures: [],
        report: { cost: NO_COST },
      } as never;
    },
  };
  return { maker, gate, seen };
}

const wire = (resolve: AiResolver): AiSend => {
  const server = serveAi(resolve, { jobs: createJobs() });
  return async (m) => JSON.parse(JSON.stringify(await server(JSON.parse(JSON.stringify(m)))));
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("builds as jobs", () => {
  it("starts, reports events and the checkpoint once, then the result", async () => {
    const f = fakeMaker();
    const ai = remoteMaker(
      wire(
        fixedResolver(
          "kid",
          async () => ACCESS,
          notUsed,
          () => f.maker,
        ),
      ),
    );
    const { id } = await ai.start("kid", { design: testDesign() });
    await tick();
    const first = await ai.poll("kid", id, 0);
    expect(first.state).toBe("running");
    expect(first.events.map((e) => e.kind)).toEqual(["foundation"]);
    expect(first.checkpoint).toBeDefined();
    const again = await ai.poll("kid", id, first.next);
    expect(again.events).toEqual([]);
    expect(again.checkpoint).toBeUndefined();
    f.gate.open!();
    await tick();
    const done = await ai.poll("kid", id, again.next);
    expect(done.state).toBe("ready");
    expect(done.events.map((e) => e.kind)).toEqual(["ready"]);
    expect(done.result).toBeDefined();
  });

  it("hands over the newest preview once, with its look check as it was said", async () => {
    const f = fakeMaker({ previews: 2 });
    const ai = remoteMaker(
      wire(
        fixedResolver(
          "kid",
          async () => ACCESS,
          notUsed,
          () => f.maker,
        ),
      ),
    );
    const { id } = await ai.start("kid", { design: testDesign() });
    await tick();
    const first = await ai.poll("kid", id, 0);
    expect(first.preview?.levels).toEqual(["level-1", "level-2"]);
    expect(first.preview?.of).toBe(4);
    // what keeps a kid out of it must survive the trip between the processes
    expect(first.preview?.look).toMatchObject({ unsuitable: ["a frightening face"] });
    expect((await ai.poll("kid", id, first.next)).preview).toBeUndefined();
  });

  it("asks the shell for pictures and goes on with what it sends", async () => {
    const f = fakeMaker({ wantShots: true });
    const ai = remoteMaker(
      wire(
        fixedResolver(
          "adult",
          async () => ACCESS,
          notUsed,
          () => f.maker,
        ),
      ),
    );
    const { id } = await ai.start("adult", { design: testDesign() });
    await tick();
    f.gate.open!();
    await tick();
    const p = await ai.poll("adult", id, 0);
    expect(p.needShots?.shots).toEqual([{ level: "a", at: 0.5 }]);
    await ai.shots("adult", id, p.needShots!.ticket, ["AAAA"]);
    await tick();
    expect((await ai.poll("adult", id, 0)).state).toBe("ready");
    expect(f.seen.pictures).toEqual(["AAAA"]);
  });

  it("kid mode: a job from the adult socket is not there for the kid socket", async () => {
    const f = fakeMaker();
    const jobs = createJobs();
    const adult = remoteMaker(async (m) =>
      JSON.parse(
        JSON.stringify(
          await serveAi(
            fixedResolver(
              "adult",
              async () => ACCESS,
              notUsed,
              () => f.maker,
            ),
            { jobs },
          )(m),
        ),
      ),
    );
    const kid = remoteMaker(async (m) =>
      JSON.parse(
        JSON.stringify(
          await serveAi(
            fixedResolver(
              "kid",
              async () => ACCESS,
              notUsed,
              () => f.maker,
            ),
            { jobs },
          )(m),
        ),
      ),
    );
    const { id } = await adult.start("adult", { design: testDesign() });
    await expect(kid.poll("kid", id, 0)).rejects.toThrow(/No such build/);
    await expect(kid.cancel("kid", id)).rejects.toThrow(/No such build/);
    expect(await kid.jobs("kid")).toEqual([]);
    expect(await adult.jobs("adult")).toEqual([{ id, state: "running" }]);
  });

  it("kid mode: a checkpoint from the adult mode is refused", async () => {
    const f = fakeMaker();
    const kid = remoteMaker(
      wire(
        fixedResolver(
          "kid",
          async () => ACCESS,
          notUsed,
          () => f.maker,
        ),
      ),
    );
    await expect(
      kid.start("kid", { design: testDesign(), checkpoint: { v: 1, mode: "adult" } }),
    ).rejects.toThrow();
  });

  it("cancels, and a failed build says why", async () => {
    const f = fakeMaker();
    const ai = remoteMaker(
      wire(
        fixedResolver(
          "kid",
          async () => ACCESS,
          notUsed,
          () => f.maker,
        ),
      ),
    );
    const { id } = await ai.start("kid", { design: testDesign() });
    await ai.cancel("kid", id);
    f.gate.open!();
    await tick();
    expect((await ai.poll("kid", id, 0)).state).toBe("cancelled");
    const g = fakeMaker({ fail: true });
    const ai2 = remoteMaker(
      wire(
        fixedResolver(
          "kid",
          async () => ACCESS,
          notUsed,
          () => g.maker,
        ),
      ),
    );
    const job = await ai2.start("kid", { design: testDesign() });
    g.gate.open!();
    await tick();
    const failed = await ai2.poll("kid", job.id, 0);
    expect(failed.state).toBe("failed");
    expect(failed.error?.message).toBe("nope");
  });

  it("refuses a design that doesn't fit the schema", async () => {
    const f = fakeMaker();
    const ai = remoteMaker(
      wire(
        fixedResolver(
          "kid",
          async () => ACCESS,
          notUsed,
          () => f.maker,
        ),
      ),
    );
    await expect(ai.start("kid", { design: { title: 3 } })).rejects.toThrow(/Not a valid request/);
  });
});
