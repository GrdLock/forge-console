/**
 * How kit parts, rule actions and events are defined. Each definition is self-contained: its
 * settings (a Zod schema with defaults and limits), its behaviour, its player-visible text
 * and a one-line description for the AI. `createKit` (create-kit.ts) builds the recipe schema,
 * the checks and the game session from a list of these.
 *
 * Part names come from the `part` literal in the settings schema (`action` for actions).
 */
import { z } from "zod";
import type { GameInput } from "../input.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Expanded } from "../recipe/expand.ts";
import type { entityBase } from "../recipe/schema.ts";
import type {
  CameraState,
  CameraTarget,
  EntityThing,
  GoalRuntime,
  MoveContext,
  MoveResult,
  PlayContext,
  RecipeView,
  ReportError,
} from "./context.ts";

/** A part's settings: a strict Zod object with a `part` literal. */
export type PartSchema = z.ZodObject;
/** A rule action: a strict Zod object with an `action` literal. */
export type ActionSchema = z.ZodObject;

type Shape = z.ZodRawShape;
type NoFields = Record<never, never>;

interface Common {
  /** One line for the AI, shown in the recipe's JSON Schema. */
  readonly description: string;
  /**
   * Settings fields (dotted paths) whose text a player sees. Kid mode screens exactly these;
   * `createKit` refuses a part with any other free-text field.
   */
  readonly playerText?: readonly string[];
  /** Events this part emits, registered with it. */
  readonly events?: readonly EventDef[];
}

/** A rule event, e.g. `pickup.collected`. */
export interface EventDef {
  readonly kind: "event";
  readonly name: string;
  /** What it means, for the AI. Mention `target` when the event is about a thing. */
  readonly description: string;
}

/** How far a player can get on its own, for the auto-test bot's map of what is reachable. */
export interface Movement {
  /** Top ground speed, m/s. */
  readonly speed: number;
  /** Highest it can get above the ground it stands on, metres (0 = it can't jump). */
  readonly jumpHeight: number;
}

/** What a goal needs, so the auto-test bot knows what to go for and can say why it can't win. */
export interface GoalNeeds {
  /** Ids of the things to collect, defeat or enter. */
  readonly things: readonly string[];
  /** How many of `things` are needed; all of them when left out. */
  readonly count?: number;
  /** `things` must be entered in this order, `rounds` times over (race laps). */
  readonly inOrder?: { readonly rounds: number };
  /** Seconds the player must last. */
  readonly waitSeconds?: number;
  /** Seconds before the game is lost. */
  readonly timeLimit?: number | undefined;
}

export interface PlayerPartDef<S extends PartSchema = PartSchema, State = unknown> extends Common {
  readonly kind: "player";
  readonly settings: S;
  /** Whether B attacks nearby things this player faces (a kart's B brakes instead). */
  readonly canAttack: boolean;
  /** Speed and jump height, for the auto-test bot. Without it the bot assumes a walker. */
  movement?(settings: z.output<S>): Movement;
  init(facingYaw: number): State;
  step(
    settings: z.output<S>,
    state: State,
    input: GameInput,
    ctx: MoveContext,
    dt: number,
  ): MoveResult<State>;
}

/** Fields every camera has; the session smooths with them. */
export interface CameraBaseSettings {
  readonly followSpeed: number;
  readonly fov: number;
}

export interface CameraPartDef<S extends PartSchema = PartSchema> extends Common {
  readonly kind: "camera";
  readonly settings: S;
  /** The camera's yaw when the game starts. */
  initialYaw(settings: z.output<S> & CameraBaseSettings, playerYaw: number): number;
  /** The camera's yaw this frame (leave out to keep it fixed). */
  turn?(
    settings: z.output<S> & CameraBaseSettings,
    state: CameraState,
    target: CameraTarget,
    input: GameInput,
    dt: number,
  ): number;
  /** Where the camera wants to be this frame, before smoothing. */
  desiredPose(
    settings: z.output<S> & CameraBaseSettings,
    yaw: number,
    target: CameraTarget,
  ): { position: Vec3; lookAt: Vec3 };
}

/** An entity as its part sees it: the common entity fields, its overrides and its settings. */
export type EntityOf<S extends PartSchema, O extends Shape = NoFields> = Expanded &
  Omit<z.output<z.ZodObject<typeof entityBase>>, keyof O | "repeat" | "tag" | "id"> &
  z.output<z.ZodObject<O>> &
  z.output<S>;

export interface EntityPartDef<
  S extends PartSchema = PartSchema,
  O extends Shape = Shape,
  State = unknown,
