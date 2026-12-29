/**
 * Recovery's decisions (session 22) against a made-up system. Kid mode is never weakened: every
 * action but Try again and Restart needs the adult PIN (or, to reset or set a new PIN, the
 * recovery code), wrong tries count in the guard's own lock, and recovery changes nothing but
 * what was chosen.
 */
import { type MemoryPlatform, memoryPlatform } from "@forge/platform";
import { createLocalGuard, createRecoveryCodes, guardStoresOf } from "@forge/shell/guard";
import { describe, expect, it } from "vitest";
import {
  type DataPartition,
  type RecoverySystem,
  type SlotInfo,
  createRecovery,
  prepareData,
} from "./core.ts";
import type { RecoveryView } from "./protocol.ts";

const PIN = "4821";

interface FakeOptions {
  readonly mounts?: boolean[];
  readonly exists?: boolean;
  readonly discard?: boolean;
  readonly zero?: boolean;
  readonly why?: RecoverySystem["why"];
  readonly env?: Record<string, string>;
  readonly manifest?: { compatible: string; version: string } | "unsigned";
  readonly mkfsFails?: boolean;
  /** fsck waits for this, as a slow repair does. */
  readonly fsckGate?: Promise<void>;
}

function fake(platform: MemoryPlatform, o: FakeOptions = {}) {
  const calls: string[] = [];
  const lines: string[] = [];
  const env: Record<string, string> = { ...o.env };
  let mounted = false;
  const mounts = [...(o.mounts ?? [true])];
  const slots: SlotInfo[] = [
    { slot: "rootfs.0", bootname: "A", version: "1.2.0", installs: 1 },
    { slot: "rootfs.1", bootname: "B", version: "1.2.0", installs: 1 },
  ];
  const data: DataPartition = {
    exists: async () => o.exists ?? true,
    mounted: async () => mounted,
    fsck: async (how) => {
      calls.push(`fsck ${how}`);
      await o.fsckGate;
      return 1;
    },
    mount: async () => {
      calls.push("mount");
      mounted = mounts.length > 1 ? mounts.shift()! : (mounts[0] ?? true);
      return mounted;
    },
    unmount: async () => void (calls.push("unmount"), (mounted = false)),
    discard: async () => (calls.push("discard"), o.discard ?? true),
    readsZero: async () => (calls.push("read back"), o.zero ?? true),
    zeroFill: async (progress) => {
      calls.push("zero-fill");
      progress(50);
    },
    mkfs: async () => {
      calls.push("mkfs");
      if (o.mkfsFails) throw new Error("mkfs failed");
      mounts.splice(0, mounts.length, true);
    },
  };
  const sys: RecoverySystem = {
    why: o.why ?? "buttons",
    recoveryVersion: "1.0.0",
    compatible: "forge-test",
    data,
    guardStore: () => platform.stores.adult,
    env: {
      get: async (name) => env[name],
      set: async (name, v) => {
        calls.push(`env ${name}=${v ?? ""}`);
        if (v === undefined) delete env[name];
        else env[name] = v;
      },
    },
    rauc: {
      info: async () => {
        if (o.manifest === "unsigned") throw new Error("bad signature");
        return o.manifest ?? { compatible: "forge-test", version: "1.1.0" };
      },
      install: async (_bundle, progress) => {
        calls.push("install");
        progress(50);
        slots[1] = { ...slots[1]!, installs: 2, version: "1.1.0" };
      },
      slots: async () => slots.map((s) => ({ ...s })),
      markActive: async (slot) => void calls.push(`active ${slot}`),
      markGood: async (slot) => void calls.push(`good ${slot}`),
    },
    clock: platform.clock,
    cardBundles: async () => [
      { name: "forge-1.1.0.raucb", size: 100 },
      { name: "older.raucb", size: 100 },
    ],
    stage: async (name) => (calls.push(`stage ${name}`), "/run/staged.raucb"),
    unstage: async () => void calls.push("unstage"),
    battery: () => undefined,
    logs: async () => [{ name: "1.log", lines: ["why: timeout"] }],
    noteReset: async (erase) => void calls.push(`note ${erase}`),
    reboot: async () => void calls.push("reboot"),
    pinIterations: 2,
    log: (line) => void lines.push(line),
  };
  const recovery = createRecovery(sys);
  const ask = async (type: string, fields: Record<string, unknown> = {}) =>
    recovery.handle({ type, ...fields });
  const state = async () => ((await ask("state")) as { data: RecoveryView }).data;
  return { recovery, ask, state, calls, lines, env, slots };
}

