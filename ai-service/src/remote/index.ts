/**
 * What a host needs to use the AI service in another process. Nothing here pulls in a provider
 * or a key store, so the app's main process can import it and stay free of both.
 */
export * from "./client.ts";
export * from "./host.ts";
export * from "./protocol.ts";
