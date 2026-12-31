/**
 * Signing in and out with Claude Code's own commands (`claude auth login` and `logout`),
 * unmodified. The program prints an address; the owner signs in on their phone, at Anthropic's
 * page, and types the code it shows. Forge never sees a password, and nothing the program
 * prints but that address is ever passed on.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CREDENTIALS_FILE, credentialState } from "./credentials.ts";
import { type ClaudeCommand, type Env, subscriptionEnv } from "./program.ts";

export class SignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignInError";
  }
}

export interface SignInOptions {
  readonly command: ClaudeCommand;
  readonly baseDir: string;
  readonly env?: Env;
  /** How long to wait for the address, for the code to be taken, and in all. */
  readonly urlMs?: number;
  readonly codeMs?: number;
  readonly totalMs?: number;
}

export interface PendingSignIn {
  readonly url: string;
  /** Give the program the code. Resolves with the credential file. One try. */
  code(code: string): Promise<string>;
  cancel(): Promise<void>;
}

const HOSTS = new Set(["claude.ai", "claude.com", "platform.claude.com", "console.anthropic.com"]);
const CODE = /^[A-Za-z0-9._~+/=%#-]{6,600}$/;
const MAX_OUTPUT = 20_000;

/** The sign-in address in the program's output: https, on Anthropic's own hosts, or nothing. */
export function signInUrl(output: string): string | undefined {
  // only a finished line, so a half-printed address is never shown
  for (const match of output.matchAll(/(https:\/\/[^\s"'<>\p{Cc}]+)(?=[\s\p{Cc}])/gu)) {
    try {
      const url = new URL(match[1]!);
      if (HOSTS.has(url.hostname) && !url.username && !url.port && url.href.length <= 1200)
        return url.href;
    } catch {
      /* not an address */
    }
  }
  return undefined;
}

export async function startSignIn(options: SignInOptions): Promise<PendingSignIn> {
  await mkdir(options.baseDir, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(options.baseDir, "login-"));
  const [command, ...lead] = options.command;
  const child = spawn(command, [...lead, "auth", "login", "--claudeai"], {
    // nothing opens a browser: the address goes on the screen
    env: { ...subscriptionEnv(dir, options.env), BROWSER: "forge-no-browser" },
    cwd: dir,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  let found: ((url: string) => void) | undefined;
  const read = (chunk: Buffer) => {
    if (output.length < MAX_OUTPUT) output += chunk.toString("utf8");
    const url = signInUrl(output);
    if (url) found?.(url);
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  child.stdin.on("error", () => undefined);
  const exited = new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("close", (code) => resolve(code));
  });

  const clean = async () => {
    clearTimeout(total);
    child.kill();
    await exited;
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  };
  const total = setTimeout(() => void clean(), options.totalMs ?? 10 * 60_000);
  total.unref?.();

  const within = async <T>(work: Promise<T>, ms: number): Promise<T | "late"> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), ms);
    });
    try {
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  };

  const address = new Promise<string>((resolve) => (found = resolve));
  const url = await within(
    Promise.race([address, exited.then(() => undefined)]),
    options.urlMs ?? 40_000,
  );
  if (typeof url !== "string" || url === "late") {
    await clean();
    throw new SignInError("Claude's sign-in didn't start. Check the Wi-Fi and try again.");
  }

  let used = false;
  return {
    url,
    async code(code) {
      const given = code.trim();
      if (!CODE.test(given))
        throw new SignInError("That doesn't look like the code. Copy all of it.");
      if (used) throw new SignInError("Start the sign-in again.");
      used = true;
      try {
        child.stdin.write(`${given}\n`);
        const exit = await within(exited, options.codeMs ?? 60_000);
        if (exit === 0) {
          const text = await readFile(join(dir, CREDENTIALS_FILE), "utf8").catch(() => "");
          if (credentialState(text) === "ok") return text;
        }
        throw new SignInError("That code didn't work. Start the sign-in again.");
      } finally {
        await clean();
      }
    },
    cancel: clean,
  };
}

/** Claude Code's own sign-out, so Anthropic ends the sign-in too. Best effort. */
export async function signOut(options: SignInOptions, credentials: string): Promise<void> {
  if (credentialState(credentials) !== "ok") return;
  await mkdir(options.baseDir, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(options.baseDir, "logout-"));
  try {
    await writeFile(join(dir, CREDENTIALS_FILE), credentials, { mode: 0o600 });
    const [command, ...lead] = options.command;
    await new Promise<void>((resolve) => {
      const child = spawn(command, [...lead, "auth", "logout"], {
        env: subscriptionEnv(dir, options.env),
        cwd: dir,
        stdio: "ignore",
        windowsHide: true,
        timeout: options.codeMs ?? 20_000,
      });
      child.on("error", () => resolve());
      child.on("close", () => resolve());
    });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
