/**
 * The AI service's side of the Claude sign-in (session 23), with a stand-in for Claude Code's
 * program: nothing here touches an account or the network.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createClaudeAccount } from "./account.ts";
import { CREDENTIALS_FILE, credentialState } from "./credentials.ts";
import { createSignInHolder } from "./holder.ts";
import { signInUrl } from "./login.ts";
import { subscriptionEnv } from "./program.ts";

const cred = (n: string) =>
  JSON.stringify({ claudeAiOauth: { accessToken: `sk-a-${n}`, refreshToken: `sk-r-${n}` } });
const BLANK = JSON.stringify({ claudeAiOauth: { accessToken: "", refreshToken: "" } });
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

const folders: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "forge-signin-test-"));
  folders.push(dir);
  return dir;
};
afterEach(() => {
  for (const d of folders.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Behaves as `claude auth login` and `logout` were seen to (CLI 2.1.341). */
function fakeProgram(dir: string) {
  const path = join(dir, "claude.mjs");
  const log = join(dir, "log.txt");
  writeFileSync(
    path,
    `import { appendFileSync, writeFileSync, readFileSync } from "node:fs";
const [, , , command] = process.argv;
const file = process.env.CLAUDE_CONFIG_DIR + "/.credentials.json";
appendFileSync(${JSON.stringify(log)}, command + " " + process.env.BROWSER + " " + (process.env.ANTHROPIC_API_KEY ?? "no-key") + "\\n");
if (command === "logout") { appendFileSync(${JSON.stringify(log)}, "had " + readFileSync(file, "utf8") + "\\n"); process.exit(0); }
console.log("Opening browser to sign in…");
console.log("If the browser didn't open, visit:\\nhttps://claude.ai/oauth/authorize?z-abc123");
process.stdout.write("Paste code here if prompted > ");
process.stdin.once("data", (d) => {
  if (String(d).trim() !== "good-code#state") process.exit(1);
  writeFileSync(file, ${JSON.stringify(cred("new"))});
  process.exit(0);
});
`,
  );
  return { command: [process.execPath, path] as const, log: () => readFileSync(log, "utf8") };
}

describe("the credential file", () => {
  it("is a sign-in only with both tokens; blank tokens mean it ended", () => {
    expect(credentialState(cred("a"))).toBe("ok");
    expect(credentialState(BLANK)).toBe("ended");
    for (const bad of ["", "{}", "nonsense", null, 5, "x".repeat(20_000)])
      expect(credentialState(bad)).toBe("invalid");
  });

  it("never travels with an API key or another token in the environment", () => {
    const env = subscriptionEnv("/c", {
      ANTHROPIC_API_KEY: "k",
      ANTHROPIC_AUTH_TOKEN: "t",
      CLAUDE_CODE_OAUTH_TOKEN: "o",
      PATH: "p",
    });
    expect(env).toMatchObject({ PATH: "p", CLAUDE_CONFIG_DIR: "/c" });
    expect(Object.keys(env).filter((k) => /API_KEY|TOKEN/.test(k))).toEqual([]);
  });
});

