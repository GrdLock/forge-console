/**
 * Signing in to Claude (session 23): an adult's alone, kept sealed like the keys, and nothing of
 * it ever in an answer to the launcher. Run for a PC here and, from paired.test.ts, the way the
 * OS image runs it.
 */
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { FAKE_CODE, FAKE_SIGN_IN, data, fakeClaude, isPairedShell, testShell } from "./testing.ts";

const TOKENS = /sk-ant-/;

async function adult() {
  const calls: string[] = [];
  const platform = memoryPlatform(new Uint8Array(32).fill(5));
  const t = await testShell({ platform, claude: fakeClaude(calls) });
  const view = async () => data(await t.call("accounts.get"));
  const signIn = async () => {
    data(await t.call("claude.start"));
    return data(await t.call("claude.code", { code: FAKE_CODE }));
  };
  return { t, calls, platform, view, signIn };
}

/** Everything the stores hold, as one text. */
async function stored(platform: ReturnType<typeof memoryPlatform>): Promise<string> {
  const store = platform.stores.adult;
  return String(await store.get("claude-signin"));
}

describe("signing in to Claude", () => {
  it("gives the address, takes the code and keeps the sign-in sealed", async () => {
    const h = await adult();
    expect((await h.view()).claude).toBe("none");
    const { url } = data(await h.t.call("claude.start")) as { url: string };
    expect(new URL(url).hostname).toBe("claude.ai");
    const after = await h.t.call("claude.code", { code: FAKE_CODE });
    expect(after).toMatchObject({ ok: true, data: { claude: "signed-in" } });
    expect(JSON.stringify(after)).not.toMatch(TOKENS);
    expect(JSON.stringify(await h.t.call("state"))).not.toMatch(TOKENS);
    if (!isPairedShell()) {
      expect(await stored(h.platform)).toContain('"iv"');
      expect(await stored(h.platform)).not.toMatch(TOKENS);
    }
  });

  it("keeps nothing for a wrong code", async () => {
    const h = await adult();
    data(await h.t.call("claude.start"));
    const r = await h.t.call("claude.code", { code: "wrong-code" });
    expect(r).toMatchObject({
      ok: false,
      message: "That code didn't work. Start the sign-in again.",
    });
    expect((await h.view()).claude).toBe("none");
  });

  it("signs out: the program is told and the stored sign-in goes", async () => {
    const h = await adult();
    await h.signIn();
    expect(data(await h.t.call("claude.signOut"))).toMatchObject({ claude: "none" });
    expect(h.calls).toContain("signOut");
  });

  it("is refused to kid mode, which sees nothing of it", async () => {
    const h = await adult();
    await h.signIn();
    data(await h.t.call("pin.set", { pin: "4321" }));
    data(await h.t.call("mode.enterKid"));
    for (const type of [
      "claude.start",
      "claude.code",
      "claude.cancel",
      "claude.signOut",
      "accounts.get",
    ])
      expect(await h.t.call(type as "claude.start", { code: FAKE_CODE }), type).toMatchObject({
        ok: false,
        code: "forbidden",
      });
    const state = JSON.stringify(await h.t.call("state"));
    expect(state).not.toMatch(/signIn|claude|sk-ant/i);
    expect(h.calls.filter((c) => c === "signOut")).toEqual([]);
    data(await h.t.call("mode.enterAdult", { pin: "4321" }));
    expect((await h.view()).claude).toBe("signed-in");
  });

  it("tells an adult when the sign-in has ended, and nobody else", async () => {
    const h = await adult();
    await h.signIn();
    expect(data(await h.t.call("state"))).not.toHaveProperty("signInEnded");
    const was = await hash(FAKE_SIGN_IN);
    // as the AI service reports it on a PC; on the device it goes straight to the guard
    if (isPairedShell()) return;
    await h.t.shell.signInChanged({ was, next: null });
    expect(data(await h.t.call("state"))).toMatchObject({ signInEnded: true });
    expect((await h.view()).claude).toBe("ended");
    data(await h.t.call("pin.set", { pin: "4321" }));
    data(await h.t.call("mode.enterKid"));
    expect(data(await h.t.call("state"))).not.toHaveProperty("signInEnded");
  });

  it("takes a refresh only for the sign-in it came from", async () => {
    if (isPairedShell()) return;
    const h = await adult();
    await h.signIn();
    const fresh = FAKE_SIGN_IN.replace("fake-refresh", "fake-refresh-2");
    const was = await hash(FAKE_SIGN_IN);
    data(await h.t.call("claude.signOut"));
    // signed out while a build was running: its refresh must not sign the console back in
    await h.t.shell.signInChanged({ was, next: fresh });
    expect((await h.view()).claude).toBe("none");
  });
});

async function hash(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Buffer.from(bytes).toString("hex");
}
