import { describe, expect, it } from "vitest";
import { NO_BUTTONS } from "../core/input.ts";
import { tinyBundle, tinyFolder } from "../testing-bundle.ts";
import { type GameApi, type WorkerPort, HOST_LIMITS, createGameHost } from "./page.ts";

async function setup(over: { testBridge?: boolean } = {}) {
  const bundle = await tinyBundle();
  let t = 0;
  let timer: (() => void) | null = null;
  const sent: Record<string, unknown>[] = [];
  let terminated = 0;
  const worker: WorkerPort = {
    postMessage: (m) => sent.push(m as Record<string, unknown>),
    terminate: () => terminated++,
    onmessage: null,
    onerror: null,
  };
  const calls: string[] = [];
  const saved: unknown[] = [];
  const api: GameApi = {
    ready: () => calls.push("ready"),
    save: (d) => saved.push(d),
    exit: (reason, message) => calls.push(`exit:${reason}:${message ?? ""}`),
  };
  const levels: unknown[] = [];
  const frames: { texts: { text: string }[] }[] = [];
  let visible = true;
  const host = createGameHost({
    worker,
    bundle,
    renderer: {
      showLevel: (s: unknown) => levels.push(s),
      showFrame: (f: unknown) => frames.push(f as never),
    },
    api,
    clock: {
      now: () => t,
      setInterval: (fn) => {
        timer = fn;
        return 1;
      },
      clearInterval: () => {
        timer = null;
      },
    },
    visible: () => visible,
    testBridge: over.testBridge ?? false,
    seed: 3,
    saved: null,
  });
  const fromWorker = (data: unknown) => worker.onmessage?.({ data });
  const goodFrame = (extra: Record<string, unknown> = {}) => ({
    type: "frame",
    seq: 1,
    stepMs: { mean: 0.1, max: 1 },
    scene: {
      type: "frame",
      tick: 1,
      camera: { x: 0, y: 0, zoom: 1, shake: 0 },
      sprites: [{ id: "a", look: "dot", x: 1, y: 1 }],
      tileEdits: [],
      texts: [{ key: "hud.hello", x: 1, y: 1, space: "screen", anchor: "l", size: 20 }],
      hud: [],
      effects: [],
      sounds: [],
      overlay: { fade: 0, dim: 0 },
      ...extra,
    },
  });
  return {
    host,
    worker,
    sent,
    calls,
    saved,
    levels,
    frames,
    fromWorker,
    goodFrame,
    advance: (ms: number) => {
      t += ms;
      timer?.();
    },
    setVisible: (v: boolean) => (visible = v),
    terminated: () => terminated,
  };
}

