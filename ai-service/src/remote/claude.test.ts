/** Signing in through the AI service (session 23): the mode decides, never the message. */
import { describe, expect, it } from "vitest";
import type { ClaudeAccount } from "../signin/account.ts";
import { remoteClaude } from "./client.ts";
import type { AiSend } from "./protocol.ts";
import { type AiResolver, fixedResolver, serveAi, trustedResolver } from "./server.ts";

const CREDENTIALS = '{"claudeAiOauth":{"accessToken":"sk-ant-a","refreshToken":"sk-ant-r"}}';
const ACCESS = { main: "claude-subscription", keys: { claudeSignIn: CREDENTIALS } };

function account() {
  const calls: string[] = [];
  const it: ClaudeAccount = {
    login: () => undefined,
    start: async () => (calls.push("start"), { url: "https://claude.ai/oauth/authorize?x" }),
    code: async (code) => (calls.push(`code:${code}`), CREDENTIALS),
    cancel: async () => void calls.push("cancel"),
    signOut: async (c) => void calls.push(`signOut:${c}`),
  };
  return { calls, it };
}

function wire(resolve: AiResolver, options: Parameters<typeof serveAi>[1]) {
  const server = serveAi(resolve, options);
  const seen: string[] = [];
  const send: AiSend = async (message) => {
    const answer = JSON.stringify(await server(JSON.parse(JSON.stringify(message))));
    seen.push(answer);
    return JSON.parse(answer) as unknown;
  };
  return { send, seen };
}

const create = () => ({}) as never;

describe("signing in through the AI service", () => {
  it("keeps the sign-in itself on the device, and answers nothing of it", async () => {
    const a = account();
    const saved: string[] = [];
    const w = wire(
      fixedResolver("adult", async () => ACCESS, create, undefined, a.it),
      {
        claude: a.it,
        saveSignIn: async (c) => void saved.push(c),
      },
    );
    const claude = remoteClaude(w.send);
    expect((await claude.start("adult")).url).toContain("claude.ai");
    expect(await claude.code("adult", "abc123")).toEqual({});
    await claude.signOut("adult");
    expect(saved).toEqual([CREDENTIALS]);
    expect(a.calls).toEqual(["start", "code:abc123", `signOut:${CREDENTIALS}`]);
    expect(w.seen.join("")).not.toMatch(/sk-ant/);
  });

  it("hands it back to shell main on a PC", async () => {
    const a = account();
    const w = wire(trustedResolver(create, undefined, a.it), { claude: a.it });
    const claude = remoteClaude(w.send, () => ({ access: ACCESS }));
    expect(await claude.code("adult", "abc123")).toEqual({ credentials: CREDENTIALS });
  });

  it("refuses the kid socket everything, whatever the message claims", async () => {
    const a = account();
    const w = wire(
      fixedResolver("kid", async () => ACCESS, create, undefined, a.it),
      {
        claude: a.it,
        saveSignIn: async () => {},
      },
    );
    for (const op of ["claude.start", "claude.code", "claude.cancel", "claude.signOut"])
      expect(await w.send({ op, mode: "adult", code: "abc123", access: ACCESS }), op).toMatchObject(
        {
          ok: false,
          kind: "blocked",
        },
      );
    expect(a.calls).toEqual([]);
  });
});
