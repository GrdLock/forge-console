/** The questions and design steps' tools (session 14): each records a checked, screened result. */
import { mendDesign } from "./mend-design.ts";
import type { Levels } from "@forge/game-lib/content";
import { z } from "zod";
import { screenText } from "../safety/filter.ts";
import type { Mode, ToolDef } from "../types.ts";
import { type Design, designProblems, designSchema, designText } from "./design.ts";
import { hasNulls, withoutNulls } from "./no-nulls.ts";

export interface Question {
  readonly question: string;
  readonly options: readonly string[];
}

export interface DesignState {
  questions?: Question[];
  design?: Design;
  blocked?: string[];
}

const questionSchema = z
  .object({
    question: z.string().trim().min(1).max(80),
    options: z.array(z.string().trim().min(1).max(30)).min(2).max(4),
  })
  .strict();

function screenAll(texts: readonly string[], mode: Mode): string[] {
  const reasons = new Set<string>();
  for (const t of texts) for (const r of screenText(t, mode).reasons) reasons.add(r);
  return [...reasons];
}

export function questionTools(state: DesignState, mode: Mode): ToolDef[] {
  return [
    {
      name: "ask_questions",
      description:
        "Ask the player up to three short questions with tappable options, or none (an empty list) if the request is clear. This finishes the step.",
      input: { questions: z.array(questionSchema).max(3) },
      run({ questions }) {
        const qs = questions as Question[];
        const reasons = screenAll(
          qs.flatMap((q) => [q.question, ...q.options]),
          mode,
        );
        if (reasons.length) {
          state.blocked = reasons;
          return {
            content: `Not allowed in ${mode} mode (${reasons.join(", ")}). Ask other questions.`,
            isError: true,
          };
        }
        state.questions = qs;
        return { content: 'Recorded. You are done; reply with "done".', done: true };
      },
    },
  ];
}

export interface DesignRules {
  readonly mode: Mode;
  /** Kid mode: the child's levels (Strict when left out). */
  readonly levels?: Levels;
  readonly families: readonly string[];
  readonly signatures: (family: string) => readonly string[];
  /** Facts the family's bot reports (besides `levels`); an empty list allows any. */
  readonly facts?: (family: string) => readonly string[];
  readonly levelRange: readonly [number, number];
  /** Games already made here, screened for this mode (session 16). */
  readonly madeBefore?: readonly import("./before.ts").MadeBefore[];
  /** A small local model writes it (session 19): its design's shape is mended when it fails. */
  readonly smallModel?: boolean;
}

export function designTools(state: DesignState, rules: DesignRules): ToolDef[] {
  return [
    {
      name: "propose_design",
      description:
        "Propose the whole game's design. It is checked (shape, the family's level ideas, the style, the mode's rules) and screened; fix what comes back and propose again. Accepted, it finishes the step.",
      input: { design: z.record(z.string(), z.unknown()).describe("The design object") },
      run({ design }) {
        const first = designSchema.safeParse(design);
        // a small model's slips of shape (keys at the wrong level, the other dimension's look)
        const mendedDesign =
          !first.success && rules.smallModel
            ? mendDesign(design as Record<string, unknown>).value
            : design;
        const second = mendedDesign === design ? first : designSchema.safeParse(mendedDesign);
        const parsed =
          !second.success && hasNulls(mendedDesign)
            ? ((m) => (m.success ? m : first))(designSchema.safeParse(withoutNulls(mendedDesign)))
            : second.success
              ? second
              : first;
        if (!parsed.success)
          return {
            content: `The design doesn't fit its shape:\n${parsed.error.issues
              .slice(0, 8)
              .map((i) => `- ${i.path.join(".") || "(design)"}: ${i.message}`)
              .join("\n")}`,
            isError: true,
          };
        const d = parsed.data;
        const facts = rules.facts?.(d.family) ?? [];
        const problems = [
          ...designProblems(d, {
            mode: rules.mode,
            ...(rules.levels ? { levels: rules.levels } : {}),
            families: rules.families,
            signatures: rules.signatures(d.family),
            levelRange: rules.levelRange,
            ...(rules.madeBefore ? { madeBefore: rules.madeBefore } : {}),
          }),
          ...d.expect
            .filter((e) => facts.length > 0 && e.fact !== "levels" && !facts.includes(e.fact))
            .map(
              (e) =>
                `expect: the bot reports no fact "${e.fact}" for ${d.family}; use levels, ${facts.join(", ")}, or leave it out`,
            ),
        ];
        if (problems.length)
          return {
            content: `Fix these and propose again:\n${problems.map((p) => `- ${p}`).join("\n")}`,
            isError: true,
          };
        const reasons = screenAll(designText(d), rules.mode);
        if (reasons.length) {
          state.blocked = reasons;
          return {
            content: `Some words are not allowed in ${rules.mode} mode (${reasons.join(", ")}). Rewrite them.`,
            isError: true,
          };
        }
        state.design = d;
        return { content: 'Design recorded. You are done; reply with "done".', done: true };
      },
    },
  ];
}
