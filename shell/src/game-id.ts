/** What a game id looks like. On its own so the guard helper can check one without the game kit. */
export const isGameId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(id);
