/**
 * The reference games as "never copy" entries for the design step (session 16). The variety check
 * refuses a game that repeats a reference's ideas in the same order, but only after the fix rounds
 * are paid for; telling the design step up front saves that. Signature orders come from the
 * reference fingerprints (`examples/fingerprints.json`, written from the games); the rest is the
 * plain description of each game.
 */
import FINGERPRINTS from "../examples/fingerprints.json" with { type: "json" };
import type { MadeBefore } from "./before.ts";

interface Described {
  id: string;
  title: string;
  family: string;
  hero: string;
  setting: string;
  style: string;
}

const DESCRIBED: readonly Described[] = [
  {
    id: "lumi",
    title: "Lumi and the Lost Lanterns",
    family: "platformer",
    hero: "Lumi",
    setting: "a night valley where the village lanterns were lost",
    style: "cartoon",
  },
  {
    id: "whizzwood",
    title: "Whizzwood Rally",
    family: "racing",
    hero: "none",
    setting: "forest and meadow rally tracks in three cups",
    style: "lowpoly",
  },
  {
    id: "tansy",
    title: "Tansy and the Windborne Map",
    family: "adventure",
    hero: "Tansy",
    setting: "a windy map of five regions with three dungeons",
    style: "painterly",
  },
  {
    id: "sparkwing",
    title: "Sparkwing Squadron",
    family: "shooter",
    hero: "none",
    setting: "a wartime air campaign over an invented coast",
    style: "painterly",
  },
  {
    id: "wexley",
    title: "The Keeper of Wexley Hall",
    family: "horror",
    hero: "the keeper",
    setting: "a three-floor museum hall guarded by night, with exhibits that walk",
    style: "gritty",
  },
  {
    id: "ember-ring",
    title: "Ember Ring",
    family: "custom",
    hero: "none",
    setting: "a ring of stone with falling embers and glow-seeds until dawn",
    style: "cartoon",
  },
  {
    id: "frost-slide",
    title: "Frost Slide",
    family: "custom",
    hero: "a hungry penguin",
    setting: "ice with fish and a fishing hole",
    style: "cartoon",
  },
  {
    id: "glass-run",
    title: "Glass Run",
    family: "custom",
    hero: "a glass marble",
    setting: "courses hung in the sky with a bell at the end",
    style: "lowpoly",
  },
  {
    id: "moss-and-stone",
    title: "Moss and Stone",
    family: "custom",
    hero: "a growing moss",
    setting: "a garden won from a stony rival",
    style: "cartoon",
  },
];

/** Every reference game as an entry; its signature order is the one the variety check holds. */
export function referenceEntries(): MadeBefore[] {
  const prints = FINGERPRINTS as unknown as { id: string; signatures?: string[] }[];
  return DESCRIBED.map((d) => ({
    title: d.title,
    family: d.family,
    hero: d.hero,
    setting: d.setting,
    style: d.style,
    signatures: (prints.find((p) => p.id === d.id)?.signatures ?? []).slice(0, 10),
    reference: true,
  }));
}
