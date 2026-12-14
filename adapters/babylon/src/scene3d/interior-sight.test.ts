import { describe, expect, it } from "vitest";
import { sightClear } from "./interior-geometry.ts";

// two rooms (cells 2 m) joined by a door at (4, 1), with a solid wall below it
const floor = {
  level: 0,
  w: 9,
  h: 4,
  cells: ["#########", "#...d...#", "#...#...#", "#########"].join(""),
  zones: [],
};
const shut = (): number => 0;
const open = (): number => 1;

describe("interior sight", () => {
  it("sees across one room", () => {
    expect(sightClear(floor, 2, 2.5, 3, 7.5, 5, shut)).toBe(true);
  });

  it("is stopped by a wall", () => {
    expect(sightClear(floor, 2, 3, 5, 13, 5, open)).toBe(false);
  });

  it("is stopped by a shut door and passes an open one", () => {
    expect(sightClear(floor, 2, 3, 3, 13, 3, shut)).toBe(false);
    expect(sightClear(floor, 2, 3, 3, 13, 3, open)).toBe(true);
  });

  it("is stopped by the edge of the floor", () => {
    expect(sightClear(floor, 2, 3, 3, 3, -4, open)).toBe(false);
  });
});
