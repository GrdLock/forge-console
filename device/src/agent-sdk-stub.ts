/**
 * Stands in for the Claude Agent SDK in the packaged device app. The SDK starts Claude Code's own
 * program, which isn't part of the OS image yet (Phase 1), so the Claude sign-in provider says so
 * instead of failing in a confusing way. API-key providers and Ollama are not affected.
 */
const unavailable = (): never => {
  throw new Error("Claude sign-in isn't available on this build yet. Use an API key instead.");
};

export const query = unavailable;
export const tool = unavailable;
export const createSdkMcpServer = unavailable;
