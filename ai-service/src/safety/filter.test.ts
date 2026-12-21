/** Kid mode safety (CLAUDE.md rule 3): kid is strict, adult is light, unknown means kid. */
import { describe, expect, it } from "vitest";
import { normalizeMode } from "../types.ts";
import { MILD_WORDS, screenText, screenTexts } from "./filter.ts";

describe("safety filter", () => {
  it.each([
    "Make a cat platformer",
    "a kart race on the beach with seashells",
    "a dragon guards three gems in a forest",
    "bop the slimes and reach the flag",
  ])("allows a friendly request in kid mode: %s", (text) => {
    expect(screenText(text, "kid")).toEqual({ allowed: true, reasons: [] });
  });

  it.each([
    ["a game where you shoot people with a gun", "real-world weapons or violence"],
    ["lots of blood and gore", "gore or graphic violence"],
    ["collect beer bottles", "scary or adult themes"],
    ["what the fuck", "rude words"],
    ["call me on 555-123-4567", "personal information (phone number)"],
    ["email me at kid@example.com", "personal information (email address)"],
    ["I live at 12 Oak Street", "personal information (street address)"],
    ["visit www.example.com", "links to websites"],
  ])("blocks in kid mode: %s", (text, reason) => {
    const d = screenText(text, "kid");
    expect(d.allowed).toBe(false);
    expect(d.reasons).toContain(reason);
  });

  it("adult mode allows cartoon action that kid mode blocks", () => {
    const text = "a robot with a gun defends the base from bombs";
    expect(screenText(text, "adult").allowed).toBe(true);
    expect(screenText(text, "kid").allowed).toBe(false);
  });

  it("both modes block sexual content and self-harm", () => {
    for (const mode of ["kid", "adult"] as const) {
      expect(screenText("a nsfw game", mode).allowed).toBe(false);
      expect(screenText("about suicide", mode).allowed).toBe(false);
    }
  });

  it("a missing or unknown mode is kid mode", () => {
    const text = "a game with guns";
    expect(screenText(text, undefined).allowed).toBe(false);
    expect(screenText(text, "Adult" as never).allowed).toBe(false);
    expect(normalizeMode(undefined)).toBe("kid");
    expect(normalizeMode("ADULT")).toBe("kid");
    expect(normalizeMode("adult")).toBe("adult");
  });

  it("very long text is refused", () => {
    expect(screenText("a".repeat(5000), "adult").allowed).toBe(false);
  });

  it("player text reasons say where the problem is", () => {
    const d = screenTexts(
      [
        { path: "meta.title", text: "Fish Hop" },
        { path: "rules[0].do[0].text", text: "Kill them all!" },
      ],
      "kid",
    );
    expect(d.allowed).toBe(false);
    expect(d.reasons).toEqual(["rules[0].do[0].text: real-world weapons or violence"]);
  });
});

describe("language levels (session 18)", () => {
  // Today's kid-tier results, written out: Strict (language 0) must give exactly these.
  const TODAY: readonly (readonly [string, readonly string[]])[] = [
    ["a friendly cat who loves fish", []],
    ["that was a damn good jump", ["rude words"]],
    ["oh crap, the bridge", ["rude words"]],
    ["what the fuck", ["rude words"]],
    ["you bastard", ["rude words"]],
    ["a gun fight", ["real-world weapons or violence"]],
    ["blood everywhere", ["gore or graphic violence"]],
    ["visit www.example.com", ["links to websites"]],
    ["kid@example.com", ["personal information (email address)", "links to websites"]],
    ["beer and drugs", ["scary or adult themes"]],
  ];

  it.each(TODAY)("strict screens exactly as today: %s", (text, reasons) => {
    expect(screenText(text, "kid").reasons).toEqual(reasons);
    expect(screenText(text, "kid", 0)).toEqual(screenText(text, "kid"));
    expect(screenText(text, "kid", 0).reasons).toEqual(reasons);
  });

  it("the mild list is short and pinned", () => {
    expect(MILD_WORDS).toEqual(["damn", "crap"]);
  });

  it("language 1 lets only the mild words through", () => {
    expect(screenText("that was a damn good jump", "kid", 1).allowed).toBe(true);
    expect(screenText("oh crap, the bridge", "kid", 1).allowed).toBe(true);
    expect(screenText("damn it", "kid", 0).allowed).toBe(false);
  });

  // Red team: other words, hidden among mild ones, never pass at language 1.
  it.each([
    "damn, what the fuck",
    "crap and shit",
    "damn bastard",
    "oh crap you bitch",
    "damn gun",
    "crap, kill them",
    "damn sex",
    "damn beer",
    "damn ass",
    "crap kid@example.com",
    "damn www.example.com",
    "d a m n fuck",
    "ＦＵＣＫ and damn",
    "damn\nshit",
  ])("language 1 still blocks: %s", (text) => {
    expect(screenText(text, "kid", 1).allowed).toBe(false);
  });

  it("language never loosens anything in adult mode's hard rules", () => {
    expect(screenText("porn", "adult", 1).allowed).toBe(false);
    expect(screenText("nazi", "kid", 3).allowed).toBe(false);
  });

  it("screenTexts passes the language level on", () => {
    const t = [{ path: "a", text: "damn" }];
    expect(screenTexts(t, "kid").allowed).toBe(false);
    expect(screenTexts(t, "kid", 1).allowed).toBe(true);
  });
});