describe("the sign-in while in use", () => {
  const setup = () => {
    const base = folder();
    const told: [string, string | null][] = [];
    const holder = createSignInHolder({ baseDir: base });
    const login = (c: string | undefined) =>
      holder.login(c, async (was, next) => void told.push([was, next]));
    return { base, told, login };
  };

  it("is a file only while a run needs it, shared by parallel runs", async () => {
    const h = setup();
    const a = (await h.login(cred("a")).open())!;
    const b = (await h.login(cred("a")).open())!;
    expect(b.configDir).toBe(a.configDir);
    expect(readFileSync(join(a.configDir, CREDENTIALS_FILE), "utf8")).toBe(cred("a"));
    await a.release();
    expect(readdirSync(h.base)).toHaveLength(1);
    await b.release();
    expect(readdirSync(h.base)).toEqual([]);
    expect(h.told).toEqual([]);
  });

  it("hands a refresh back once, and uses it in place of a stale copy", async () => {
    const h = setup();
    const a = (await h.login(cred("a")).open())!;
    writeFileSync(join(a.configDir, CREDENTIALS_FILE), cred("b"));
    await a.release();
    expect(h.told).toEqual([[hash(cred("a")), cred("b")]]);
    // a build that started before the refresh still holds the old one
    const again = (await h.login(cred("a")).open())!;
    expect(readFileSync(join(again.configDir, CREDENTIALS_FILE), "utf8")).toBe(cred("b"));
    await again.release();
  });

  it("reports blank tokens as ended and doesn't use that sign-in again", async () => {
    const h = setup();
    const a = (await h.login(cred("a")).open())!;
    writeFileSync(join(a.configDir, CREDENTIALS_FILE), BLANK);
    await a.release();
    expect(h.told).toEqual([[hash(cred("a")), null]]);
    expect(await h.login(cred("a")).open()).toBeNull();
    expect(await h.login(undefined).open()).toBeNull();
    expect((await h.login(cred("c")).open())!).toBeTruthy();
  });

  it("reports a refusal by Anthropic as ended", async () => {
    const h = setup();
    const a = (await h.login(cred("a")).open())!;
    await a.release(true);
    expect(h.told).toEqual([[hash(cred("a")), null]]);
  });
});

describe("signing in", () => {
  it("passes on only an https address on Anthropic's hosts", () => {
    expect(signInUrl("visit: https://claude.ai/oauth/authorize?z=1\n")).toBe(
      "https://claude.ai/oauth/authorize?z=1",
    );
    for (const bad of [
      "http://claude.ai/x\n",
      "https://claude.ai.evil.example/x\n",
      "https://evil.example/claude.ai\n",
      "https://user@claude.ai/x\n",
      "https://claude.ai:8443/x\n",
      "https://claude.ai/half-printed",
    ])
      expect(signInUrl(bad), bad).toBeUndefined();
  });

  const account = () => {
    const dir = folder();
    const program = fakeProgram(dir);
    const base = join(dir, "run");
    return {
      base,
      program,
      claude: createClaudeAccount({
        baseDir: base,
        command: program.command,
        required: true,
        changed: async () => {},
        env: { ...process.env, ANTHROPIC_API_KEY: "sk-must-not-pass" },
      }),
    };
  };

  it("gives the address, takes the code, returns the sign-in and leaves nothing", async () => {
    const h = account();
    expect(await h.claude.start()).toEqual({ url: "https://claude.ai/oauth/authorize?z-abc123" });
    expect(await h.claude.code(" good-code#state ")).toBe(cred("new"));
    expect(readdirSync(h.base)).toEqual([]);
    expect(h.program.log()).toContain("login forge-no-browser no-key");
  });

  it("refuses a wrong code, and a code with no sign-in under way", async () => {
    const h = account();
    await expect(h.claude.code("good-code#state")).rejects.toThrow("Start the sign-in again.");
    await h.claude.start();
    await expect(h.claude.code("bad code\nwith a second line")).rejects.toThrow("doesn't look");
    await expect(h.claude.code("wrong-code")).rejects.toThrow("didn't work");
    expect(readdirSync(h.base)).toEqual([]);
  });

  it("cancels, and a new start replaces the one under way", async () => {
    const h = account();
    await Promise.all([h.claude.start(), h.claude.start()]);
    expect(readdirSync(h.base)).toHaveLength(1);
    await h.claude.cancel();
    expect(readdirSync(h.base)).toEqual([]);
  });

  it("signs out with the program's own command", async () => {
    const h = account();
    await h.claude.signOut(cred("a"));
    expect(h.program.log()).toContain("had " + cred("a"));
    expect(readdirSync(h.base)).toEqual([]);
  });
});
