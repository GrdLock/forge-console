import { describe, expect, it } from "vitest";
import {
  GAME_PAGE_CSP,
  GAME_WORKER_CSP,
  gameCsp,
  routeGameRequest,
  routePackagedGameRequest,
} from "./game-paths.ts";
import { testHookAllowed } from "./test-hook.ts";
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
    expect(routeGameRequest("/device/game/main.ts").kind).toBe("app");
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
    "/platform/src/node.ts",
    "/device/src/linux-platform.ts",
    "/device/electron/main.ts",
    "/device/dist/app/main.mjs",
    "/adapters/babylon/package.json",
    "/game-kit/src/../../.env",
    "/ai-service/src/keys.ts",
    "/shell/src/shell.ts",
    "/recipe.json/../x",
  ])("refuses %s", (path) => {
    expect(routeGameRequest(path).kind).toBe("denied");
  });
});

describe("what a game may load from a packaged app", () => {
  it("serves its page, recipe, save data, the asset library and the bundled game files", () => {
    expect(routePackagedGameRequest("/")).toEqual({ kind: "page" });
    expect(routePackagedGameRequest("/index.html")).toEqual({ kind: "page" });
    expect(routePackagedGameRequest("/recipe.json")).toEqual({ kind: "recipe" });
    expect(routePackagedGameRequest("/saved.json")).toEqual({ kind: "saved" });
    expect(routePackagedGameRequest("/library/models/cat.glb")).toEqual({
      kind: "library",
      path: "models/cat.glb",
    });
    expect(routePackagedGameRequest("/assets/game-BX3k_9.js")).toEqual({
      kind: "app",
      path: "assets/game-BX3k_9.js",
      worker: false,
    });
    expect(routePackagedGameRequest("/assets/HavokPhysics-a1.wasm").kind).toBe("app");
  });

  it.each([
    "/assets/",
    "/assets/../main.mjs",
    "/assets/%2e%2e/main.mjs",
    "/assets/..%2fmain.mjs",
    "/assets/sub/file.js",
    "/assets/a\\b.js",
    "/assets/.env",
    "/library/../../etc/passwd",
    "/library/%2e%2e/secret",
    "/main.mjs",
    "/launcher/index.html",
    "/launcher-preload.cjs",
    "/.env",
    "/node_modules/zod/index.js",
    "/@fs/data/forge/adult.json",
    "/device/game/main.ts",
    "/recipe.json/../x",
  ])("refuses %s", (path) => {
    expect(routePackagedGameRequest(path).kind).toBe("denied");
  });
});

describe("game packages at the door (tests 50 to 52)", () => {
  it("routes /package.json in both doors; the host decides who gets it", () => {
    expect(routeGameRequest("/package.json")).toEqual({ kind: "package" });
    expect(routePackagedGameRequest("/package.json")).toEqual({ kind: "package" });
  });

  it("denies traversal and odd paths around the new routes", () => {
    for (const path of [
      "/package.json/../x",
      "/package.json/",
      "/package.json%2f..%2f.env",
      "/Package.json",
      "/worker.js",
      "/assets/worker-x.js/../../main.mjs",
      "/assets/worker-.env",
    ]) {
      const a = routePackagedGameRequest(path);
      expect(a.kind === "denied" || (a.kind === "app" && !path.includes("..")), path).toBe(true);
      expect(routeGameRequest(path).kind === "app" && path.includes(".."), path).toBe(false);
    }
  });

  it("marks only the worker script, and gives it (and only it) the eval policy", () => {
    const packaged = routePackagedGameRequest("/assets/worker-Ab_1-9.js");
    expect(packaged).toEqual({ kind: "app", path: "assets/worker-Ab_1-9.js", worker: true });
    const dev = routeGameRequest("/device/game/worker.ts");
    expect(dev).toMatchObject({ kind: "app", worker: true });
    expect(routePackagedGameRequest("/assets/game-1.js")).toMatchObject({ worker: false });
    expect(gameCsp(packaged, "package")).toBe(GAME_WORKER_CSP);
    expect(gameCsp(dev, "package")).toBe(GAME_WORKER_CSP);
    for (const route of [
      routePackagedGameRequest("/"),
      routePackagedGameRequest("/package.json"),
      routePackagedGameRequest("/saved.json"),
      routePackagedGameRequest("/assets/game-1.js"),
      routePackagedGameRequest("/library/sounds/ding.ogg"),
    ]) {
      expect(gameCsp(route, "package")).toBe(GAME_PAGE_CSP);
    }
    expect(gameCsp(packaged, "recipe")).toBeUndefined();
  });

  it("keeps eval and connections out of the page, and connections out of the worker", () => {
    expect(GAME_PAGE_CSP).not.toMatch(/'unsafe-eval'/);
    expect(GAME_PAGE_CSP).toMatch(/default-src 'none'/);
    expect(GAME_PAGE_CSP).toMatch(/connect-src 'self'/);
    expect(GAME_WORKER_CSP).toMatch(/'unsafe-eval'/);
    expect(GAME_WORKER_CSP).toMatch(/connect-src 'none'/);
  });
});

describe("the test hook (test 53)", () => {
  it("is allowed only for adult mode, unpackaged and not a release build", () => {
    for (const packaged of [false, true]) {
      for (const release of [false, true]) {
        for (const mode of ["adult", "kid"] as const) {
          const expected = !packaged && !release && mode === "adult";
          expect(
            testHookAllowed({ packaged, release, mode }),
            `${packaged} ${release} ${mode}`,
          ).toBe(expected);
        }
      }
    }
  });
  it("is refused for anything that isn't exactly the adult mode", () => {
    expect(testHookAllowed({ packaged: false, release: false, mode: "ADULT" as never })).toBe(
      false,
    );
    expect(testHookAllowed({ packaged: 0 as never, release: false, mode: "adult" })).toBe(false);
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
