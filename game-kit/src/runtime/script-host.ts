/**
 * What a running script can reach: the game's numbers, its variables, the event that ran it,
 * where the player is, a little maths, and every rule action as a function. Nothing else.
 * Actions called from a script are checked by the action's own schema and checks, as if they
 * were written in a rule, and text they would show a player must be text written in the
 * script itself, which kid mode screened with the recipe.
 */
import type { RecipeView } from "../kit/context.ts";
import type { ActionDef } from "../kit/define.ts";
import type { Registry } from "../kit/registry.ts";
import type { Pos } from "../script/parse.ts";
import {
  type HostObject,
  type ScriptFunction,
  type ScriptGlobals,
  ScriptError,
  type Value,
  describeValue,
  fn,
  fromPlain,
  toPlain,
} from "../script/run.ts";

/** The running game as a script sees it; read at the moment the script reads. */
export interface ScriptGame {
  number(name: "score" | "health" | "lives" | "time" | "best"): number;
  readonly level: string;
  readonly event: { readonly type: string; readonly id?: string; readonly tag?: string } | null;
  readonly player: { readonly position: readonly number[]; readonly grounded: boolean };
  hasVar(name: string): boolean;
  getVar(name: string): number;
  setVar(name: string, value: number): void;
  random(): number;
  /** Carry out a checked action. */
  run(def: ActionDef, action: Record<string, unknown>): void;
}

const num = (name: string, v: Value, at: Pos): number => {
  if (typeof v !== "number")
    throw new ScriptError(`${name} needs numbers, not ${describeValue(v)}`, at);
  return v;
};
const math = (name: string, f: (...xs: number[]) => number, arity: number | "many") =>
  fn(name, (args, at) => {
    if (arity === "many" ? args.length === 0 : args.length !== arity)
      throw new ScriptError(
        `${name} takes ${arity === "many" ? "one or more numbers" : `${arity} number`}`,
        at,
      );
    return f(...args.map((a) => num(name, a, at)));
  });

const MATH: readonly ScriptFunction[] = [
  math("min", Math.min, "many"),
  math("max", Math.max, "many"),
  math("abs", Math.abs, 1),
  math("floor", Math.floor, 1),
  math("ceil", Math.ceil, 1),
  math("round", Math.round, 1),
  math("sqrt", Math.sqrt, 1),
];

const isObject = (v: Value): boolean => v !== null && typeof v === "object" && v.kind === "object";

/** The functions for a registry's actions (all but `run`: scripts don't start scripts). */
function actionFunctions(
  registry: Registry,
  view: RecipeView,
  game: () => ScriptGame,
  literals: () => ReadonlySet<string>,
): ScriptFunction[] {
  return [...registry.actions]
    .filter(([name]) => name !== "run")
    .map(([name, def]) =>
      fn(name, (args, at) => {
        const fields = Object.keys(def.schema.shape).filter((k) => k !== "action");
        let input: Record<string, unknown>;
        if (args.length === 1 && isObject(args[0]!)) {
          input = toPlain(args[0]!) as Record<string, unknown>;
        } else {
          if (args.length > fields.length)
            throw new ScriptError(
              `${name} takes ${fields.length ? `at most ${fields.length} values (${fields.join(", ")})` : "no values"}`,
              at,
            );
          input = Object.fromEntries(args.map((a, i) => [fields[i]!, toPlain(a)]));
        }
        const parsed = def.schema.safeParse({ ...input, action: name });
        if (!parsed.success) {
          const issue = parsed.error.issues[0]!;
          const field = issue.path.length ? `${issue.path.join(".")}: ` : "";
          throw new ScriptError(`${name}: ${field}${issue.message}`, at);
        }
        const action = parsed.data as Record<string, unknown>;
        const problems: string[] = [];
        def.check?.(action as never, view, name, (_path, _code, message) => problems.push(message));
        if (problems.length) throw new ScriptError(problems[0]!, at);
        for (const field of def.playerText ?? []) {
          const text = action[field];
          if (typeof text === "string" && !literals().has(text))
            throw new ScriptError(`${name}: text a player sees must be written in the script`, at);
        }
        game().run(def, action);
        return null;
      }),
    );
}

/**
 * Build the globals for scripts. `game` gives the running game at call time; `literals` the
 * text written in the script being run.
 */
export function scriptGlobals(
  registry: Registry,
  view: RecipeView,
  game: () => ScriptGame,
  literals: () => ReadonlySet<string>,
): ScriptGlobals {
  const vars: HostObject = {
    kind: "host",
    name: "vars",
    get(field, at) {
      if (!game().hasVar(field)) throw new ScriptError(`vars.${field} isn't in variables`, at);
      return game().getVar(field);
    },
    set(field, value, at) {
      if (!game().hasVar(field)) throw new ScriptError(`vars.${field} isn't in variables`, at);
      if (typeof value !== "number" || !Number.isFinite(value))
        throw new ScriptError(`vars.${field} holds numbers, not ${describeValue(value)}`, at);
      game().setVar(field, value);
    },
  };
  const fixed = new Map<string, Value>([
    ["vars", vars],
    ["random", fn("random", () => game().random())],
    ...MATH.map((f) => [f.name, f] as const),
    ...actionFunctions(registry, view, game, literals).map((f) => [f.name, f] as const),
  ]);
  const live: Record<string, () => Value> = {
    score: () => game().number("score"),
    health: () => game().number("health"),
    lives: () => game().number("lives"),
    time: () => game().number("time"),
    best: () => game().number("best"),
    level: () => game().level,
    event: () => {
      const e = game().event;
      return e ? fromPlain({ type: e.type, id: e.id ?? null, tag: e.tag ?? null }) : null;
    },
    player: () => {
      const p = game().player;
      return fromPlain({ position: [...p.position], grounded: p.grounded });
    },
  };
  return {
    has: (name) => fixed.has(name) || Object.hasOwn(live, name),
    get: (name) => fixed.get(name) ?? (Object.hasOwn(live, name) ? live[name]!() : undefined),
  };
}