/** A console as the launcher left it: a PIN, a code, a child, kid mode, settings and lists. */
async function console_(opts: FakeOptions = {}) {
  const platform = memoryPlatform(new Uint8Array(32).fill(5));
  const guard = await createLocalGuard({
    stores: guardStoresOf(platform),
    clock: platform.clock,
    secret: () => platform.secret(),
    pinIterations: 2,
  });
  await guard.setPin(PIN);
  const code = await guard.reset.makeCode(PIN);
  await guard.saveSettings({ ...(await guard.settings()), monthlyCapUsd: 42 });
  await guard.setApproval("games", "some-game", true);
  await guard.enterKid();
  const f = fake(platform, opts);
  await f.recovery.start();
  return { platform, code, ...f };
}

/** Every record of the guard's three stores, to compare before and after. */
async function records(platform: MemoryPlatform): Promise<Record<string, string | undefined>> {
  const out: Record<string, string | undefined> = {};
  for (const id of ["adult", "kid", "system"] as const)
    for (const key of await platform.stores[id].keys())
      out[`${id}/${key}`] = await platform.stores[id].get(key);
  return out;
}

const ok = (r: { ok: boolean }) => expect(r).toMatchObject({ ok: true });
const refused = (r: { ok: boolean }) => expect(r).toMatchObject({ ok: false });

describe("the data partition (rule 4: damaged only after fsck)", () => {
  function partition(mounts: boolean[], exists = true) {
    const calls: string[] = [];
    let i = 0;
    const data = {
      exists: async () => exists,
      mounted: async () => false,
      fsck: async (how: "preen" | "yes") => (calls.push(`fsck ${how}`), how === "preen" ? 1 : 4),
      mount: async () => (calls.push("mount"), mounts[i++] ?? false),
    } as unknown as DataPartition;
    return { data, calls };
  }

  it("is mounted after a repair, and then it is a normal mount", async () => {
    const p = partition([true]);
    expect(await prepareData(p.data)).toBe("ok");
    expect(p.calls).toEqual(["fsck preen", "mount"]);
  });

  it("tries a full repair before calling it damaged", async () => {
    const p = partition([false, true]);
    expect(await prepareData(p.data)).toBe("ok");
    expect(p.calls).toEqual(["fsck preen", "mount", "fsck yes", "mount"]);
  });

  it("is damaged only when fsck was tried and it still won't mount", async () => {
    const p = partition([false, false]);
    expect(await prepareData(p.data)).toBe("damaged");
    expect(p.calls).toEqual(["fsck preen", "mount", "fsck yes", "mount"]);
    expect(await prepareData(partition([], false).data)).toBe("damaged");
  });

  it("asks the PIN after a repair that mounted, as after any mount", async () => {
    const c = await console_({ mounts: [true] });
    expect((await c.state()).data).toBe("ok");
    refused(await c.ask("reset", { held: true }));
    expect(c.calls).not.toContain("discard");
  });

  it("erases a partition that won't mount after holding A, and offers nothing else", async () => {
    const c = await console_({ mounts: [false, false] });
    const view = await c.state();
    expect(view).toMatchObject({ data: "damaged", pin: "corrupt" });
    refused(await c.ask("reinstall", { name: "forge-1.1.0.raucb", held: true }));
    refused(await c.ask("log", { held: true }));
    refused(await c.ask("pin.new", { code: c.code, pin: "1111" }));
    refused(await c.ask("reset", {}));
    ok(await c.ask("reset", { held: true }));
    await c.recovery.idle();
    expect(c.calls).toContain("mkfs");
  });
});

