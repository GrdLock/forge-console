/**
 * How the game renderer is locked down (docs/architecture.md). Kept as plain data so a test can
 * check it without starting Electron.
 */
export const GAME_WEB_PREFERENCES = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  spellcheck: false,
} as const;

/** Permissions a game may have: only the gamepad. */
export const GAME_PERMISSIONS: readonly string[] = ["gamepad"];

export function gamePermissionAllowed(permission: string): boolean {
  return GAME_PERMISSIONS.includes(permission);
}

/** Network schemes a game must never reach. */
export const GAME_BLOCKED_URLS = [
  "http://*/*",
  "https://*/*",
  "ws://*/*",
  "wss://*/*",
  "ftp://*/*",
];

export const LAUNCHER_WEB_PREFERENCES = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webviewTag: false,
} as const;