describe("the page host", () => {
  it("starts the worker with the code, the data and the text keys only", async () => {
    const s = await setup();
    const start = s.sent[0]!;
    expect(start.type).toBe("start");
    expect(start.textKeys).toContain("hud.hello");
    expect(JSON.stringify(start)).not.toContain('"Hello"'); // the words never reach the worker
    expect(start.test).toBe(false);
  });

  it("fills in words from the screened table and passes frames on", async () => {
    const s = await setup();
    s.fromWorker({ type: "ready" });
    s.fromWorker(s.goodFrame());
    expect(s.calls).toContain("ready");
    expect(s.frames[0]?.texts[0]?.text).toBe("Hello");
  });

  it("32. input sent and unanswered for 500 ms while visible ends the game with 'this game stopped'", async () => {
    const s = await setup();
    s.fromWorker({ type: "ready" });
    s.host.sendInput(NO_BUTTONS);
    s.advance(HOST_LIMITS.silenceMs - 100);
    expect(s.host.running).toBe(true);
    s.advance(200);
    expect(s.host.running).toBe(false);
    expect(s.terminated()).toBe(1);
    expect(s.calls.at(-1)).toBe("exit:error:This game stopped.");
  });

  it("a page that sends no input (its frame loop is stalled) is never stopped", async () => {
    const s = await setup();
    s.fromWorker({ type: "ready" });
    s.advance(2000);
    s.advance(5000);
    expect(s.host.running).toBe(true);
    // It picks up again: answered input keeps the game alive.
    s.host.sendInput(NO_BUTTONS);
    s.fromWorker(s.goodFrame());
    s.advance(2000);
    expect(s.host.running).toBe(true);
  });

  it("does not time out while hidden or paused, or before the game is ready", async () => {
    const s = await setup();
    s.advance(2000);
    expect(s.host.running).toBe(true);
    s.fromWorker({ type: "ready" });
    s.setVisible(false);
    s.advance(2000);
    expect(s.host.running).toBe(true);
    s.setVisible(true);
    s.host.pause();
    s.advance(2000);
    expect(s.host.running).toBe(true);
  });

  it("33. 'stopped' from the worker does the same", async () => {
    const s = await setup();
    s.fromWorker({ type: "stopped", reason: "slow" });
    expect(s.host.running).toBe(false);
    expect(s.terminated()).toBe(1);
    expect(s.calls.at(-1)).toBe("exit:error:This game stopped.");
  });

  it("a crash in the worker ends the game", async () => {
    const s = await setup();
    s.worker.onerror?.({});
    expect(s.host.running).toBe(false);
    expect(s.calls.at(-1)).toBe("exit:error:This game stopped.");
  });

  it("34. drops and counts a message of unknown type or shape", async () => {
    const s = await setup();
    s.fromWorker({ type: "evil" });
    s.fromWorker("nonsense");
    s.fromWorker(null);
    s.fromWorker({ type: "frame" });
    expect(s.host.faults).toBe(4);
    expect(s.frames).toEqual([]);
  });

  it("9. more than 600 faults in a play stops the game", async () => {
    const s = await setup();
    for (let i = 0; i < HOST_LIMITS.maxFaults; i++) s.fromWorker({ type: "evil" });
    expect(s.host.running).toBe(true);
    s.fromWorker({ type: "evil" });
    expect(s.host.running).toBe(false);
    expect(s.calls.at(-1)).toBe("exit:error:This game stopped.");
    // A bad scene counts too: raw strings, over and over.
    const t = await setup();
    const bad = t.goodFrame({
      texts: Array.from({ length: 40 }, () => ({
        key: "Raw text",
        x: 1,
        y: 1,
        space: "screen",
        anchor: "l",
        size: 20,
      })),
    });
    for (let i = 0; i < 16; i++) t.fromWorker(bad);
    expect(t.host.running).toBe(false);
  });

  it("35. never sends test messages unless started with the test bridge", async () => {
    const off = await setup({ testBridge: false });
    await expect(off.host.test("levels")).rejects.toThrow();
    expect(off.sent.some((m) => m.type === "test")).toBe(false);
    const on = await setup({ testBridge: true });
    expect(on.sent[0]!.test).toBe(true);
    const p = on.host.test("levels");
    const id = (on.sent.find((m) => m.type === "test") as { id: number }).id;
    on.fromWorker({ type: "testResult", id, value: ["a"] });
    await expect(p).resolves.toEqual(["a"]);
  });

  it("36. drops a save over the limit, passes one under it", async () => {
    const s = await setup();
    s.fromWorker({ type: "save", data: { a: 1 } });
    s.fromWorker({ type: "save", data: { a: "x".repeat(5000) } });
    expect(s.saved).toEqual([{ a: 1 }]);
    expect(s.host.faults).toBe(1);
  });

  it("sends input and exits cleanly on quit", async () => {
    const s = await setup();
    s.host.sendInput(NO_BUTTONS);
    expect(s.sent.at(-1)).toMatchObject({ type: "input", seq: 1 });
    s.fromWorker({ type: "exit", reason: "quit" });
    expect(s.calls.at(-1)).toBe("exit:quit:");
    s.host.sendInput(NO_BUTTONS);
    expect(s.sent.filter((m) => m.type === "input")).toHaveLength(1);
  });
});

