/**
 * Builds assets/library from the downloaded CC0 packs (listed in assets/library/LICENSES.md).
 * Run by hand after downloading and unzipping the packs into one folder:
 *
 *   node scripts/import-assets.ts <packs folder>
 *
 * Each pack sits in its own sub-folder named after its zip (kenney_platformer-kit, ...). For
 * each model it keeps only the clips the kit uses (renamed to the kit's names), recolours
 * where asked, prunes, dedupes and quantizes, and writes one self-contained .glb. Sounds are
 * copied; music is re-encoded to a smaller ogg when ffmpeg is on the PATH. Then it writes
 * manifest.json. Re-running rebuilds the same library.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Document, type Node, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, prune, quantize, unpartition } from "@gltf-transform/functions";

type Rgb = readonly [number, number, number];

interface ModelSpec {
  /** Path inside the packs folder. */
  readonly src: string;
  /** Key into LICENSES.md. */
  readonly source: string;
  /** Kit animation name → clip name in the source (matched on the part after the last "|"). */
  readonly clips?: Readonly<Record<string, string>>;
  /** Files whose clips are merged in first (for characters whose clips ship separately). */
  readonly clipsFrom?: readonly string[];
  /** Replace every material with this plain colour. */
  readonly colour?: Rgb;
  /** Extra turn so the model faces +Z at yaw 0, in degrees. */
  readonly yaw?: number;
}

interface SoundSpec {
  readonly src: string;
  readonly source: string;
  readonly volume?: number;
}

const QP = "Ultimate_Platformer_Pack_by_Quaternius/Ultimate Platformer Pack - Dec 2021";
const KAY = "KayKit_Adventurers_2.0_FREE/KayKit_Adventurers_2.0_FREE";
const KP = "kenney_platformer-kit/Models/GLB format";
const KN = "kenney_nature-kit/Models/GLTF format";
const KC = "kenney_car-kit/Models/GLB format";
const KT = "kenney_toy-car-kit/Models/GLB format";
const KS = "kenney_survival-kit/Models/GLB format";

const CREATURE = { idle: "Idle", move: "Walk", attack: "Bite_Front", hurt: "HitRecieve" };

export const MODELS: Readonly<Record<string, ModelSpec>> = {
  hero: {
    src: `${QP}/Character/glTF/Character.gltf`,
    source: "quaternius-platformer",
    clips: { idle: "Idle", move: "Run", jump: "Jump", attack: "Punch", hurt: "HitReact" },
  },
  explorer: {
    src: `${KAY}/Characters/gltf/Ranger.glb`,
    source: "kaykit-adventurers",
    clipsFrom: [
      `${KAY}/Animations/gltf/Rig_Medium/Rig_Medium_General.glb`,
      `${KAY}/Animations/gltf/Rig_Medium/Rig_Medium_MovementBasic.glb`,
    ],
    clips: {
      idle: "Idle_A",
      move: "Running_A",
      jump: "Jump_Full_Short",
      attack: "Throw",
      hurt: "Hit_A",
    },
  },
  cat: {
    src: "cat.glb",
    source: "quaternius-cat",
    clips: { idle: "Idle", move: "Run", jump: "Jump_Start", attack: "Headbutt" },
  },
  kart: { src: `${KC}/kart-oobi.glb`, source: "kenney-car" },
  "kart-red": { src: `${KC}/kart-oodi.glb`, source: "kenney-car" },
  slime: { src: "slime.glb", source: "quaternius-slime", clips: CREATURE },
  crab: { src: `${QP}/Enemies/glTF/Crab.gltf`, source: "quaternius-platformer", clips: CREATURE },
  beetle: {
    src: `${QP}/Enemies/glTF/Bee.gltf`,
    source: "quaternius-platformer",
    clips: { idle: "Flying", move: "Flying", attack: "Bite_Front", hurt: "HitRecieve" },
  },
  star: { src: `${KP}/star.glb`, source: "kenney-platformer" },
  key: { src: `${KP}/key.glb`, source: "kenney-platformer" },
  fish: { src: `${KS}/fish.glb`, source: "kenney-survival" },
  "golden-fish": {
    src: `${KS}/fish.glb`,
    source: "kenney-survival",
    colour: [1, 0.78, 0.2],
  },
  "gem-blue": { src: `${KP}/jewel.glb`, source: "kenney-platformer" },
  "gem-green": { src: `${KP}/jewel.glb`, source: "kenney-platformer", colour: [0.2, 0.8, 0.3] },
  "gem-red": { src: `${KP}/jewel.glb`, source: "kenney-platformer", colour: [0.9, 0.15, 0.2] },
  heart: { src: `${KP}/heart.glb`, source: "kenney-platformer" },
  seashell: { src: `${KP}/jewel.glb`, source: "kenney-platformer", colour: [1, 0.6, 0.75] },
  "boost-pad": {
    src: `${QP}/Level and Mechanics/glTF/Arrow.gltf`,
    source: "quaternius-platformer",
    colour: [1, 0.55, 0.1],
  },
  flag: { src: `${QP}/Level and Mechanics/glTF/Goal_Flag.gltf`, source: "quaternius-platformer" },
  "start-arch": { src: `${KT}/gate-finish.glb`, source: "kenney-toy-car" },
  "palm-tree": { src: `${KN}/tree_palmTall.glb`, source: "kenney-nature" },
  "pine-tree": { src: `${KP}/tree-pine.glb`, source: "kenney-platformer" },
  "wooden-gate": { src: `${KP}/door-rotate.glb`, source: "kenney-platformer" },
  "thorn-bush": {
    src: `${KN}/plant_bushTriangle.glb`,
    source: "kenney-nature",
    colour: [0.25, 0.4, 0.15],
  },
};

