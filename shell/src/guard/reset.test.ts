/**
 * Factory reset and the recovery code through the guard (session 22). Kid mode is never weakened:
 * only the adult's socket can ask, a reset needs the PIN with its lock, and the code is a secret
 * that comes back once, to whoever asked with the PIN.
 */
import { type MemoryPlatform, memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { MAX_TRIES } from "../pin.ts";
import {
  RECOVERY_CODE_KEY,
  createRecoveryCodes,
  groupCode,
  makeRecoveryCode,
} from "../recovery-code.ts";
import { createLocalGuard, guardStoresOf } from "./local.ts";
import { GUARD_ACCESS, createGuardServer } from "./server.ts";

const PIN = "4321";
const RESET = ["reset.factory", "recovery.code.make", "recovery.code.state"] as const;

async function helper(platform: MemoryPlatform = memoryPlatform(new Uint8Array(32).fill(3))) {
  const requests: string[] = [];
  const guard = await createLocalGuard({
    stores: guardStoresOf(platform),
    clock: platform.clock,
    secret: () => platform.secret(),
    pinIterations: 2,
    reset: { request: async () => void requests.push("reset") },
  });
  const server = createGuardServer(guard, { adultGames: platform.stores.adult });
  const ask = async (role: string, type: string, fields: Record<string, unknown> = {}) =>
    server(role, { type, ...fields });
  return { platform, guard, ask, requests };
}

describe("factory reset and the recovery code (session 22)", () => {
  it("are the adult session's alone", async () => {
    for (const type of RESET) expect(GUARD_ACCESS[type], type).toEqual(["adult"]);
    const h = await helper();
    expect((await h.ask("adult", "pin.set", { pin: PIN })).ok).toBe(true);
    for (const type of RESET)
      for (const role of ["kid", "ai"])
        expect(await h.ask(role, type, { pin: PIN }), `${role} ${type}`).toEqual({
          ok: false,
          code: "forbidden",
          message: "Not allowed.",
        });
    expect(h.requests).toEqual([]);
  });

  it("needs the right PIN to reset, and wrong ones count in the PIN's own lock", async () => {
    const h = await helper();
    expect((await h.ask("adult", "pin.set", { pin: PIN })).ok).toBe(true);
    expect(await h.ask("adult", "reset.factory")).toMatchObject({ ok: false, code: "pin" });
    for (let i = 0; i < MAX_TRIES; i++)
      expect(await h.ask("adult", "reset.factory", { pin: "0000" })).toMatchObject({ ok: false });
    // locked: the right PIN waits too, here and for leaving kid mode alike
    expect(await h.ask("adult", "reset.factory", { pin: PIN })).toMatchObject({
      ok: false,
      code: "pin",
    });
    expect((await h.guard.state()).pinLockedSeconds).toBeGreaterThan(0);
    expect(h.requests).toEqual([]);
    h.platform.clock.advance(31_000);
    expect(await h.ask("adult", "reset.factory", { pin: PIN })).toEqual({ ok: true, data: {} });
    expect(h.requests).toEqual(["reset"]);
  });

  it("asks no PIN of a console that has none (nothing to protect yet)", async () => {
    const h = await helper();
    expect(await h.ask("adult", "reset.factory")).toEqual({ ok: true, data: {} });
    expect(h.requests).toEqual(["reset"]);
  });

  it("refuses when the PIN record is damaged: that is recovery's job", async () => {
    const h = await helper();
    await h.platform.stores.adult.set("pin", "{damaged");
    expect(await h.ask("adult", "reset.factory", { pin: PIN })).toMatchObject({
      ok: false,
      code: "pin",
    });
    expect(await h.ask("adult", "reset.factory")).toMatchObject({ ok: false, code: "pin" });
    expect(h.requests).toEqual([]);
  });

  it("refuses in a host that can't erase itself", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(3));
    const guard = await createLocalGuard({
      stores: guardStoresOf(platform),
      clock: platform.clock,
      secret: () => platform.secret(),
      pinIterations: 2,
    });
    await expect(guard.reset.factory(undefined)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses a reset while an update is going in", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(3));
    const requests: string[] = [];
    const guard = await createLocalGuard({
      stores: guardStoresOf(platform),
      clock: platform.clock,
      secret: () => platform.secret(),
      pinIterations: 2,
      reset: { request: async () => void requests.push("reset") },
      updates: {
        status: async () => ({ running: "1.0.0", phase: "installing" }),
        install: async () => undefined,
        restart: async () => undefined,
      },
    });
    await expect(guard.reset.factory(undefined)).rejects.toMatchObject({ code: "forbidden" });
    expect(requests).toEqual([]);
  });

  it("makes a recovery code only for the right PIN, returns it once, keeps only a hash", async () => {
    const h = await helper();
    expect(await h.ask("adult", "recovery.code.make", { pin: PIN })).toMatchObject({ ok: false });
    expect((await h.ask("adult", "pin.set", { pin: PIN })).ok).toBe(true);
    expect(await h.ask("adult", "recovery.code.state")).toEqual({
      ok: true,
      data: { made: false },
    });
    expect(await h.ask("adult", "recovery.code.make", { pin: "9999" })).toMatchObject({
      ok: false,
    });
    const made = await h.ask("adult", "recovery.code.make", { pin: PIN });
    expect(made.ok).toBe(true);
    const code = (made as { data: { code: string } }).data.code;
    expect(code).toMatch(/^\d{16}$/);
    expect(await h.ask("adult", "recovery.code.state")).toEqual({ ok: true, data: { made: true } });
    // stored as a salted hash, never as the digits
    const stored = (await h.platform.stores.adult.get(RECOVERY_CODE_KEY)) ?? "";
    expect(stored).not.toContain(code);
    expect(JSON.parse(stored)).toMatchObject({ hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    for (const key of await h.platform.stores.adult.keys())
      expect(await h.platform.stores.adult.get(key), key).not.toContain(code);
    // a new code replaces the old one
    const again = await h.ask("adult", "recovery.code.make", { pin: PIN });
    const next = (again as { data: { code: string } }).data.code;
    const codes = createRecoveryCodes(h.platform.stores.adult, h.platform.clock, 2);
    await expect(codes.service.verify(code)).rejects.toMatchObject({ code: "pin" });
    await expect(codes.service.verify(next)).resolves.toBeUndefined();
  });

  it("locks the code after wrong tries, and the lock survives a restart", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(3));
    const codes = createRecoveryCodes(platform.stores.adult, platform.clock, 2);
    const code = await codes.make();
    for (let i = 0; i < MAX_TRIES; i++)
      await expect(codes.service.verify("0000000000000000")).rejects.toMatchObject({ code: "pin" });
    // another process reading the same store, as recovery does after a restart
    const later = createRecoveryCodes(platform.stores.adult, platform.clock, 2);
    expect(await later.service.lockedSeconds()).toBeGreaterThan(0);
    await expect(later.service.verify(code)).rejects.toMatchObject({ code: "pin" });
    platform.clock.advance(31_000);
    await expect(later.service.verify(code)).resolves.toBeUndefined();
  });

  it("is 16 digits, every digit equally likely, and shown in groups of four", () => {
    // each byte value below 250 gives its last digit: 25 values for each digit
    for (let v = 0; v < 250; v++)
      expect(makeRecoveryCode((n) => n.fill(v))).toBe(String(v % 10).repeat(16));
    // 250 to 255 would make 0 to 5 come up more often: they are thrown away
    const skewed = (n: Uint8Array<ArrayBuffer>) => n.map((_, i) => (i < 6 ? 250 + i : 7));
    expect(makeRecoveryCode(skewed)).toBe("7".repeat(16));
    expect(groupCode("1234567890123456")).toBe("1234 5678 9012 3456");
    expect(makeRecoveryCode()).toMatch(/^\d{16}$/);
  });
});