describe("what recovery asks for", () => {
  it("lets anyone try again or restart, and asks the PIN for everything else", async () => {
    const c = await console_();
    refused(await c.ask("reinstall", { name: "forge-1.1.0.raucb" }));
    refused(await c.ask("reset", {}));
    refused(await c.ask("reset", { held: true }));
    refused(await c.ask("log", {}));
    expect(c.calls).toEqual(["fsck preen", "mount"]);
    ok(await c.ask("try-again"));
    expect(c.calls.slice(-3)).toEqual(["good rootfs.0", "good rootfs.1", "reboot"]);
  });

  it("counts wrong PINs in the guard's own lock, which holds in the system too", async () => {
    const c = await console_();
    for (let i = 0; i < 5; i++) refused(await c.ask("log", { pin: "0000" }));
    expect((await c.state()).pinLockedSeconds).toBeGreaterThan(0);
    refused(await c.ask("log", { pin: PIN }));
    // the system after a restart: the same record, still locked
    const guard = await createLocalGuard({
      stores: guardStoresOf(c.platform),
      clock: c.platform.clock,
      secret: () => c.platform.secret(),
      pinIterations: 2,
    });
    expect((await guard.state()).pinLockedSeconds).toBeGreaterThan(0);
    await expect(guard.enterAdult(PIN)).rejects.toMatchObject({ code: "pin" });
  });

  it("takes the recovery code to reset, never to reinstall or read logs", async () => {
    const c = await console_();
    refused(await c.ask("reinstall", { name: "forge-1.1.0.raucb", code: c.code }));
    refused(await c.ask("log", { code: c.code }));
    refused(await c.ask("reset", { code: "1111222233334444" }));
    ok(await c.ask("reset", { code: c.code.replace(/(\d{4})/g, "$1 ") }));
    await c.recovery.idle();
    expect(c.calls).toContain("mkfs");
  });

  it("locks the code after wrong tries", async () => {
    const c = await console_();
    for (let i = 0; i < 5; i++) refused(await c.ask("reset", { code: "1111222233334444" }));
    expect((await c.state()).codeLockedSeconds).toBeGreaterThan(0);
    refused(await c.ask("reset", { code: c.code }));
    expect(c.calls).not.toContain("discard");
  });

  it("asks no PIN of a console that has none, but a reset still needs A held", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(5));
    const f = fake(platform);
    await f.recovery.start();
    expect((await f.state()).pin).toBe("none");
    ok(await f.ask("log"));
    refused(await f.ask("reset"));
    ok(await f.ask("reset", { held: true }));
  });

  it("answers nothing while the data partition is still being checked", async () => {
    // a broken superblock: the first mount fails, and the repair (fsck -y) takes a while
    const platform = memoryPlatform(new Uint8Array(32).fill(5));
    const guard = await createLocalGuard({
      stores: guardStoresOf(platform),
      clock: platform.clock,
      secret: () => platform.secret(),
      pinIterations: 2,
    });
    await guard.setPin(PIN);
    let repaired!: () => void;
    const f = fake(platform, {
      mounts: [false, true],
      fsckGate: new Promise((r) => (repaired = r)),
    });
    const starting = f.recovery.start();
    // asked while fsck runs: neither a held reset nor the state is answered yet...
    const reset = f.ask("reset", { held: true });
    const view = f.state();
    let answered = false;
    void reset.then(() => (answered = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(answered).toBe(false);
    repaired();
    await starting;
    // ...and once it mounts, the PIN applies: the held reset is refused and nothing is erased
    refused(await reset);
    expect((await view).data).toBe("ok");
    expect(f.calls).not.toContain("mkfs");
    expect(f.calls).not.toContain("discard");
  });

  it("refuses anything it doesn't know", async () => {
    const c = await console_();
    for (const bad of [
      null,
      "state",
      [],
      { type: "toString" },
      { type: "__proto__" },
      { type: "mount" },
    ])
      refused(await c.recovery.handle(bad));
  });
});

