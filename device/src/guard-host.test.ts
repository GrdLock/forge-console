/**
 * The OS image's helpers wired the way the image wires them, on real sockets: the root helper
 * behind one socket per caller, and the AI service asking it for keys on its own socket. What
 * these tests can't give is the operating system's part (who may open which socket, who may read
 * which folder); the virtual machine tests prove that (os/scripts/vm.py).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { type Server, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AiService, AiServiceConfig } from "@forge/ai-service";
import { remoteAi } from "@forge/ai-service/remote";
import { fixedResolver, serveAi } from "@forge/ai-service/remote/server";
import { fileStore } from "@forge/platform/node";
import { ROLES, type Role, approvedGamesStore, createRemoteGuard } from "@forge/shell/guard";
import { type GuardHost, createGuardHost } from "./guard-host.ts";
import { type Channel, connectChannel, serveChannel } from "./socket-channel.ts";

const KEY = "sk-test-0123456789abcdef";
const PIN = "4821";

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});
let n = 0;

function listen(
  dir: string,
  name: string,
  handler: (m: unknown) => Promise<unknown>,
): Promise<string> {
  const path =
    process.platform === "win32"
      ? `\\\\.\\pipe\\forge-guard-test-${process.pid}-${n++}`
      : join(dir, `${name}.sock`);
  const server: Server = createServer();
  const open = new Set<import("node:net").Socket>();
  server.on("connection", (s) => {
    open.add(s);
    s.on("close", () => open.delete(s));
  });
  serveChannel(server, handler);
  cleanup.push(
    () =>
      new Promise<void>((done) => {
        for (const s of open) s.destroy();
        server.close(() => done());
      }),
  );
  return new Promise((done) => server.listen(path, () => done(path)));
}

async function image() {
  const root = mkdtempSync(join(tmpdir(), "forge-image-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const dirs = {
    guard: join(root, "guard"),
    adult: join(root, "adult"),
    roms: join(root, "roms"),
    kidRoms: join(root, "kid-roms"),
    run: join(root, "run"),
  };
  for (const d of Object.values(dirs)) mkdirSync(d);
  mkdirSync(join(dirs.roms, "nes"));
  writeFileSync(join(dirs.roms, "nes", "Good.nes"), "good");
  writeFileSync(join(dirs.roms, "nes", "Other.nes"), "other");

  const systemctl: string[] = [];
  const start = (): Promise<GuardHost> =>
    createGuardHost({
      guardDir: dirs.guard,
      adultDir: dirs.adult,
      romsDir: dirs.roms,
      kidRomsDir: dirs.kidRoms,
      systemctl: async (args) => void systemctl.push(args.join(" ")),
      pinIterations: 2,
      switchDelayMs: 1,
    });
  const host = await start();

  const channels = {} as Record<Role, Channel>;
  for (const role of ROLES) {
    const path = await listen(dirs.run, `guard-${role}`, (m) => host.server(role, m));
    channels[role] = connectChannel(path);
    cleanup.push(() => channels[role].close());
  }
  const raw = (role: Role, request: Record<string, unknown>) =>
    channels[role].send(request) as Promise<{ ok: boolean; code?: string; data?: unknown }>;
  const session = (role: Role) => createRemoteGuard(channels[role].send);
  const switched = () => new Promise((r) => setTimeout(r, 40));
  return { dirs, host, start, systemctl, channels, raw, session, switched };
}

/** A stored recipe game (no declaration: it reads as Strict's levels). */
const SPACE_CAT = '{"title":"Space Cat","head":0,"versions":[{}]}';
const SPACE_CAT_2 = '{"title":"Space Cat 2","head":0,"versions":[{}]}';

