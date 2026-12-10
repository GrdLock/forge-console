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
}

export const initialRuleState = (rules: readonly Rule[]): RuleState => ({
  counts: rules.map(() => 0),
  done: rules.map(() => false),
});

export interface RuleMatch {
  readonly state: RuleState;
  readonly actions: RuleAction[];
}

/** Feed one event to the rules; returns the actions to carry out, in rule order. */
export function matchEvent(rules: readonly Rule[], state: RuleState, event: GameEvent): RuleMatch {
  const counts = [...state.counts];
  const done = [...state.done];
  const actions: RuleAction[] = [];
  rules.forEach((rule, i) => {
    const { when } = rule;
    if (when.event !== event.type || when.event === "timer.elapsed") return;
    if (when.target !== undefined && when.target !== event.id && when.target !== event.tag) return;
    counts[i] = counts[i]! + 1;
    if (done[i]) return;
    if (when.count !== undefined) {
      if (counts[i] !== when.count) return;
      done[i] = true;
    } else if (when.once) {
      done[i] = true;
    }
    actions.push(...rule.do);
  });
  return { state: { counts, done }, actions };
}

/** Fire timer rules whose time has come. Each timer rule fires once. */
export function matchTimers(rules: readonly Rule[], state: RuleState, elapsed: number): RuleMatch {
  const done = [...state.done];
  const actions: RuleAction[] = [];
  rules.forEach((rule, i) => {
    const { when } = rule;
    if (when.event !== "timer.elapsed" || done[i] || elapsed < (when.seconds ?? 0)) return;
    done[i] = true;
    actions.push(...rule.do);
  });
  return { state: { counts: state.counts, done }, actions };
}
