/** Electron host and launcher: adult and kid modes, settings, AI accounts, game process manager. */
export const MODULE_NAME = "@forge/shell";

export * from "./protocol.ts";
export {
  ADULT_ONLY,
  KID_ALLOWED,
  type RetroLaunch,
  type Shell,
  type ShellOptions,
  createShell,
} from "./shell.ts";
export * from "./bridge.ts";
export * from "./guard/index.ts";
export { fakeAi, fakeClaude, fakeMaker } from "./testing.ts";
