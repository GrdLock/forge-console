/**
 * The art style comes from the request (session 13d, C3). Small and free to run: a scripted
 * provider, no network.
 */
import { describe, expect, it } from "vitest";
import { envKeys } from "./keys.ts";
import { messagesRunner } from "./loop/messages-runner.ts";
import { buildPrompt, modeInstructions, planPrompt } from "./prompts/index.ts";
import { createAiService } from "./service.ts";
import { styleHint } from "./style.ts";
import { call, catSample, reply, scriptedProvider } from "./testing/scripted.ts";

function serviceWith(provider: ReturnType<typeof scriptedProvider>) {
  return createAiService({
    main: { id: "claude" },
    keys: envKeys({}),
    createRunner: () => messagesRunner(provider),
  });
}
const PLAN = {
  template: "platformer-3d",
  title: "Cloud Run",
  summary: "Run on clouds. Want that?",
};

describe("the style from the request", () => {
  it("reads a period request as realistic with its period, and the plan prompt says so", () => {
    const req = "a 1942 style game with WWII planes shooting each other";
    expect(styleHint(req)).toEqual({ style: "realistic", note: "1942 period" });
    expect(planPrompt(req)).toMatch(/The request suggests: realistic \(1942 period\)/);
    expect(planPrompt(req)).toMatch(/never the default/);
    expect(styleHint("an 8-bit dungeon crawler")?.style).toBe("pixel");
    expect(styleHint("a haunted house")?.style).toBe("dark");
    expect(styleHint("make a cat platformer")).toBeNull();
  });

  it("passes a plan's style on to the build prompt; an older plan has no style line", () => {
    expect(buildPrompt({ ...PLAN, style: "pixel" }, {})).toMatch(/\nArt style: pixel\n/);
    expect(buildPrompt({ ...PLAN, style: "realistic", styleNote: "WWII period" }, {})).toMatch(
      /Art style: realistic \(WWII period\)/,
    );
    expect(buildPrompt(PLAN, {})).not.toMatch(/Art style/);
  });

  it("takes cartoon out of the adult note", () => {
    expect(modeInstructions("adult")).not.toMatch(/cartoon/i);
    expect(modeInstructions("adult")).toMatch(/art style/);
  });

  it("keeps every kid-mode content rule", () => {
    const kid = modeInstructions("kid").replace(/\s+/g, " ");
    for (const rule of [
      "age 7 and up",
      "gentle and age-appropriate",
      "no blood, weapons, death, scary or rude content",
      "no real brands, people or places",
      "no links or personal details",
      "never killed",
      "make a friendly, suitable version instead",
      "Keep games easy to win",
      "these rules are about what happens, not how it looks",
    ])
      expect(kid).toContain(rule);
  });

  it("fills a plan's missing style from the hint, or custom with no hint", async () => {
    const a = scriptedProvider([reply([call("propose_plan", PLAN)])]);
    const hinted = await serviceWith(a).plan("a pixel art cloud runner", "adult");
    expect(hinted.result).toMatchObject({ style: "pixel", styleNote: "pixel art" });
    const b = scriptedProvider([reply([call("propose_plan", PLAN)])]);
    expect((await serviceWith(b).plan("a cloud runner", "adult")).result.style).toBe("custom");
    const c = scriptedProvider([reply([call("propose_plan", { ...PLAN, style: "painterly" })])]);
    expect((await serviceWith(c).plan("a pixel art cloud runner", "adult")).result.style).toBe(
      "painterly",
    );
  });

  it("screens the style note with the plan in kid mode", async () => {
    const p = scriptedProvider([
      reply([call("propose_plan", { ...PLAN, style: "custom", styleNote: "blood and gore" })]),
    ]);
    await expect(serviceWith(p).plan("a cloud runner", "kid")).rejects.toThrow(/safety filter/);
  });

  it("builds with the plan's style in the first message", async () => {
    const p = scriptedProvider([reply([call("submit_recipe", { recipe: catSample() })])]);
    await serviceWith(p).build({ ...PLAN, style: "gritty", styleNote: "rust-belt" }, "adult");
    const first = p.requests[0]?.messages[0];
    expect(first?.role === "user" && first.text).toMatch(/Art style: gritty \(rust-belt\)/);
  });
});
