/** A complete design for tests: a pixel-art platformer about a knight in a tower. */
import type { Design } from "../make/design.ts";

export function testDesign(over: Partial<Design> = {}): Design {
  return {
    title: "Tower Knight",
    premise: "A knight climbs a crumbling tower to ring its broken bell.",
    summary: "A pixel-art knight climbs a crumbling tower, floor by floor. Want that?",
    fit: {
      coreLoop: "Run and jump up through the tower's floors to its bell.",
      why: "Running and jumping to a goal is a platformer.",
    },
    family: "platformer",
    world: { setting: "A crumbling stone tower above a misty valley", tone: "quiet, brave" },
    cast: [{ id: "knight", name: "Sir Ashby", role: "the hero", look: "grey armour, red plume" }],
    style: {
      style: "pixel",
      note: "16-colour pixel art",
      why: "the request asks for pixel art",
      palette: ["#1b1b1b", "#4a4a52", "#8a8f99", "#c9a227", "#7a2e2e"],
      lettering: { title: "pixel", body: "pixel" },
      look2d: { outline: 0, highlight: false, eye: "none", fx: "cartoon", pixel: 3 },
    },
    sheet: {
      looks: [],
      themes: [{ id: "stone", what: "grey stone blocks" }],
      backgrounds: [{ id: "dusk", what: "the valley at dusk" }],
      models: [],
      environments: [],
      sounds: [],
      songs: [],
    },
    levels: [
      {
        id: "gate",
        name: "The Gate",
        challenge: 1,
        signature: "slopes",
        setPiece: "a rolling climb",
        twist: "slopes",
        notes: "stone theme",
      },
      {
        id: "stairs",
        name: "The Stairs",
        challenge: 2,
        signature: "crumble",
        setPiece: "a falling bridge",
        twist: "crumbling floors",
        notes: "stone theme",
      },
      {
        id: "bell",
        name: "The Bell",
        challenge: 3,
        signature: "springs",
        setPiece: "a spring climb",
        twist: "springs",
        notes: "stone theme",
      },
    ],
    finale: "The bell rings again.",
    secret: "A hidden room behind the clock.",
    music: ["forest-walk"],
    content: {
      scary: 0,
      violence: 0,
      jumpScares: 0,
      cartoonViolence: 0,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    },
    expect: [],
    ...over,
  };
}
