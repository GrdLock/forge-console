import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contentType, insideDir } from "./paths.ts";

describe("insideDir", () => {
  const dir = resolve("/opt/forge/app/game");

  it("gives the file for a path inside the folder", () => {
    expect(insideDir(dir, "assets/game.js")).toBe(join(dir, "assets", "game.js"));
    expect(insideDir(dir, "index.html")).toBe(join(dir, "index.html"));
  });

  it.each([
    "",
    ".",
    "..",
    "../launcher/index.html",
    "assets/../../main.mjs",
    "/etc/passwd",
    "assets/\0.js",
    "../game-other/x",
  ])("refuses %j", (relative) => {
    expect(insideDir(dir, relative)).toBeUndefined();
  });
});

describe("contentType", () => {
  it("knows what the app serves", () => {
    expect(contentType("a/index.html")).toContain("text/html");
    expect(contentType("game-1.JS")).toContain("text/javascript");
    expect(contentType("HavokPhysics.wasm")).toBe("application/wasm");
    expect(contentType("cat.glb")).toBe("model/gltf-binary");
    expect(contentType("unknown.xyz")).toBe("application/octet-stream");
  });
});
