import { describe, expect, it } from "vitest";
import { noteEvent } from "./builds.ts";

describe("what the Making screen reads from the build's events", () => {
  it("follows the parts of a build and counts finished levels", () => {
    const b: Parameters<typeof noteEvent>[0] = {};
    noteEvent(b, { kind: "foundation" });
    expect(b.phase).toBe("foundation");
    noteEvent(b, { kind: "level", n: 1, of: 2, name: "x" });
    noteEvent(b, { kind: "level-ready", n: 1, of: 2 });
    expect(b).toMatchObject({ phase: "levels", levelsDone: 1 });
    noteEvent(b, { kind: "level-dropped", n: 2, of: 2 });
    expect(b.levelsDone).toBe(2);
    noteEvent(b, { kind: "checking" });
    expect(b.phase).toBe("checking");
    noteEvent(b, { kind: "looking" });
    noteEvent(b, { kind: "ready" });
    expect(b.phase).toBe("ready");
  });

  it("keeps what has been drawn, newest last, without repeats, and what is being drawn now", () => {
    const b: Parameters<typeof noteEvent>[0] = {};
    noteEvent(b, { kind: "painting", name: "turbo flames" });
    expect(b.drawing).toBe("turbo flames");
    noteEvent(b, { kind: "painted", name: "turbo flames" });
    expect(b.drawing).toBeUndefined();
    noteEvent(b, { kind: "painted", name: "kart" });
    noteEvent(b, { kind: "painted", name: "turbo flames" });
    expect(b.art).toEqual(["kart", "turbo flames"]);
    for (let i = 0; i < 20; i++) noteEvent(b, { kind: "painted", name: `a${i}` });
    expect(b.art).toHaveLength(12);
    expect(b.art!.at(-1)).toBe("a19");
  });

  it("keeps a small picture sent with a painted event, in adult builds only, and only a real image", () => {
    const pic = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
    const adult: Parameters<typeof noteEvent>[0] = {};
    noteEvent(adult, { kind: "painted", name: "hero", picture: pic }, true);
    expect(adult.artPics).toEqual({ hero: pic });
    const kid: Parameters<typeof noteEvent>[0] = {};
    noteEvent(kid, { kind: "painted", name: "hero", picture: pic });
    expect(kid.art).toEqual(["hero"]);
    expect(kid.artPics).toBeUndefined();
    const bad: Parameters<typeof noteEvent>[0] = {};
    for (const picture of ["javascript:alert(1)", "data:text/html;base64,AAAA", "http://x/y.png"])
      noteEvent(bad, { kind: "painted", name: "x", picture }, true);
    expect(bad.artPics).toBeUndefined();
  });
});