> extends Common {
  readonly kind: "entity";
  readonly settings: S;
  /** Replacements for common entity fields, e.g. an optional `position`. */
  readonly base?: O;
  readonly traits?: {
    /** Counts as a pickup: collect goals and HUD counters count it. */
    readonly collectable?: boolean;
    /** Counts toward defeat goals. */
    defeatable?(entity: EntityOf<S, O>): boolean;
    /** Collecting it can make the player faster or jump higher (multipliers), for the bot. */
    boost?(entity: EntityOf<S, O>): { readonly speed?: number; readonly jump?: number };
  };
  /**
   * Order within each phase of a frame: lower runs first, then recipe order. Pickups are 0
   * and enemies 1, so a pickup grabbed in the same frame as a hit counts first.
   */
  readonly priority?: number;
  init(entity: EntityOf<S, O>): State;
  /** Every frame, for every entity not removed (hidden ones too): movement, timers. */
  update?(thing: EntityThing<EntityOf<S, O>, State>, ctx: PlayContext): void;
  /** Every frame for visible entities: touching the player. */
  touch?(thing: EntityThing<EntityOf<S, O>, State>, ctx: PlayContext): void;
  /** When the player attacks (B) with a controller that can; visible entities only. */
  hit?(thing: EntityThing<EntityOf<S, O>, State>, ctx: PlayContext): void;
  /** A `repeat` copy moved by `by`; position is already moved. Leave out if nothing else moves. */
  offset?(entity: EntityOf<S, O>, by: Vec3): EntityOf<S, O>;
  /** Semantic checks, once per entity as written (not per `repeat` copy). */
  check?(entity: EntityOf<S, O>, view: RecipeView, err: ReportError): void;
}

export interface GoalPartDef<S extends PartSchema = PartSchema> extends Common {
  readonly kind: "goal";
  readonly settings: S;
  check?(settings: z.output<S>, view: RecipeView, err: ReportError): void;
  create(settings: z.output<S>, view: RecipeView): GoalRuntime;
  /** What winning takes, for the auto-test bot. */
  needs?(settings: z.output<S>, view: RecipeView): GoalNeeds;
}

export interface ActionDef<S extends ActionSchema = ActionSchema> {
  readonly kind: "action";
  readonly schema: S;
  readonly description: string;
  /** Fields whose text a player sees (see `Common.playerText`). */
  readonly playerText?: readonly string[];
  /** Fields that name things by id or tag; checked to exist. */
  readonly targets?: readonly string[];
  /** What it can do to its targets' presence, so the auto-test bot knows what may open up. */
  readonly changes?: "show" | "hide" | "remove";
  /** Semantic checks (a variable, level or menu that must exist). `at` is the action's path. */
  check?(action: z.output<S>, view: RecipeView, at: string, err: ReportError): void;
  run(action: z.output<S>, ctx: PlayContext): void;
}

/**
 * An entity part of any settings type, as the registry stores it. Each part gets only what
 * its own schema produced, so the session needn't know the types.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyEntityPart = EntityPartDef<any, any, any>;

export type KitDefinition =
  PlayerPartDef | CameraPartDef | AnyEntityPart | GoalPartDef | ActionDef | EventDef;

type Def<T> = Omit<T, "kind">;

export const defineEvent = (def: Def<EventDef>): EventDef => ({ kind: "event", ...def });

export const definePlayer = <S extends PartSchema, State>(
  def: Def<PlayerPartDef<S, State>>,
): PlayerPartDef<S, State> => ({ kind: "player", ...def });

export const defineCamera = <S extends PartSchema>(
  def: Def<CameraPartDef<S>>,
): CameraPartDef<S> => ({ kind: "camera", ...def });

export const defineEntity = <S extends PartSchema, State, O extends Shape = NoFields>(
  def: Def<EntityPartDef<S, O, State>>,
): EntityPartDef<S, O, State> => ({ kind: "entity", ...def });

export const defineGoal = <S extends PartSchema>(def: Def<GoalPartDef<S>>): GoalPartDef<S> => ({
  kind: "goal",
  ...def,
});

export const defineAction = <S extends ActionSchema>(def: Def<ActionDef<S>>): ActionDef<S> => ({
  kind: "action",
  ...def,
});

/** The name a definition registers under: its `part` (or `action`) literal, or an event's name. */
export function definitionName(def: KitDefinition): string {
  if (def.kind === "event") return def.name;
  const [schema, key] = def.kind === "action" ? [def.schema, "action"] : [def.settings, "part"];
  const field = schema.shape[key];
  if (!(field instanceof z.ZodLiteral) || typeof field.value !== "string")
    throw new Error(`a ${def.kind} definition needs a "${key}" string literal in its schema`);
  return field.value;
}
