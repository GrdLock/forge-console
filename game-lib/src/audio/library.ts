/** The built-in sounds and music (assets/library/): a game may name these without shipping any. */
export const BUILTIN_SOUNDS = [
  "boing",
  "ding",
  "fall",
  "gate-open",
  "go",
  "hurt",
  "jump",
  "lap-bell",
  "lose",
  "pickup",
  "pop",
  "sparkle",
  "swoosh",
  "win",
] as const;

export const BUILTIN_MUSIC = ["forest-walk", "happy-tune", "surf-rock"] as const;

/** The built-in glTF models (assets/library/models/), named `lib:<name>` in a 3D scene. */
export const BUILTIN_MODELS = [
  "beetle",
  "boost-pad",
  "cat",
  "crab",
  "explorer",
  "fish",
  "flag",
  "gem-blue",
  "gem-green",
  "gem-red",
  "golden-fish",
  "heart",
  "hero",
  "kart-red",
  "kart",
  "key",
  "palm-tree",
  "pine-tree",
  "seashell",
  "slime",
  "star",
  "start-arch",
  "thorn-bush",
  "wooden-gate",
].map((n) => `lib:${n}`);
