/**
 * Small checks on a finished recipe, used to score whether a game fits its request. They read
 * the validated recipe as plain JSON, so they work on any format version: a field a format
 * doesn't have simply doesn't count.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- recipes of any format version
export type Json = Record<string, any>;

export interface Check {
  /** Plain words, shown in the report. */
  readonly name: string;
  test(recipe: Json): boolean;
}

const check = (name: string, test: (r: Json) => boolean): Check => ({ name, test });

const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
/** How many things one recipe entry makes once `repeat` is expanded. */
const copies = (thing: Json) => (typeof thing.repeat?.count === "number" ? thing.repeat.count : 1);

/** Every level of a recipe: the top-level one, plus any in `levels` (format 2). */
export const levelsOf = (r: Json): Json[] => [r, ...arr(r.levels)];
export const entitiesOf = (r: Json): Json[] => levelsOf(r).flatMap((l) => arr(l.entities));
export const levelObjectsOf = (r: Json): Json[] => levelsOf(r).flatMap((l) => arr(l.level));
export const goalsOf = (r: Json): Json[] => levelsOf(r).flatMap((l) => (l.goal ? [l.goal] : []));
/** Every rule action, including ones nested in `if` items and menu options. */
export function actionsOf(r: Json): Json[] {
  const flat = (list: Json[]): Json[] =>
    list.flatMap((a) => [a, ...flat(arr(a.then)), ...flat(arr(a.else))]);
  return [
    ...flat(arr(r.rules).flatMap((rule) => arr(rule.do))),
    ...flat(arr(r.menus).flatMap((m) => arr(m.options).flatMap((o) => arr(o.do)))),
  ];
}
const count = (things: Json[], pred: (t: Json) => boolean) =>
  things.filter(pred).reduce((n, t) => n + copies(t), 0);

export const controller = (part: string) =>
  check(`player is ${part}`, (r) => r.player?.controller?.part === part);
export const camera = (part: string) => check(`camera is ${part}`, (r) => r.camera?.part === part);
export const goal = (part: string) =>
  check(`goal is ${part}`, (r) => goalsOf(r).some((g) => g.part === part));
export const playerModel = (name: string) =>
  check(`player model is lib:${name}`, (r) => r.player?.model === `lib:${name}`);
export const atLeast = (n: number, what: string, pred: (e: Json) => boolean) =>
  check(`at least ${n} ${what}`, (r) => count(entitiesOf(r), pred) >= n);
export const objectsAtLeast = (n: number, what: string, pred: (o: Json) => boolean) =>
  check(`at least ${n} ${what}`, (r) => count(levelObjectsOf(r), pred) >= n);
export const pickups = (n: number, model?: string) =>
  atLeast(
    n,
    model ? `pickups showing lib:${model}` : "pickups",
    (e) => String(e.part).startsWith("pickup.") && (!model || e.model === `lib:${model}`),
  );
export const enemies = (n: number, pred: (e: Json) => boolean = () => true, what = "enemies") =>
  atLeast(n, what, (e) => e.part === "enemy" && pred(e));
export const doubleJump = () =>
  check("double jump on", (r) => r.player?.controller?.doubleJump === true);
export const timeLimit = (max?: number) =>
  check(max ? `a time limit of at most ${max} s` : "a time limit", (r) =>
    goalsOf(r).some((g) => typeof g.timeLimit === "number" && (!max || g.timeLimit <= max)),
  );
export const laps = (n: number) =>
  check(`${n} laps`, (r) => goalsOf(r).some((g) => g.part === "goal.race" && g.laps === n));
export const ruleAction = (action: string) =>
  check(`a rule that does ${action}`, (r) => actionsOf(r).some((a) => a.action === action));
export const material = (name: string) =>
  objectsAtLeast(1, `${name} level objects`, (o) => o.material === name);

// Features of advanced games (the stretch tier).
export const levels = (n: number) => check(`${n} or more levels`, (r) => levelsOf(r).length >= n);
export const menus = (n = 1) => check(`a menu`, (r) => arr(r.menus).length >= n);
export const variables = () => check("variables", (r) => Object.keys(r.variables ?? {}).length > 0);
export const conditions = () =>
  check(
    "conditions in rules",
    (r) =>
      arr(r.rules).some(
        (rule) => rule.when?.if !== undefined || rule.when?.event === "condition",
      ) || actionsOf(r).some((a) => a.action === "if"),
  );
export const saveData = () =>
  check(
    "save data",
    (r) =>
      r.save !== undefined ||
      Object.values((r.variables ?? {}) as Record<string, Json>).some((v) => v?.save === true),
  );
export const boss = () => enemies(1, (e) => (e.health ?? 1) >= 3, "boss (an enemy with health 3+)");
export const opensSomething = () =>
  check("a rule that opens a way (despawn, hide or show)", (r) =>
    actionsOf(r).some((a) => ["despawn", "hide", "show"].includes(a.action)),
  );
export const menuAtStart = () =>
  check("a menu at the start", (r) =>
    arr(r.rules).some(
      (rule) => rule.when?.event === "game.start" && arr(rule.do).some((a) => a.action === "menu"),
    ),
  );
export const levelChange = () =>
  check(
    "moves between levels",
    (r) => actionsOf(r).some((a) => a.action === "goto") || levelsOf(r).some((l) => l.next),
  );
