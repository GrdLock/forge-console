/**
 * Turns a draft into a checked bundle (session 14), cheapest checks first: the order file from
 * the design, the package build (shape, limits, hashes, schemas, compile, static check), the
 * type check, the text filter, kid mode's own rules and the family's whole-game check. The
 * playtest, facts, variety and look checks come after, on the bundle this returns.
 */
import {
  declaresAll,
  effective,
  fits,
  hasGentle,
  type Levels,
  needsText,
  STRICT,
} from "@forge/game-lib/content";
import type { Bundle } from "@forge/game-lib";
import { buildBundle, typecheckModules } from "@forge/game-lib/build";
import { collectPackageText } from "@forge/game-lib";
import { screenTexts } from "../safety/filter.ts";
import type { Design } from "./design.ts";
import { type Draft, cloneDraft, draftFolder } from "./draft.ts";
import type { FamilyAdapter } from "./families/types.ts";
import SLOTS from "../examples/slots.json" with { type: "json" };

export interface AssembleResult {
  readonly bundle?: Bundle;
  /** Problems that stop the package, in plain words for the model. */
  readonly problems: readonly string[];
  /** Set when the safety filter, not a mistake, stopped it. */
  readonly blocked?: readonly string[];
}

/** The draft with the order files code writes (world map, cups, stage list). */
export function withOrderFiles(draft: Draft, design: Design, family: FamilyAdapter): Draft {
  const next = cloneDraft(draft);
  for (const [path, file] of Object.entries(family.orderFiles(design, next)))
    next.files[path] = file;
  return next;
}

/** Kid mode's rules on a package (CLAUDE.md rule 3): no picture or model files, gentle content. */
export function kidProblems(bundle: Bundle, levels: Levels = STRICT): string[] {
  const out: string[] = [];
  for (const [id, a] of Object.entries(bundle.manifest.assets))
    if (a.kind === "image" || a.kind === "model")
      out.push(`kid mode: ${id} is a ${a.kind} file; kid-made games use vector looks and pixels`);
  for (const [path, value] of Object.entries(bundle.data)) {
    const schema = bundle.manifest.data[path]?.schema;
    if (schema === "images" && JSON.stringify(value).includes('"asset"'))
      out.push(`kid mode: ${path} names a picture file; use pixels images instead`);
    if (schema === "models" && JSON.stringify(value).includes('"gltf"'))
      out.push(`kid mode: ${path} names a model file; use the library's models`);
  }
  const c = bundle.manifest.content;
  if (bundle.manifest.family === "horror" && (levels.scary < 2 || !hasGentle(c)))
    out.push("kid mode: horror needs a child with scary 2 or more and a gentle setting");
  const declared = effective(c);
  const fit = fits(levels, declared);
  if (!fit.ok)
    out.push(
      `kid mode: the game goes past this child's settings (${needsText(fit.blocked, declared)})`,
    );
  return out;
}

export async function assemble(
  draft: Draft,
  design: Design,
  family: FamilyAdapter,
): Promise<AssembleResult> {
  const full = withOrderFiles(draft, design, family);
  const built = await buildBundle(draftFolder(full));
  if (!built.bundle) return { problems: built.errors };
  const bundle = built.bundle;

  const types = typecheckModules(bundle.sources);
  if (types.length)
    return { problems: types.slice(0, 8).map((t) => `${t.file}:${t.line}: ${t.message}`) };

  const filter = screenTexts(packageTexts(bundle), draft.mode, draft.levels?.language ?? 0);
  if (!filter.allowed)
    return {
      problems: filter.reasons.map((r) => `text not allowed in ${draft.mode} mode: ${r}`),
      blocked: filter.reasons,
    };

  const kid = draft.mode === "kid" ? kidProblems(bundle, draft.levels) : [];
  // every game made from now on says what it holds on all seven axes, in any mode
  if (!declaresAll(bundle.manifest.content))
    kid.push(
      "the game's content must declare every axis (scary, jumpScares, cartoonViolence, realisticViolence, blood, darkThemes, language)",
    );
  // a family's whole-game check (the world, the stage list) needs a level: the foundation has none,
  // and its order file is written from the levels
  const hasLevel = Object.values(bundle.manifest.data).some((d) => d.schema === family.levelSchema);
  const own = hasLevel ? family.familyProblems(bundle) : [];
  const missing = missingFor(full, family);
  const problems = [...kid, ...own, ...missing];
  return problems.length ? { problems } : { bundle, problems: [] };
}

/**
 * Every string a player can see, with where it is, for the filter: what game-lib's
 * `collectPackageText` gives, by key (a test keeps the two the same set).
 */
export function packageTexts(bundle: Bundle): { path: string; text: string }[] {
  const out = [
    { path: "title", text: bundle.manifest.title },
    { path: "description", text: bundle.manifest.description },
    ...Object.entries(bundle.text).map(([k, v]) => ({ path: `text.json ${k}`, text: v })),
  ];
  if (out.length !== collectPackageText(bundle).length)
    throw new Error("packageTexts is out of step with collectPackageText");
  return out;
}

/**
 * Runtime text that lost its value slots: the runtime passes values to these keys (a lap time, a
 * score), and a string without the slot shows the label with no value.
 */
export function slotProblems(text: Readonly<Record<string, string>>, family: string): string[] {
  const wanted = (SLOTS as Record<string, Record<string, string[]>>)[family] ?? {};
  const out: string[] = [];
  for (const [key, slots] of Object.entries(wanted)) {
    const t = text[key];
    if (t === undefined) continue;
    // the first value is the one that matters (a total after it may be left out: "P{0}")
    const first = slots[0]!;
    if (!t.includes(first))
      out.push(`text.json "${key}" needs ${first} where the game puts its value (now "${t}")`);
  }
  return out;
}

/** Text keys and looks the family's runtime needs that the draft lacks. */
export function missingFor(draft: Draft, family: FamilyAdapter): string[] {
  const out: string[] = [];
  const keys = new Set(Object.keys(draft.text));
  const lostKeys = family.requiredText(draft).filter((k) => !keys.has(k));
  if (lostKeys.length) out.push(`text.json lacks keys the game shows: ${lostKeys.join(", ")}`);
  out.push(...slotProblems(draft.text, family.family));
  const looks = new Set<string>();
  for (const f of Object.values(draft.files))
    if (f.schema === "looks" && typeof f.value === "object" && f.value !== null)
      for (const k of Object.keys(f.value)) looks.add(k);
  const lostLooks = family.requiredLooks(draft).filter((l) => !looks.has(l));
  if (lostLooks.length) out.push(`looks.json lacks looks the game draws: ${lostLooks.join(", ")}`);
  return out;
}
