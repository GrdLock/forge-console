import { describe, expect, it } from "vitest";
import { createPlayRegistry } from "./plays.ts";

const play = (playId: string, recipe: unknown) => ({ ok: true, data: { playId, recipe } });

describe("play registry", () => {
  it("remembers a successful play and only the newest one", () => {
    const r = createPlayRegistry();
    r.observe({ type: "game.play", id: "a" }, play("p1", { n: 1 }));
    r.observe({ type: "game.play", id: "b" }, play("p2", { n: 2 }));
    expect(r.has("p1")).toBe(false);
    expect(r.recipeFor("p2")).toEqual({ n: 2 });
  });

  it("ignores refusals and other requests", () => {
    const r = createPlayRegistry();
    r.observe({ type: "game.play" }, { ok: false, code: "time-limit", message: "x" });
    r.observe({ type: "state" }, play("p9", {}));
    r.observe("junk", null);
    expect(r.ids().size).toBe(0);
  });

  it("forgets when play stops", () => {
    const r = createPlayRegistry();
    r.observe({ type: "game.play" }, play("p1", {}));
    r.observe({ type: "play.stop", playId: "p1" }, { ok: true, data: {} });
    expect(r.has("p1")).toBe(false);
  });
});