const DA = "kenney_digital-audio/Audio";
const IS = "kenney_interface-sounds/Audio";
const IM = "kenney_impact-sounds/Audio";
const RPG = "kenney_rpg-audio/Audio";
const JG = "kenney_music-jingles/Audio/8-Bit jingles";

export const SOUNDS: Readonly<Record<string, SoundSpec>> = {
  ding: { src: `${IS}/confirmation_001.ogg`, source: "kenney-interface-sounds" },
  go: { src: `${DA}/threeTone1.ogg`, source: "kenney-digital-audio", volume: 0.7 },
  sparkle: { src: `${DA}/highUp.ogg`, source: "kenney-digital-audio", volume: 0.6 },
  boing: { src: `${DA}/phaseJump1.ogg`, source: "kenney-digital-audio", volume: 0.6 },
  "gate-open": { src: `${RPG}/doorOpen_1.ogg`, source: "kenney-rpg-audio" },
  "lap-bell": { src: `${IM}/impactBell_heavy_000.ogg`, source: "kenney-impact-sounds" },
  pickup: { src: `${DA}/pepSound1.ogg`, source: "kenney-digital-audio", volume: 0.6 },
  pop: { src: `${IS}/drop_002.ogg`, source: "kenney-interface-sounds" },
  hurt: { src: `${IM}/impactPunch_medium_000.ogg`, source: "kenney-impact-sounds" },
  fall: { src: `${DA}/phaserDown2.ogg`, source: "kenney-digital-audio", volume: 0.6 },
  jump: { src: `${DA}/phaserUp1.ogg`, source: "kenney-digital-audio", volume: 0.4 },
  swoosh: { src: `${RPG}/cloth1.ogg`, source: "kenney-rpg-audio" },
  win: { src: `${JG}/jingles_NES00.ogg`, source: "kenney-music-jingles", volume: 0.7 },
  lose: { src: `${DA}/lowThreeTone.ogg`, source: "kenney-digital-audio", volume: 0.7 },
};

