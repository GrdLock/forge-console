/**
 * What a host app needs around the shell: the simulator on a PC and the device app on the
 * handheld both use these. Nothing here imports Electron, Node or an engine, so pages can use it too.
 */
export * from "./game-paths.ts";
export * from "./input-map.ts";
export * from "./ipc.ts";
export * from "./notices.ts";
export * from "./plays.ts";
export * from "./shots.ts";
export * from "./stt.ts";
export * from "./window-options.ts";
export * from "./test-hook.ts";
