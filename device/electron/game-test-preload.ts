/**
 * Preload for a game renderer under test: tells the game page the bot's test interface may be
 * opened. Shell main picks this file only when `testHookAllowed` (adult mode, unpackaged,
 * non-release); a release build doesn't contain it at all.
 */
import { contextBridge } from "electron";

contextBridge.exposeInMainWorld("forgeGameTest", { enabled: true });
