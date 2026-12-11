/**
 * Remembers the recipe (and the save data) behind each play id the shell issued, so a game
 * window can open only for a game the shell allowed, and only the most recent one.
 */
export interface PlayRegistry {
  /** Look at a shell response; keep the recipe if it is a successful game.play. */
  observe(request: unknown, response: unknown): void;
  recipeFor(playId: string): unknown;
  /** The save data the shell handed out with the play, or null. */
  savedFor(playId: string): unknown;
  has(playId: string): boolean;
  ids(): ReadonlySet<string>;
  forget(playId: string): void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function createPlayRegistry(): PlayRegistry {
  const recipes = new Map<string, unknown>();
  const saves = new Map<string, unknown>();
  return {
    observe(request, response) {
      if (!isRecord(request) || !isRecord(response) || response.ok !== true) return;
      const data = response.data;
      if (request.type === "game.play" && isRecord(data) && typeof data.playId === "string") {
        // Only the newest play stays openable, like the shell's single active game.
        recipes.clear();
        saves.clear();
        recipes.set(data.playId, data.recipe);
        saves.set(data.playId, data.saved ?? null);
      }
      if (request.type === "play.stop" && typeof request.playId === "string") {
        recipes.delete(request.playId);
        saves.delete(request.playId);
      }
    },
    recipeFor: (playId) => recipes.get(playId),
    savedFor: (playId) => saves.get(playId) ?? null,
    has: (playId) => recipes.has(playId),
    ids: () => new Set(recipes.keys()),
    forget: (playId) => {
      recipes.delete(playId);
      saves.delete(playId);
    },
  };
}
