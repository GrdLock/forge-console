/**
 * The kinds of game a player can choose before describing one (session 17b, the Create mockup),
 * and the looks they can choose. Each kind is a family of the game library, or a game of its own
 * (`custom`) with a hint, because most kinds have no family of their own. Pure data: the launcher
 * draws the chips from it and the shell turns a chosen id into what the AI service is told.
 */

export type Dimension = "2d" | "3d";

export interface GameType {
  readonly id: string;
  readonly dimension: Dimension;
  readonly label: string;
  /** The dot's colour on the chip (the "something else" chip has none). */
  readonly dot: string;
  readonly family: "platformer" | "shooter" | "adventure" | "racing" | "horror" | "custom";
  /** A few plain words for a game of its own, or a twist on a family. */
  readonly hint?: string;
}

export const GAME_TYPES: readonly GameType[] = [
  {
    id: "2d-platformer",
    dimension: "2d",
    label: "Platformer",
    dot: "#FFD84D",
    family: "platformer",
  },
  { id: "2d-adventure", dimension: "2d", label: "Adventure", dot: "#5BE3A1", family: "adventure" },
  {
    id: "2d-racing",
    dimension: "2d",
    label: "Racing",
    dot: "#FF8A65",
    family: "custom",
    hint: "top-down racer",
  },
  { id: "2d-shooter", dimension: "2d", label: "Shooter", dot: "#7FD3F7", family: "shooter" },
  {
    id: "2d-puzzle",
    dimension: "2d",
    label: "Puzzle",
    dot: "#B98BFF",
    family: "custom",
    hint: "puzzle game",
  },
  {
    id: "2d-runner",
    dimension: "2d",
    label: "Runner",
    dot: "#3FD8C4",
    family: "custom",
    hint: "endless runner",
  },
  {
    id: "2d-fighting",
    dimension: "2d",
    label: "Fighting",
    dot: "#E5484D",
    family: "custom",
    hint: "gentle fighting game",
  },
  {
    id: "2d-pet",
    dimension: "2d",
    label: "Pet & farm",
    dot: "#9BE38A",
    family: "custom",
    hint: "pet care or farm with boards and timers",
  },
  {
    id: "2d-rhythm",
    dimension: "2d",
    label: "Rhythm",
    dot: "#F2B5D4",
    family: "custom",
    hint: "rhythm game on the song clock",
  },
  { id: "2d-other", dimension: "2d", label: "Something else", dot: "", family: "custom" },
  { id: "3d-racing", dimension: "3d", label: "Racing", dot: "#FF8A65", family: "racing" },
  {
    id: "3d-platformer",
    dimension: "3d",
    label: "Platformer",
    dot: "#FFD84D",
    family: "custom",
    hint: "3D platformer",
  },
  {
    id: "3d-explorer",
    dimension: "3d",
    label: "Explorer",
    dot: "#5BE3A1",
    family: "custom",
    hint: "3D explorer",
  },
  {
    id: "3d-kart",
    dimension: "3d",
    label: "Kart battle",
    dot: "#E5484D",
    family: "racing",
    hint: "kart battle: items and rivals matter more than lap time",
  },
  {
    id: "3d-course",
    dimension: "3d",
    label: "Obstacle course",
    dot: "#7FD3F7",
    family: "custom",
    hint: "obstacle course",
  },
  { id: "3d-other", dimension: "3d", label: "Something else", dot: "", family: "custom" },
];

export const typesFor = (dimension: Dimension): readonly GameType[] =>
  GAME_TYPES.filter((t) => t.dimension === dimension);

export const typeById = (id: unknown): GameType | undefined =>
  typeof id === "string" ? GAME_TYPES.find((t) => t.id === id) : undefined;

/** The looks a player can choose. The first, chosen unless they pick another, leaves it to the AI. */
export const STYLE_CHOICES = [
  { id: "auto", label: "Pick from my idea", note: "Forge chooses a look that suits the game" },
  { id: "pixel", label: "Pixel art", note: "Chunky little squares" },
  { id: "painterly", label: "Painted", note: "Soft brush strokes" },
  { id: "realistic", label: "Realistic", note: "Like the real thing" },
  { id: "gritty", label: "Gritty", note: "Rough, worn and moody" },
  { id: "dark", label: "Dark", note: "Shadows and glow" },
  { id: "minimal", label: "Simple shapes", note: "Clean and flat" },
  { id: "cartoon", label: "Cartoon", note: "Bright and bouncy" },
] as const;
export type StyleChoice = (typeof STYLE_CHOICES)[number]["id"];

/** What the launcher sends: ids only. */
export interface PickRequest {
  readonly type: string;
  readonly style?: string;
}

/** What the AI service is told (see ai-service `gamePickSchema`). */
export interface ResolvedPick {
  readonly dimension: Dimension;
  readonly family: GameType["family"];
  readonly hint?: string;
  readonly style?: string;
}

/** Turns a chosen id into the pick, or undefined when the id is not one of the kinds. */
export function resolvePick(raw: PickRequest): ResolvedPick | undefined {
  const t = typeById(raw.type);
  if (!t) return undefined;
  const style = STYLE_CHOICES.find((s) => s.id === raw.style);
  if (raw.style !== undefined && !style) return undefined;
  return {
    dimension: t.dimension,
    family: t.family,
    ...(t.hint ? { hint: t.hint } : {}),
    ...(style && style.id !== "auto" ? { style: style.id } : {}),
  };
}
