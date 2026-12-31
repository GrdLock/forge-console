/**
 * forge-ai: the AI service as its own process.
 *
 * In the OS image it is its own Linux user and the only Forge program with a network. It answers
 * on two sockets that systemd made, one for each mode's session; the socket a request came in on
 * is the mode it runs in, so a kid session gets the kid filters whatever it sends. Provider keys
 * are fetched from the guard for each request, on a socket only this user can open, and never
 * leave this process again. So is the Claude sign-in (session 23): Claude Code's own program
 * reads it from a folder in memory while it runs, and what it refreshes goes back to the guard.
 *
 * On a PC (`pnpm device`) the same file is started by the app as a utility process, and the app,
 * which holds the keys there, passes them with each call.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixedResolver, serveAi, serveParent } from "@forge/ai-service/remote/server";
import { createClaudeAccount } from "@forge/ai-service/signin";
import { readNetwork } from "../src/linux-platform.ts";
import { listenFds, requireFds, serverOnFd } from "../src/listen-fds.ts";
import { connectChannel, serveChannel } from "../src/socket-channel.ts";

const MODES = ["adult", "kid"] as const;
const log = (line: string) => console.error(`forge-ai: ${line}`);

function serveSockets(): void {
  const fds = requireFds(listenFds(process.env), MODES);
  const guard = connectChannel(process.env.FORGE_GUARD_SOCKET ?? "/run/forge-guard/ai.sock");
  const access = async (): Promise<unknown> => {
    const answer = (await guard.send({ type: "ai.access" })) as { ok?: unknown; data?: unknown };
    if (answer?.ok !== true) throw new Error("the guard refused");
    return answer.data;
  };
  const status = () => ({ online: readNetwork("/sys").connected });
  // what the art check passed goes straight to the guard, never by way of a session
  const stampArt = async (stamp: unknown): Promise<void> => {
    const answer = (await guard.send({ type: "art.stamp", stamp })) as { ok?: unknown };
    if (answer?.ok !== true) throw new Error("the guard refused");
  };
  // a new or moved home PC pairing, likewise: its token never passes through a session
  const saveHome = async (pairing: unknown): Promise<void> => {
    const answer = (await guard.send({ type: "home.save", pairing })) as { ok?: unknown };
    if (answer?.ok !== true) throw new Error("the guard refused");
  };
  // one account for both sockets: one sign-in under way, one copy of the credential in use
  const tell = async (request: Record<string, unknown> & { type: string }): Promise<void> => {
    const answer = (await guard.send(request)) as { ok?: unknown };
    if (answer?.ok !== true) throw new Error("the guard refused");
  };
  const claude = createClaudeAccount({
    baseDir: process.env.FORGE_SIGNIN_DIR ?? join(tmpdir(), "forge-signin"),
    required: true,
    changed: (was, next) => tell({ type: "signin.update", was, next }),
  });
  const saveSignIn = (credentials: string) => tell({ type: "signin.save", credentials });
  for (const mode of MODES)
    serveChannel(
      serverOnFd(fds[mode]),
      serveAi(fixedResolver(mode, access, undefined, undefined, claude), {
        status,
        stampArt,
        saveHome,
        claude,
        saveSignIn,
      }),
    );
  log("ready");
}

process.on("uncaughtException", () => {
  log("stopped on an unexpected error");
  process.exit(1);
});
try {
  if (!serveParent()) serveSockets();
} catch (e) {
  log(`could not start: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
}
