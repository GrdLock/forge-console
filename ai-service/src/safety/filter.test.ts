/** Kid mode safety (CLAUDE.md rule 3): kid is strict, adult is light, unknown means kid. */
import { describe, expect, it } from "vitest";
import { normalizeMode } from "../types.ts";
import { screenText, screenTexts } from "./filter.ts";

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
