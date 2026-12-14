/**
 * Remembers the game (a recipe or a package) and the save data behind each play id the shell
 * issued, so a game window can open only for a game the shell allowed, and only the most recent one.
 */
export interface PlayRegistry {
  /** Look at a shell response; keep the game if it is a successful game.play. */
  observe(request: unknown, response: unknown): void;
  recipeFor(playId: string): unknown;
  /** The checked bundle of a package play, undefined for a recipe play or an unknown id. */
  packageFor(playId: string): unknown;
  /** What the play is, or undefined for an unknown id. */
  kindFor(playId: string): "recipe" | "package" | undefined;
  /** The save data the shell handed out with the play, or null. */
  savedFor(playId: string): unknown;
  /** The play's settings for the game page: `gentle` (kid mode's gentle setting). */
  settingsFor(playId: string): { gentle: boolean };
  has(playId: string): boolean;
  ids(): ReadonlySet<string>;
  forget(playId: string): void;
}

interface Entry {
  kind: "recipe" | "package";
  recipe: unknown;
  bundle: unknown;
  saved: unknown;
  gentle: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function createPlayRegistry(): PlayRegistry {
  const plays = new Map<string, Entry>();
  return {
    observe(request, response) {
      if (!isRecord(request) || !isRecord(response) || response.ok !== true) return;
      const data = response.data;
      if (request.type === "game.play" && isRecord(data) && typeof data.playId === "string") {
        // Only the newest play stays openable, like the shell's single active game.
        plays.clear();
        const isPackage = data.kind === "package" && isRecord(data.package);
        plays.set(data.playId, {
          kind: isPackage ? "package" : "recipe",
          recipe: isPackage ? undefined : data.recipe,
          bundle: isPackage ? data.package : undefined,
          saved: data.saved ?? null,
          gentle: data.gentle === true,
        });
      }
      if (request.type === "play.stop" && typeof request.playId === "string") {
        plays.delete(request.playId);
      }
    },
    recipeFor: (playId) => plays.get(playId)?.recipe,
    packageFor: (playId) => plays.get(playId)?.bundle,
    kindFor: (playId) => plays.get(playId)?.kind,
    savedFor: (playId) => plays.get(playId)?.saved ?? null,
    // an unknown play gets the gentle setting: the stricter default
    settingsFor: (playId) => ({ gentle: plays.get(playId)?.gentle ?? true }),
    has: (playId) => plays.has(playId),
    ids: () => new Set(plays.keys()),
    forget: (playId) => {
      plays.delete(playId);
    },
  };
}
