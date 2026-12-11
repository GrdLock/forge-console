/**
 * Templates are recipes, not special cases in the adapter (design.md, session 3). The adapter
 * must not know any kit part, goal, camera, action or template by name: everything it does
 * comes from the recipe's own fields and the kit's commands.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { TEMPLATES, defaultKit } from "@forge/game-kit";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, ".");
const COMMAND_TYPES = new Set(["message", "sound", "menu", "save"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "testing" ? [] : sourceFiles(path);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("the adapter has no special cases", () => {
  const r = defaultKit.registry;
  const names = [
    ...r.players.keys(),
    ...r.cameras.keys(),
    ...r.entities.keys(),
    ...r.goals.keys(),
    // Rule actions that share a name with a kit command (message, sound, menu, save) are fine: the adapter
    // handles the command, never the rule action.
    ...[...r.actions.keys()].filter((a) => !COMMAND_TYPES.has(a)),
    ...Object.keys(TEMPLATES),
    "platformer-side",
  ];
  const files = sourceFiles(SRC);

  it("finds the kit's names and the adapter's files", () => {
    expect(names).toContain("player.kart");
    expect(names).toContain("goal.race");
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(names)("no adapter source mentions %s", (name) => {
    const quoted = new RegExp(`["'\`]${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'\`]`);
    const hits = files.filter((f) => quoted.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
