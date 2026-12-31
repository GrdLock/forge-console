/**
 * Claude Code's program, unmodified, and the environment it is run in. In the OS image it is the
 * file `FORGE_CLAUDE_CODE` names; on a PC it is the one that came with the Agent SDK.
 */
import { createRequire } from "node:module";

export type Env = Record<string, string | undefined>;

/** The command (and any leading arguments; tests run a stand-in with Node). */
export type ClaudeCommand = readonly [string, ...string[]];

export function claudeProgram(env: Env = process.env): string | undefined {
  if (env.FORGE_CLAUDE_CODE) return env.FORGE_CLAUDE_CODE;
  try {
    const sdk = createRequire(import.meta.url).resolve("@anthropic-ai/claude-agent-sdk");
    const exe = process.platform === "win32" ? "claude.exe" : "claude";
    return createRequire(sdk).resolve(
      `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/${exe}`,
    );
  } catch {
    return undefined;
  }
}

/** The parent's environment, minus API credentials, so only a subscription sign-in is used. */
export function subscriptionEnv(configDir?: string, parent: Env = process.env): Env {
  const env: Env = { ...parent };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.CLAUDECODE;
  if (configDir === undefined) return env;
  // Forge's own sign-in and no other: nothing in the parent may stand in for it.
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  delete env.CLAUDE_CODE_OAUTH_REFRESH_TOKEN;
  env.CLAUDE_CONFIG_DIR = configDir;
  env.DISABLE_AUTOUPDATER = "1";
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
  return env;
}
