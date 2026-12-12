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

  it("keeps the save data handed out with the play", () => {
    const r = createPlayRegistry();
    r.observe(
      { type: "game.play" },
      { ok: true, data: { playId: "p1", recipe: {}, saved: { coins: 2 } } },
    );
    expect(r.savedFor("p1")).toEqual({ coins: 2 });
    r.observe({ type: "game.play" }, play("p2", {}));
    expect(r.savedFor("p1")).toBeNull();
    expect(r.savedFor("p2")).toBeNull();
  });

  it("keeps a package play apart from a recipe play", () => {
    const r = createPlayRegistry();
    r.observe(
      { type: "game.play" },
      { ok: true, data: { playId: "p1", kind: "package", recipe: null, package: { b: 1 } } },
    );
    expect(r.kindFor("p1")).toBe("package");
    expect(r.packageFor("p1")).toEqual({ b: 1 });
    expect(r.recipeFor("p1")).toBeUndefined();
    r.observe({ type: "game.play" }, play("p2", { n: 2 }));
    expect(r.kindFor("p2")).toBe("recipe");
    expect(r.packageFor("p2")).toBeUndefined();
    expect(r.kindFor("p1")).toBeUndefined();
    expect(r.packageFor("nope")).toBeUndefined();
  });

  it("forgets when play stops", () => {
    const r = createPlayRegistry();
    r.observe({ type: "game.play" }, play("p1", {}));
    r.observe({ type: "play.stop", playId: "p1" }, { ok: true, data: {} });
    expect(r.has("p1")).toBe(false);
  });
});
