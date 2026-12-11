import { describe, expect, it } from "vitest";
import { routeGameRequest } from "./game-paths.ts";
import {
  GAME_BLOCKED_URLS,
  GAME_WEB_PREFERENCES,
  gamePermissionAllowed,
} from "./window-options.ts";

describe("what a game may load", () => {
  it("serves its page, recipe and the asset library", () => {
    expect(routeGameRequest("/")).toEqual({ kind: "page" });
    expect(routeGameRequest("/recipe.json")).toEqual({ kind: "recipe" });
    expect(routeGameRequest("/saved.json")).toEqual({ kind: "saved" });
    expect(routeGameRequest("/library/models/cat.glb")).toEqual({
      kind: "library",
      path: "models/cat.glb",
    });
    expect(routeGameRequest("/simulator/game/main.ts").kind).toBe("app");
    expect(routeGameRequest("/adapters/babylon/src/index.ts").kind).toBe("app");
    expect(routeGameRequest("/game-kit/src/index.ts").kind).toBe("app");
    expect(routeGameRequest("/game-kit/samples/cat-cloud-jump.json").kind).toBe("app");
    expect(
      routeGameRequest(
        "/node_modules/.pnpm/vite@8.4.2_@types+node@24/node_modules/vite/dist/client/env.mjs",
      ).kind,
    ).toBe("app");
    expect(routeGameRequest("/@fs/D:/git/forge-console/adapters/babylon/src/index.ts").kind).toBe(
      "app",
    );
  });

  it.each([
    "/library/../../.env",
    "/library/%2e%2e/secret",
    "/library/..%2f..%2fpackage.json",
    "/library/a\\b",
    "/library/",
    "/.env",
    "/.forge/games/x.json",
    "/@fs/D:/git/forge-console/.env",
    "/@fs/D:/git/forge-console/.forge/shell-dev/adult.json",
    "/@fs/C:/Users/someone/secret.txt",
    "/@fs/D:/git/forge-console/adapters/../.env",
    "/simulator/src/file-platform.ts",
    "/adapters/babylon/package.json",
    "/game-kit/src/../../.env",
    "/ai-service/src/keys.ts",
    "/shell/src/shell.ts",
    "/recipe.json/../x",
  ])("refuses %s", (path) => {
    expect(routeGameRequest(path).kind).toBe("denied");
  });
});

describe("game renderer lockdown", () => {
  it("is sandboxed, isolated and has no Node", () => {
    expect(GAME_WEB_PREFERENCES).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
    });
  });
  it("allows only the gamepad and blocks network schemes", () => {
    expect(gamePermissionAllowed("gamepad")).toBe(true);
    for (const p of ["media", "geolocation", "notifications", "clipboard-read"]) {
      expect(gamePermissionAllowed(p)).toBe(false);
    }
    expect(GAME_BLOCKED_URLS).toEqual(
      expect.arrayContaining(["http://*/*", "https://*/*", "ws://*/*"]),
    );
  });
});