export const MUSIC: Readonly<Record<string, SoundSpec>> = {
  "happy-tune": { src: "music/flowerbed_fields.ogg", source: "oga-flowerbed-fields" },
  "surf-rock": { src: "music/pure_raceway_bpm160_0.ogg", source: "oga-pure-raceway" },
  "forest-walk": { src: "music/calm_track-loop.ogg", source: "oga-calm-track" },
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const clipName = (name: string): string => name.split("|").pop() ?? name;

async function buildModel(packs: string, spec: ModelSpec): Promise<Document> {
  const doc = await io.read(join(packs, spec.src));
  const root = doc.getRoot();

  // Clips that ship in separate rig files: merge, point each channel at the model's bone of
  // the same name, then drop the rig's own scene.
  for (const file of spec.clipsFrom ?? []) {
    const before = new Set(root.listScenes());
    mergeDocuments(doc, await io.read(join(packs, file)));
    const bones = new Map<string, Node>();
    for (const scene of before) {
      scene.traverse((n) => {
        if (!bones.has(n.getName())) bones.set(n.getName(), n);
      });
    }
    for (const scene of root.listScenes()) {
      if (before.has(scene)) continue;
      for (const anim of root.listAnimations()) {
        for (const ch of anim.listChannels()) {
          const target = ch.getTargetNode();
          if (!target || bones.get(target.getName()) === target) continue;
          const bone = bones.get(target.getName());
          if (bone) ch.setTargetNode(bone);
          else ch.dispose();
        }
      }
      scene.traverse((n) => n.dispose());
      scene.dispose();
    }
  }

  // Keep only the clips the kit uses, renamed to the kit's names. A clip used for two kit
  // names (the bee flies for idle and move) is kept once, under the first; see clipMap.
  const wanted = firstKitNames(spec);
  const kept = new Set<string>();
  for (const anim of root.listAnimations()) {
    const kit = wanted.get(clipName(anim.getName()));
    if (kit && !kept.has(kit)) {
      anim.setName(kit);
      kept.add(kit);
    } else anim.dispose();
  }
  for (const kit of new Set(wanted.values())) {
    if (!kept.has(kit)) throw new Error(`${spec.src}: no clip for ${kit}`);
  }

  // Games have no reflection map, so metal shows up nearly black: make everything matte.
  for (const m of root.listMaterials()) {
    m.setMetallicFactor(0).setMetallicRoughnessTexture(null).setRoughnessFactor(0.8);
    if (spec.colour) m.setBaseColorTexture(null).setBaseColorFactor([...spec.colour, 1]);
  }
  // One buffer, no unused data, shared accessors, smaller vertex data.
  await doc.transform(unpartition(), prune(), dedup(), quantize());
  return doc;
}

/** Source clip name → the first kit name that uses it (the name it gets in the file). */
function firstKitNames(spec: ModelSpec): Map<string, string> {
  const first = new Map<string, string>();
  for (const [kit, clip] of Object.entries(spec.clips ?? {})) {
    if (!first.has(clip)) first.set(clip, kit);
  }
  return first;
}

/** The manifest's clip map: kit name → clip name in the written file. */
function clipMap(spec: ModelSpec): Record<string, string> | undefined {
  if (!spec.clips) return undefined;
  const first = firstKitNames(spec);
  return Object.fromEntries(
    Object.entries(spec.clips).map(([kit, clip]) => [kit, first.get(clip)!]),
  );
}

async function main(): Promise<void> {
  const packs = process.argv[2];
  if (!packs) throw new Error("usage: node scripts/import-assets.ts <packs folder>");
  const out = resolve(import.meta.dirname, "../assets/library");
  // entries made for Forge (scripts/make-sounds.ts) are not in the packs: keep them, and write
  // their files again below
  const kept: Record<"models" | "sounds" | "music", Record<string, { source?: string }>> = {
    models: {},
    sounds: {},
    music: {},
  };
  try {
    const old = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as typeof kept;
    for (const kind of Object.keys(kept) as (keyof typeof kept)[])
      for (const [name, entry] of Object.entries(old[kind] ?? {}))
        if (entry.source === "forge-made") kept[kind][name] = entry;
  } catch {
    // no manifest yet
  }
  for (const dir of ["models", "sounds", "music"]) {
    rmSync(join(out, dir), { recursive: true, force: true });
    mkdirSync(join(out, dir), { recursive: true });
  }

  const manifest = {
    version: 1,
    models: {} as Record<string, object>,
    sounds: {} as Record<string, object>,
    music: {} as Record<string, object>,
  };
  for (const [name, spec] of Object.entries(MODELS)) {
    const file = `models/${name}.glb`;
    await io.write(join(out, file), await buildModel(packs, spec));
    const animations = clipMap(spec);
    manifest.models[name] = {
      file,
      ...(spec.yaw ? { yaw: spec.yaw } : {}),
      ...(animations ? { animations } : {}),
      source: spec.source,
    };
    console.log(`${file} ${(statSync(join(out, file)).size / 1024).toFixed(0)} KB`);
  }
  for (const [name, spec] of Object.entries(SOUNDS)) {
    const file = `sounds/${name}.ogg`;
    copyFileSync(join(packs, spec.src), join(out, file));
    manifest.sounds[name] = {
      file,
      ...(spec.volume ? { volume: spec.volume } : {}),
      source: spec.source,
    };
  }
  for (const [name, spec] of Object.entries(MUSIC)) {
    const file = `music/${name}.ogg`;
    try {
      // 96 kbit/s is plenty for a background loop on a handheld speaker.
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-i",
        join(packs, spec.src),
        "-c:a",
        "libvorbis",
        "-b:a",
        "96k",
        join(out, file),
      ]);
    } catch {
      copyFileSync(join(packs, spec.src), join(out, file));
    }
    manifest.music[name] = {
      file,
      ...(spec.volume ? { volume: spec.volume } : {}),
      source: spec.source,
    };
    console.log(`${file} ${(statSync(join(out, file)).size / 1024).toFixed(0)} KB`);
  }
  execFileSync("node", [join(import.meta.dirname, "make-sounds.ts")], { stdio: "inherit" });
  Object.assign(manifest.models, kept.models);
  Object.assign(manifest.sounds, kept.sounds);
  Object.assign(manifest.music, kept.music);
  writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

await main();
