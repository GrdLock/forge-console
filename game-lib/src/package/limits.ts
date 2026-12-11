/** Hard limits on a game package. Over a limit is rejected, not clamped. */
export const PACKAGE_LIMITS = {
  /** All code modules together, and `game.js`. */
  codeBytes: 200 * 1024,
  dataFileBytes: 256 * 1024,
  textBytes: 64 * 1024,
  textKeys: 2000,
  assetBytes: 20 * 1024 * 1024,
  bundleBytes: 32 * 1024 * 1024,
  saveBytes: 4 * 1024,
  title: 40,
  description: 200,
} as const;

/** The library version a package may be written for: the major must not be newer than ours. */
export const LIBRARY_VERSION = { major: 1, minor: 0 } as const;

export const BUNDLE_FORMAT = "forge-bundle/1";
export const MANIFEST_FORMAT = "game/1";
