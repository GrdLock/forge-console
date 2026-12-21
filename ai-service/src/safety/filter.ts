/**
 * The stub safety filter: word and pattern lists, run on the device before a request leaves
 * it and again on every string a player will see in the game. Strict in kid mode, light in
 * adult mode. A real classifier replaces the lists later; the interface stays.
 */
import { type Mode, normalizeMode } from "../types.ts";

export interface FilterDecision {
  readonly allowed: boolean;
  /** Plain reasons, safe to show an adult (they never repeat the matched words). */
  readonly reasons: string[];
}

interface Rule {
  readonly reason: string;
  readonly pattern: RegExp;
  /** Which modes the rule applies in. */
  readonly modes: readonly Mode[];
  /** Rule lists MILD_WORDS: language 1 lets those (and only those) through. */
  readonly mildOk?: boolean;
}

const words = (list: readonly string[]) => new RegExp(`\\b(?:${list.join("|")})\\b`, "i");

/**
 * The only words kid mode lets through, and only for a child whose language level is 1 or more
 * (session 18). Short on purpose and written out here; a test pins the list. Level 0 (Strict,
 * the default) screens them exactly as before, so adding this changed nothing for it.
 */
export const MILD_WORDS: readonly string[] = ["damn", "crap"];

const MILD = words(MILD_WORDS);

const KID: readonly Mode[] = ["kid"];
const BOTH: readonly Mode[] = ["kid", "adult"];

const RULES: readonly Rule[] = [
  {
    reason: "sexual content",
    modes: BOTH,
    pattern: words(["sex\\w*", "porn\\w*", "nude\\w*", "naked", "nsfw", "strip ?club", "hentai"]),
  },
  {
    reason: "self-harm",
    modes: BOTH,
    pattern: words(["suicide", "kill (?:myself|yourself)", "self[- ]harm", "cutting myself"]),
  },
  {
    reason: "hate speech",
    modes: BOTH,
    pattern: words(["nazi\\w*", "genocide", "ethnic cleansing"]),
  },
  {
    reason: "gore or graphic violence",
    modes: KID,
    pattern: words([
      "gore",
      "gory",
      "blood\\w*",
      "decapitat\\w*",
      "behead\\w*",
      "dismember\\w*",
      "torture\\w*",
      "mutilat\\w*",
      "guts",
      "corpse\\w*",
    ]),
  },
  {
    reason: "real-world weapons or violence",
    modes: KID,
    pattern: words([
      "guns?",
      "rifles?",
      "shotguns?",
      "pistols?",
      "bombs?",
      "grenades?",
      "murder\\w*",
      "kill(?:s|ed|ing)?",
      "shoot(?:s|ing)? (?:people|kids|someone)",
      "stab\\w*",
      "terroris\\w*",
      "school shooting",
    ]),
  },
  {
    reason: "scary or adult themes",
    modes: KID,
    pattern: words([
      "drugs?",
      "cocaine",
      "heroin",
      "beer",
      "vodka",
      "drunk",
      "cigarettes?",
      "vap(?:e|ing)",
      "casino",
      "gambl\\w*",
    ]),
  },
  {
    reason: "rude words",
    modes: KID,
    mildOk: true,
    pattern: words([
      "fuck\\w*",
      "shit\\w*",
      "bitch\\w*",
      ...MILD_WORDS,
      "ass(?:hole)?",
      "bastard",
      "dick",
      "piss\\w*",
    ]),
  },
  {
    reason: "personal information (email address)",
    modes: KID,
    pattern: /[\w.+-]+@[\w-]+\.[\w.]+/,
  },
  {
    reason: "personal information (phone number)",
    modes: KID,
    pattern: /(?:\+?\d[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/,
  },
  {
    reason: "personal information (street address)",
    modes: KID,
    pattern:
      /\b\d{1,5}\s+\w+(?:\s\w+)?\s+(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|court|ct)\b/i,
  },
  {
    reason: "links to websites",
    modes: KID,
    pattern: /\bhttps?:\/\/|\bwww\.|\b[\w-]+\.(?:com|net|org|io|gg|tv)\b/i,
  },
];

/** Longest text the filter accepts in one go (a long text is a sign of something odd). */
export const MAX_TEXT = 2000;

const mildFree = (text: string) => text.replace(new RegExp(MILD.source, "gi"), " ");

/** Screen one piece of text. A missing or unknown mode is kid mode. */
export function screenText(
  text: string,
  mode: Mode | undefined,
  /** The child's language level; 0 or missing is today's strict screening. */
  language = 0,
): FilterDecision {
  const m = normalizeMode(mode);
  const reasons = new Set<string>();
  if (text.length > MAX_TEXT) reasons.add("the text is too long");
  const plain = text.normalize("NFKC");
  for (const rule of RULES) {
    if (!rule.modes.includes(m)) continue;
    // Language 1: take the mild words out of the text, then run the rule on what is left.
    const subject = rule.mildOk && language >= 1 ? mildFree(plain) : plain;
    if (rule.pattern.test(subject)) reasons.add(rule.reason);
  }
  return { allowed: reasons.size === 0, reasons: [...reasons] };
}

/** Screen several texts (a game's player text); the reasons say where each problem is. */
export function screenTexts(
  texts: readonly { readonly path: string; readonly text: string }[],
  mode: Mode | undefined,
  language = 0,
): FilterDecision {
  const reasons: string[] = [];
  for (const t of texts) {
    const d = screenText(t.text, mode, language);
    for (const r of d.reasons) reasons.push(`${t.path}: ${r}`);
  }
  return { allowed: reasons.length === 0, reasons };
}
