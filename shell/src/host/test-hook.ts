import type { Mode } from "../protocol.ts";

/**
 * Whether a game window may get the test preload (the bot's interface in the page). Only an
 * unpackaged, non-release build in adult mode: a kid never gets it, and neither does a packaged
 * app or a release image. The mode is the shell's own state, never from a request or a URL.
 */
export function testHookAllowed(input: {
  readonly packaged: boolean;
  readonly release: boolean;
  readonly mode: Mode;
}): boolean {
  return input.packaged === false && input.release === false && input.mode === "adult";
}
