/**
 * The rules engine: "when X happens, do Y". Matching only; the game session carries out
 * the actions. Events caused by actions are not fed back into the rules, so rules can't
 * loop forever.
 */
import type { Rule, RuleAction } from "../recipe/schema.ts";
import type { GameEvent } from "./commands.ts";

export interface RuleState {
  /** Matching events seen so far, per rule. */
  readonly counts: readonly number[];
  /** Rules that have fired for the last time. */
  readonly done: readonly boolean[];
  /** Condition rules whose `if` held last frame. */
  readonly holding: readonly boolean[];
}

export const initialRuleState = (rules: readonly Rule[]): RuleState => ({
  counts: rules.map(() => 0),
  done: rules.map(() => false),
  holding: rules.map(() => false),
});

export interface RuleMatch {
  readonly state: RuleState;
  readonly actions: RuleAction[];
}

/**
 * Whether a rule may fire now: its `when.level` and `when.if` (format 2). Format 1 rules
 * have neither, so they always may.
 */
export type RuleGate = (rule: Rule) => boolean;
const always: RuleGate = () => true;

/** Count a match and say whether the rule fires (count and once). */
function fire(rule: Rule, i: number, counts: number[], done: boolean[]): boolean {
  counts[i] = counts[i]! + 1;
  if (done[i]) return false;
  if (rule.when.count !== undefined) {
    if (counts[i] !== rule.when.count) return false;
    done[i] = true;
  } else if (rule.when.once) {
    done[i] = true;
  }
  return true;
}

/** Feed one event to the rules; returns the actions to carry out, in rule order. */
export function matchEvent(
  rules: readonly Rule[],
  state: RuleState,
  event: GameEvent,
  gate: RuleGate = always,
): RuleMatch {
  const counts = [...state.counts];
  const done = [...state.done];
  const actions: RuleAction[] = [];
  rules.forEach((rule, i) => {
    const { when } = rule;
    if (when.event !== event.type || when.event === "timer.elapsed" || when.event === "condition")
      return;
    if (when.target !== undefined && when.target !== event.id && when.target !== event.tag) return;
    if (!gate(rule)) return;
    if (fire(rule, i, counts, done)) actions.push(...rule.do);
  });
  return { state: { ...state, counts, done }, actions };
}

/** Fire timer rules whose time has come. Each timer rule fires once. */
export function matchTimers(
  rules: readonly Rule[],
  state: RuleState,
  elapsed: number,
  gate: RuleGate = always,
): RuleMatch {
  const done = [...state.done];
  const actions: RuleAction[] = [];
  rules.forEach((rule, i) => {
    const { when } = rule;
    if (when.event !== "timer.elapsed" || done[i] || elapsed < (when.seconds ?? 0)) return;
    if (!gate(rule)) return;
    done[i] = true;
    actions.push(...rule.do);
  });
  return { state: { ...state, done }, actions };
}

/** Fire condition rules whose `if` (and level) has just become true. */
export function matchConditions(
  rules: readonly Rule[],
  state: RuleState,
  gate: RuleGate,
): RuleMatch {
  const counts = [...state.counts];
  const done = [...state.done];
  const holding = [...state.holding];
  const actions: RuleAction[] = [];
  rules.forEach((rule, i) => {
    if (rule.when.event !== "condition") return;
    const now = gate(rule);
    const rising = now && !holding[i];
    holding[i] = now;
    if (rising && fire(rule, i, counts, done)) actions.push(...rule.do);
  });
  return { state: { counts, done, holding }, actions };
}
