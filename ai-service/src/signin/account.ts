/**
 * The service's Claude sign-in: one sign-in under way at most, the stored one while runs use it,
 * and sign-out. Where the credential is kept is not this file's business: the caller gets it from
 * the guard (or shell main), and gets changes back through `changed`.
 */
import { credentialState } from "./credentials.ts";
import { type ClaudeLogin, type SignInChanged, createSignInHolder } from "./holder.ts";
import { type PendingSignIn, SignInError, signOut, startSignIn } from "./login.ts";
import { type ClaudeCommand, type Env, claudeProgram } from "./program.ts";

export interface ClaudeAccount {
  /**
   * The login runs use. Undefined: there is none of Forge's, so the PC's own Claude Code login
   * serves (dev hosts). Where a sign-in is required (the device), there always is one, and it
   * opens to nothing when nobody signed in.
   */
  login(credentials: string | undefined): ClaudeLogin | undefined;
  /** Starts signing in and gives the address to open. Ends any sign-in already under way. */
  start(): Promise<{ readonly url: string }>;
  /** The code from Anthropic's page. Resolves with the new credential. */
  code(code: string): Promise<string>;
  cancel(): Promise<void>;
  signOut(credentials: string): Promise<void>;
}

export interface ClaudeAccountOptions {
  readonly baseDir: string;
  readonly changed: SignInChanged;
  /** The device: only Forge's own sign-in, never one the machine happens to have. */
  readonly required: boolean;
  readonly env?: Env;
  /** For tests: a stand-in for Claude Code's program. */
  readonly command?: ClaudeCommand;
  readonly everyMs?: number;
}

export function createClaudeAccount(options: ClaudeAccountOptions): ClaudeAccount {
  const holder = createSignInHolder({
    baseDir: options.baseDir,
    ...(options.everyMs ? { everyMs: options.everyMs } : {}),
  });
  let pending: PendingSignIn | undefined;
  let starting: Promise<unknown> = Promise.resolve();

  const command = (): ClaudeCommand => {
    if (options.command) return options.command;
    const program = claudeProgram(options.env ?? process.env);
    if (!program) throw new SignInError("Claude sign-in isn't available on this build.");
    return [program];
  };
  const signInOptions = () => ({
    command: command(),
    baseDir: options.baseDir,
    ...(options.env ? { env: options.env } : {}),
  });

  return {
    login(credentials) {
      const usable = credentialState(credentials) === "ok" ? credentials : undefined;
      if (!usable && !options.required) return undefined;
      return holder.login(usable, options.changed);
    },
    start() {
      // one at a time, so two presses can't leave a program running
      const next = starting.then(async () => {
        await pending?.cancel();
        pending = undefined;
        pending = await startSignIn(signInOptions());
        return { url: pending.url };
      });
      starting = next.catch(() => undefined);
      return next;
    },
    async code(code) {
      const current = pending;
      if (!current) throw new SignInError("Start the sign-in again.");
      const credentials = await current.code(code);
      if (pending === current) pending = undefined;
      return credentials;
    },
    async cancel() {
      await starting;
      await pending?.cancel();
      pending = undefined;
    },
    signOut: (credentials) => signOut(signInOptions(), credentials),
  };
}