describe("the page host with a 3D game", () => {
  const model = {
    size: [1, 1, 1],
    parts: [{ s: "box", c: "#ff0000" }],
  };
  const env = {
    sky: ["#88ccff", "#ffffff"],
    sun: { dir: [0.4, -1, 0.3], color: "#fff4d6" },
    ambient: "#8899aa",
    fog: { color: "#cfe6ff", near: 150, far: 700 },
    ground: { color: "#66aa55" },
  };
  async function setup3d() {
    const bundle = await tinyBundle({
      manifest: {
        ...tinyFolder().manifest,
        dimension: "3d",
        family: "racing",
        data: {
          "data/looks.json": { schema: "looks" },
          "data/models.json": { schema: "models" },
          "data/environments.json": { schema: "environments" },
        },
      },
      data: {
        ...tinyFolder().data,
        "data/models.json": { kart: model },
        "data/environments.json": { meadow: env },
      },
    });
    const worker: WorkerPort = {
      postMessage: () => undefined,
      terminate: () => undefined,
      onmessage: null,
      onerror: null,
    };
    const shown: { level: unknown[]; frame: unknown[] } = { level: [], frame: [] };
    const host = createGameHost({
      worker,
      bundle,
      renderer: {
        showLevel: (s: unknown) => shown.level.push(s),
        showFrame: (f: unknown) => shown.frame.push(f),
      },
      api: { ready: () => undefined, save: () => undefined, exit: () => undefined },
      clock: { now: () => 0, setInterval: () => 1, clearInterval: () => undefined },
      visible: () => true,
      testBridge: false,
      seed: 1,
      saved: null,
    });
    const send = (scene: unknown) =>
      worker.onmessage?.({ data: { type: "frame", seq: 1, stepMs: { mean: 0, max: 0 }, scene } });
    return { host, shown, send };
  }
  const frame3d = (model: string, over: Record<string, unknown> = {}) => ({
    type: "frame3d",
    tick: 1,
    camera: { x: 0, y: 5, z: -10, tx: 0, ty: 0, tz: 0, fov: 70, roll: 0, shake: 0 },
    objects: [{ id: "p", model, x: 0, y: 0, z: 0, f: [0, 0, 1], u: [0, 1, 0] }],
    effects: [],
    markers: [],
    engine: { pitch: 1, volume: 0.5 },
    texts: [],
    hud: [],
    sounds: [],
    overlay: { fade: 0, dim: 0 },
    minimap: false,
    ...over,
  });

  it("passes a 3D frame that uses the package's models and the built-in ones", async () => {
    const s = await setup3d();
    s.send(frame3d("kart"));
    s.send(frame3d("lib:kart"));
    expect(s.shown.frame).toHaveLength(2);
    expect(s.host.faults).toBe(0);
  });

  it("drops a model that is in neither the package nor the library, and counts it", async () => {
    const s = await setup3d();
    s.send(frame3d("lib:made-up"));
    s.send(frame3d("not-mine"));
    expect(s.host.faults).toBeGreaterThanOrEqual(2);
    for (const f of s.shown.frame) expect((f as { objects: unknown[] }).objects).toEqual([]);
  });

  it("a scene of the other dimension is a fault whichever game sends it", async () => {
    const s = await setup3d();
    s.send({ type: "frame", tick: 1, sprites: [], texts: [], hud: [], effects: [], sounds: [] });
    expect(s.shown.frame).toEqual([]);
    expect(s.host.faults).toBe(1);
    const flat = await setup();
    flat.fromWorker({
      type: "frame",
      seq: 1,
      stepMs: { mean: 0, max: 0 },
      scene: frame3d("kart"),
    });
    expect(flat.frames).toEqual([]);
    expect(flat.host.faults).toBe(1);
  });
});