describe("recovery changes only what was chosen (rule 2)", () => {
  it("leaves every record alone on Try again, reinstall and restart", async () => {
    const c = await console_();
    const before = await records(c.platform);
    ok(await c.ask("reinstall", { name: "forge-1.1.0.raucb", pin: PIN }));
    await c.recovery.idle();
    ok(await c.ask("try-again"));
    ok(await c.ask("restart"));
    expect(await records(c.platform)).toEqual(before);
    // the console comes back in kid mode, with the same child, settings and lists
    const guard = await createLocalGuard({
      stores: guardStoresOf(c.platform),
      clock: c.platform.clock,
      secret: () => c.platform.secret(),
      pinIterations: 2,
    });
    expect(guard.mode()).toBe("kid");
    expect((await guard.settings()).monthlyCapUsd).toBe(42);
    expect(await guard.approvals("games")).toEqual(["some-game"]);
  });

  it("sets a new PIN with the code and changes nothing else", async () => {
    const c = await console_();
    const before = await records(c.platform);
    refused(await c.ask("pin.new", { code: "1111222233334444", pin: "1357" }));
    // the wrong code's try is in the code's record: start the comparison after it
    const afterWrong = await records(c.platform);
    expect(Object.keys(afterWrong).filter((k) => afterWrong[k] !== before[k])).toEqual([
      "adult/recoverycode",
    ]);
    ok(await c.ask("pin.new", { code: c.code, pin: "1357" }));
    const after = await records(c.platform);
    const changed = Object.keys({ ...afterWrong, ...after }).filter(
      (k) => after[k] !== afterWrong[k],
    );
    expect(changed.sort()).toEqual(["adult/pin", "adult/recoverycode"]);
    const guard = await createLocalGuard({
      stores: guardStoresOf(c.platform),
      clock: c.platform.clock,
      secret: () => c.platform.secret(),
      pinIterations: 2,
    });
    expect(guard.mode()).toBe("kid");
    await expect(guard.enterAdult(PIN)).rejects.toMatchObject({ code: "pin" });
    await guard.enterAdult("1357");
    expect(guard.mode()).toBe("adult");
  });
});

describe("reinstalling a system", () => {
  it("installs a signed bundle at or above recovery's version and makes its slot active", async () => {
    const c = await console_();
    ok(await c.ask("reinstall", { name: "forge-1.1.0.raucb", pin: PIN }));
    await c.recovery.idle();
    expect((await c.state()).job).toMatchObject({
      kind: "reinstall",
      phase: "done",
      version: "1.1.0",
    });
    expect(c.calls).toEqual(
      expect.arrayContaining(["stage forge-1.1.0.raucb", "install", "active rootfs.1", "unstage"]),
    );
  });

  for (const [what, manifest, refusal] of [
    ["an unsigned bundle", "unsigned", "unsigned"],
    ["another device's bundle", { compatible: "forge-other", version: "1.1.0" }, "wrong-device"],
    ["a version below the factory one", { compatible: "forge-test", version: "0.9.9" }, "older"],
  ] as const) {
    it(`refuses ${what}, and nothing is written`, async () => {
      const c = await console_({ manifest });
      ok(await c.ask("reinstall", { name: "forge-1.1.0.raucb", pin: PIN }));
      await c.recovery.idle();
      expect((await c.state()).job).toMatchObject({ phase: "failed", refusal });
      expect(c.calls).not.toContain("install");
      expect(c.calls).toContain("unstage");
    });
  }

  it("goes back to the factory version itself", async () => {
    const c = await console_({ manifest: { compatible: "forge-test", version: "1.0.0" } });
    ok(await c.ask("reinstall", { name: "forge-1.1.0.raucb", pin: PIN }));
    await c.recovery.idle();
    expect((await c.state()).job).toMatchObject({ phase: "done", version: "1.0.0" });
  });

  it("takes only a file that is on the card, by its plain name", async () => {
    const c = await console_();
    for (const name of [
      "../data/forge/guard/policy.raucb",
      "nothere.raucb",
      "x/forge-1.1.0.raucb",
    ]) {
      ok(await c.ask("reinstall", { name, pin: PIN }));
      await c.recovery.idle();
      expect((await c.state()).job).toMatchObject({ phase: "failed", refusal: "missing" });
    }
    expect(c.calls.some((x) => x.startsWith("stage"))).toBe(false);
  });
});

