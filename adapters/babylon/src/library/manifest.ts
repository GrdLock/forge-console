/**
 * The built-in asset library's file list (assets/library/manifest.json): which file holds
 * each `lib:` model, sound and music loop, and how to use it. The names match game-kit's
 * ASSET_CATALOG; a repo test keeps the two in step. The shell serves the files as approved
 * game assets; the adapter only needs their base URL.
 */
export interface ModelEntry {
  /** Path under the library's base URL, e.g. models/cat.glb. */
  readonly file: string;
  /** Extra turn in degrees so the model faces +Z (the kit's forward) at yaw 0. */
  readonly yaw?: number;
  /** Kit animation name (idle, move, jump, fall, attack, hurt) → the clip's name in the file. */
  readonly animations?: Readonly<Record<string, string>>;
  /** Key into LICENSES.md. */
  readonly source: string;
}

export interface SoundEntry {
  readonly file: string;
  /** 0 to 1, default 1. */
  readonly volume?: number;
  readonly source: string;
}

export interface LibraryManifest {
  readonly version: 1;
  readonly models: Readonly<Record<string, ModelEntry>>;
  readonly sounds: Readonly<Record<string, SoundEntry>>;
  readonly music: Readonly<Record<string, SoundEntry>>;
}

export const EMPTY_MANIFEST: LibraryManifest = { version: 1, models: {}, sounds: {}, music: {} };

/** `lib:cat` → `cat`; anything else (a `gen:` asset) → undefined. */
export const libraryName = (asset: string): string | undefined =>
  asset.startsWith("lib:") ? asset.slice(4) : undefined;

/** Join a base URL and a file path with exactly one slash. */
export const fileUrl = (baseUrl: string, file: string): string =>
  `${baseUrl.replace(/\/+$/, "")}/${file.replace(/^\/+/, "")}`;