describe("the root helper behind its sockets", () => {
  it("tells each caller who it is by the socket it used", async () => {
    const t = await image();
    for (const role of ROLES) expect((await t.session(role)).role).toBe(role);
    // Saying so in the message changes nothing.
    expect(await t.raw("kid", { type: "hello", role: "adult" })).toEqual({
      ok: true,
      data: { role: "kid" },
    });
  });

  it("keeps the PIN, the keys and the adult's records in root's folder and nowhere else", async () => {
    const t = await image();
    const { guard } = await t.session("adult");
    await guard.setPin(PIN);
    await guard.accounts.setKey("claude", KEY);
    await guard.saveSettings({ ...(await guard.settings()), kidDailyMinutes: 45 });
    expect(readdirSync(t.dirs.guard).sort()).toEqual(["policy.json", "secret.hex", "system.json"]);
    expect(readdirSync(t.dirs.adult)).toEqual([]);
    // Even root's own copy of the key is encrypted, and the PIN is not stored as typed.
    const policy = readFileSync(join(t.dirs.guard, "policy.json"), "utf8");
    expect(policy).not.toContain(KEY);
    expect(policy).not.toContain(PIN);
  });

  it("gives the kid's socket nothing of the adult's side", async () => {
    const t = await image();
    const adult = (await t.session("adult")).guard;
    await adult.setPin(PIN);
    await adult.accounts.setKey("claude", KEY);
    for (const type of [
      "accounts.view",
      "accounts.setKey",
      "settings.get",
      "settings.save",
      "history.list",
      "approvals.set",
      "pin.set",
      "mode.enterKid",
      "ai.access",
      "art.stamp",
      "art.allow",
    ]) {
      const answer = await t.raw("kid", { type, provider: "claude", key: "sk-kid", pin: "0000" });
      expect(answer, type).toEqual({ ok: false, code: "forbidden", message: "Not allowed." });
    }
    expect(JSON.stringify(await t.raw("ai", { type: "ai.access" }))).toContain(KEY);
    expect(JSON.stringify(await t.raw("adult", { type: "ai.access" }))).not.toContain(KEY);
  });

  it("puts an approved ROM in the kid's folder and takes it out again", async () => {
    const t = await image();
    const { guard } = await t.session("adult");
    await guard.setApproval("roms", "nes/Good.nes", true);
    expect(readdirSync(join(t.dirs.kidRoms, "nes"))).toEqual(["Good.nes"]);
    await guard.setApproval("roms", "nes/../../guard/policy.json", true);
    expect(readdirSync(join(t.dirs.kidRoms, "nes"))).toEqual(["Good.nes"]);
    await guard.setApproval("roms", "nes/Good.nes", false);
    expect(existsSync(join(t.dirs.kidRoms, "nes"))).toBe(false);
  });

  it("shows a kid session only the adult games that are approved, read fresh", async () => {
    const t = await image();
    const adultGames = fileStore(t.dirs.adult, "adult");
    await adultGames.set("games/space-cat", SPACE_CAT);
    await adultGames.set("games/grown-up-game", '{"title":"Not for kids"}');
    await (await t.session("adult")).guard.setApproval("games", "space-cat", true);

    const kid = await t.session("kid");
    const store = approvedGamesStore(kid.approvedGames);
    expect(await store.keys("games/")).toEqual(["games/space-cat"]);
    expect(await store.get("games/space-cat")).toBe(SPACE_CAT);
    expect(await store.get("games/grown-up-game")).toBeUndefined();
    await expect(store.set("games/space-cat", "{}")).rejects.toThrow();

    await adultGames.set("games/space-cat", SPACE_CAT_2);
    expect(await store.get("games/space-cat")).toBe(SPACE_CAT_2);
  });

  it("swaps the sessions on a mode change, and only with the right PIN on the way back", async () => {
    const t = await image();
    const adult = (await t.session("adult")).guard;
    await adult.setPin(PIN);
    await adult.setApproval("roms", "nes/Good.nes", true);
    await adult.enterKid();
    expect(adult.switching()).toBe("kid");
    await t.switched();
    expect(t.systemctl).toEqual([
      "stop forge-shell@adult.service",
      "start --no-block forge-shell@kid.service",
    ]);
    t.systemctl.length = 0;

    const kid = (await t.session("kid")).guard;
    await expect(kid.enterAdult("0000")).rejects.toThrow();
    await expect(kid.enterAdult("")).rejects.toThrow();
    await t.switched();
    expect(t.systemctl).toEqual([]);
    expect(t.host.guard.mode()).toBe("kid");

    await kid.enterAdult(PIN);
    await t.switched();
    expect(t.systemctl).toEqual([
      "stop forge-shell@kid.service",
      "start --no-block forge-shell@adult.service",
    ]);
    // The kid's session, still open for a moment, can't use the PIN screen as an oracle now.
    expect(await t.raw("kid", { type: "mode.enterAdult", pin: PIN })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
  });

  it("comes back in the mode it was in, and in kid mode when its records are damaged", async () => {
    const t = await image();
    const adult = (await t.session("adult")).guard;
    await adult.setPin(PIN);
    await adult.enterKid();
    await t.switched();
    t.systemctl.length = 0;

    const again = await t.start();
    expect(again.guard.mode()).toBe("kid");
    await again.showSession();
    expect(t.systemctl).toEqual([
      "stop forge-shell@adult.service",
      "start --no-block forge-shell@kid.service",
    ]);

    await (await t.session("kid")).guard.enterAdult(PIN);
    await t.switched();
    expect((await t.start()).guard.mode()).toBe("adult");
    // A PIN was set, the mode says adult, but the PIN record is unreadable: kid mode.
    writeFileSync(join(t.dirs.guard, "policy.json"), JSON.stringify({ pin: "garbage" }));
    expect((await t.start()).guard.mode()).toBe("kid");
  });

  it("starts in adult mode on a new device, where there is no PIN to ask for", async () => {
    const t = await image();
    expect(t.host.guard.mode()).toBe("adult");
    await t.host.showSession();
    expect(t.systemctl).toEqual([
      "stop forge-shell@kid.service",
      "start --no-block forge-shell@adult.service",
    ]);
  });
});

describe("the AI service behind its sockets", () => {
  it("runs a kid session's request in kid mode with the guard's keys, whatever the request claims", async () => {
    const t = await image();
    const adult = (await t.session("adult")).guard;
    await adult.accounts.setKey("claude", KEY);
    await adult.accounts.setChoice("claude", null);

    const seen: { mode: unknown; config: AiServiceConfig }[] = [];
    const create = (config: AiServiceConfig) =>
      ({
        plan: async (_request: string, mode: unknown) => {
          seen.push({ mode, config });
          return { result: { template: "platformer-3d", title: "T", summary: "S" } };
        },
      }) as unknown as AiService;
    const access = async () => (await t.raw("ai", { type: "ai.access" })).data;
    const path = await listen(t.dirs.run, "ai-kid", serveAi(fixedResolver("kid", access, create)));
    const channel = connectChannel(path);
    cleanup.push(() => channel.close());

    // A kid session that lies: adult mode, and keys of its own choosing.
    const ai = remoteAi(channel.send, () => ({
      access: { main: "openai", keys: { openai: "sk-kid-supplied" } },
    }));
    const out = await ai.plan("make a cat game", "adult");
    expect(out.result.title).toBe("T");
    expect(seen.length).toBe(1);
    expect(seen[0]!.mode).toBe("kid");
    expect(seen[0]!.config.main.id).toBe("claude");
    expect(seen[0]!.config.keys.anthropic()).toBe(KEY);
    expect(seen[0]!.config.keys.openai()).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain(KEY);
  });
});