describe("erasing (rule 1: an erase that really erases)", () => {
  it("discards, reads back zeros, makes it new, clears the request and gives fresh tries", async () => {
    const c = await console_();
    ok(await c.ask("reset", { pin: PIN }));
    await c.recovery.idle();
    expect((await c.state()).job).toMatchObject({ kind: "reset", phase: "done", erase: "discard" });
    const from = c.calls.indexOf("env FORGE_RECOVERY=reset");
    expect(c.calls.slice(from)).toEqual([
      "env FORGE_RECOVERY=reset",
      "unmount",
      "discard",
      "read back",
      "mkfs",
      "mount",
      "note discard",
      "env FORGE_RECOVERY=",
      "good rootfs.0",
      "good rootfs.1",
    ]);
    expect(c.env.FORGE_RECOVERY).toBeUndefined();
  });

  it("writes zeros over all of it when the discard doesn't read back as zeros", async () => {
    const c = await console_({ zero: false });
    ok(await c.ask("reset", { pin: PIN }));
    await c.recovery.idle();
    expect((await c.state()).job).toMatchObject({ phase: "done", erase: "zero-fill" });
    expect(c.calls).toEqual(expect.arrayContaining(["discard", "read back", "zero-fill", "mkfs"]));
  });

  it("writes zeros when the storage won't discard at all", async () => {
    const c = await console_({ discard: false });
    ok(await c.ask("reset", { pin: PIN }));
    await c.recovery.idle();
    expect((await c.state()).job).toMatchObject({ erase: "zero-fill" });
    expect(c.calls).not.toContain("read back");
    expect(c.calls).toContain("zero-fill");
  });

  it("keeps the request when it is cut short, so the next start carries on", async () => {
    const c = await console_({ mkfsFails: true });
    ok(await c.ask("reset", { pin: PIN }));
    await c.recovery.idle();
    expect((await c.state()).job).toMatchObject({ phase: "failed" });
    expect(c.env.FORGE_RECOVERY).toBe("reset");
  });

  it("carries out a reset an adult asked for in the launcher, without asking again", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(5));
    const f = fake(platform, { why: "reset", env: { FORGE_RECOVERY: "reset" } });
    await f.recovery.start();
    await f.recovery.idle();
    expect(f.calls).toEqual(
      expect.arrayContaining(["discard", "mkfs", "env FORGE_RECOVERY=", "reboot"]),
    );
  });

  it("erases nothing for a reset the bootloader's record doesn't hold", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(5));
    const f = fake(platform, { why: "reset" });
    await f.recovery.start();
    await f.recovery.idle();
    expect(f.calls).not.toContain("discard");
  });
});

describe("the recovery code is a secret (rule 3)", () => {
  it("is never in an answer or a log line", async () => {
    const c = await console_();
    const seen: string[] = [];
    seen.push(JSON.stringify(await c.ask("state")));
    seen.push(JSON.stringify(await c.ask("reset", { code: "1111222233334444" })));
    seen.push(JSON.stringify(await c.ask("pin.new", { code: c.code, pin: "1357" })));
    seen.push(JSON.stringify(await c.ask("log", { pin: "1357" })));
    seen.push(JSON.stringify(await c.ask("reset", { code: c.code })));
    await c.recovery.idle();
    seen.push(JSON.stringify(await c.ask("state")), ...c.lines);
    for (const text of seen) expect(text).not.toContain(c.code);
    const stored = createRecoveryCodes(c.platform.stores.adult, c.platform.clock, 2);
    expect(await stored.service.state()).toBe("set");
  });
});
