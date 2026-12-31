/** The guard's side of the Claude sign-in (session 23): who may save, refresh and forget it. */
import { createHash } from "node:crypto";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { FAKE_SIGN_IN } from "../testing.ts";
import { createLocalGuard, guardStoresOf } from "./local.ts";
import { createGuardServer } from "./server.ts";

const PIN = "4321";
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const FRESH = FAKE_SIGN_IN.replace("fake-refresh", "fake-refresh-2");

async function helper() {
  const platform = memoryPlatform(new Uint8Array(32).fill(3));
  let at = 1_000_000;
  const clock = { ...platform.clock, now: () => at };
  const guard = await createLocalGuard({
    stores: guardStoresOf(platform),
    clock,
    secret: () => platform.secret(),
    pinIterations: 2,
  });
  const server = createGuardServer(guard, { adultGames: platform.stores.adult });
  const ask = (role: string, type: string, fields: Record<string, unknown> = {}) =>
    server(role, { type, ...fields });
  const signedIn = async () => {
    await ask("adult", "signin.arm");
    expect(await ask("ai", "signin.save", { credentials: FAKE_SIGN_IN })).toMatchObject({
      ok: true,
    });
  };
  const access = async () => {
    const r = await ask("ai", "ai.access");
    return r.ok ? (r.data as { keys: { claudeSignIn?: string } }).keys.claudeSignIn : undefined;
  };
  return { guard, ask, signedIn, access, wait: (ms: number) => (at += ms) };
}

const FIELDS = { credentials: FAKE_SIGN_IN, was: hash(FAKE_SIGN_IN), next: null };

describe("the Claude sign-in in the guard", () => {
  it("lets each caller do only its part", async () => {
    const h = await helper();
    await h.ask("adult", "pin.set", { pin: PIN });
    for (const type of ["signin.arm", "signin.forget", "signin.save", "signin.update"])
      expect(await h.ask("kid", type, FIELDS), type).toMatchObject({ code: "forbidden" });
    for (const type of ["signin.save", "signin.update"])
      expect(await h.ask("adult", type, FIELDS), type).toMatchObject({ code: "forbidden" });
    for (const type of ["signin.arm", "signin.forget"])
      expect(await h.ask("ai", type, FIELDS), type).toMatchObject({ code: "forbidden" });
  });

  it("saves only while an adult is signing in, once, and never in kid mode", async () => {
    const h = await helper();
    const save = () => h.ask("ai", "signin.save", { credentials: FAKE_SIGN_IN });
    expect(await save()).toMatchObject({ code: "forbidden" });
    await h.ask("adult", "signin.arm");
    h.wait(16 * 60_000);
    expect(await save()).toMatchObject({ code: "forbidden" });
    await h.ask("adult", "signin.arm");
    expect(await save()).toMatchObject({ ok: true });
    expect(await save()).toMatchObject({ code: "forbidden" });
    await h.ask("adult", "pin.set", { pin: PIN });
    await h.ask("adult", "signin.arm");
    await h.ask("adult", "mode.enterKid");
    expect(await save()).toMatchObject({ code: "forbidden" });
  });

  it("refuses what isn't a sign-in", async () => {
    const h = await helper();
    for (const credentials of [
      "",
      "{}",
      "not json",
      FAKE_SIGN_IN.replace(/sk-ant-ort01[^"]*/, ""),
    ]) {
      await h.ask("adult", "signin.arm");
      expect(await h.ask("ai", "signin.save", { credentials }), credentials).toMatchObject({
        ok: false,
      });
    }
    expect(await h.access()).toBeUndefined();
  });

  it("gives it to the AI service alone, and only says whether there is one", async () => {
    const h = await helper();
    await h.signedIn();
    expect(await h.access()).toBe(FAKE_SIGN_IN);
    const view = await h.ask("adult", "accounts.view");
    expect(view).toMatchObject({ data: { claude: "signed-in" } });
    expect(JSON.stringify(view)).not.toMatch(/sk-ant/);
    expect(await h.guard.scrub(`failed with ${"sk-ant-ort01-forge-fake-refresh"}`)).toBe(
      "failed with [key]",
    );
  });

  it("keeps a refresh, even in kid mode, but only of the stored one", async () => {
    const h = await helper();
    await h.signedIn();
    await h.ask("adult", "pin.set", { pin: PIN });
    await h.ask("adult", "mode.enterKid");
    await h.ask("ai", "signin.update", { was: hash("something else"), next: FRESH });
    expect(await h.access()).toBe(FAKE_SIGN_IN);
    await h.ask("ai", "signin.update", { was: hash(FAKE_SIGN_IN), next: FRESH });
    expect(await h.access()).toBe(FRESH);
  });

  it("drops an ended sign-in and says so, and a sign-out stays signed out", async () => {
    const h = await helper();
    await h.signedIn();
    await h.ask("ai", "signin.update", { was: hash(FAKE_SIGN_IN), next: null });
    expect(await h.access()).toBeUndefined();
    expect(await h.ask("adult", "accounts.view")).toMatchObject({ data: { claude: "ended" } });
    await h.signedIn();
    await h.ask("adult", "signin.forget");
    await h.ask("ai", "signin.update", { was: hash(FAKE_SIGN_IN), next: FRESH });
    expect(await h.access()).toBeUndefined();
    expect(await h.ask("adult", "accounts.view")).toMatchObject({ data: { claude: "none" } });
  });
});
