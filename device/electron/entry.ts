/**
 * main.mjs, the file Electron runs (session 22): the launcher, or the recovery screen when the
 * recovery unit starts Electron with `FORGE_RECOVERY_SOCKET`. Electron in the image runs only
 * resources/app, so the choice is made here, and each is its own file: nothing of the launcher
 * (the shell, the AI client, the games) is loaded in recovery.
 */
const which = process.env.FORGE_RECOVERY_SOCKET ? "./recovery-screen.mjs" : "./launcher-main.mjs";
await import(/* @vite-ignore */ new URL(which, import.meta.url).href);
