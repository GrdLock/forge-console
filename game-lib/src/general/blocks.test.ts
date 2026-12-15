/** The general building blocks (session 14b): plain state, timers, boards, bodies, turns and beats. */
import { describe, expect, it } from "vitest";
import * as api from "../api.ts";
import {
  boardFromRows,
  clearRows,
  collapse,
  findMatches,
  fits,
  fullRows,
  makeBoard,
  rotateShape,
  stamp,
  turnWithKicks,
} from "./board.ts";
import { body, move, overlap } from "./body2d.ts";
import { bestMove, type TurnGame } from "./brain.ts";
import { after, due, every, machine, go, stepMachine, entered, tickTimers } from "./clock.ts";
import * as index from "./index.ts";
import * as stateM from "./state.ts";
import * as clockM from "./clock.ts";
import * as boardM from "./board.ts";
import * as body2dM from "./body2d.ts";
import * as body3dM from "./body3d.ts";
import * as moveM from "./move.ts";
import * as brainM from "./brain.ts";
import * as turnsM from "./turns.ts";
import * as wavesM from "./waves.ts";
import * as beatM from "./beat.ts";
import * as scoreM from "./score.ts";
import * as menuM from "./menu.ts";
import * as cameraM from "./camera.ts";
import { chart, judge, songClock, stepSong } from "./beat.ts";
import { bag, nextFromBag, schedule, dueSpawns } from "./waves.ts";
import { checkPlain, copyState, hashState, plainProblem, rand } from "./state.ts";

describe("plain state", () => {
  it("accepts plain data and names what is not", () => {
    expect(plainProblem({ a: [1, 2, { b: "x" }], c: null, d: true })).toBeNull();
    expect(plainProblem({ f: () => 1 })).toMatch(/function/);
    expect(plainProblem({ m: new Map() })).toMatch(/not a plain object/);
    expect(plainProblem({ n: Number.NaN })).toMatch(/finite/);
    expect(plainProblem({ s: "x".repeat(65) })).toMatch(/string/);
    const shared = { v: 1 };
    expect(plainProblem({ a: shared, b: shared })).toMatch(/shared/);
    expect(() => checkPlain({ g: Symbol("x") })).toThrow(/plain data/);
  });

  it("copies deeply and hashes by value, not key order", () => {
    const s = { b: [1, 2], a: { c: 3 } };
    const c = copyState(s);
    c.b.push(4);
    expect(s.b).toEqual([1, 2]);
    expect(hashState({ a: 1, b: 2 })).toBe(hashState({ b: 2, a: 1 }));
    expect(hashState({ a: 1 })).not.toBe(hashState({ a: 2 }));
  });

  it("draws the same random numbers from the same seed, kept in the state", () => {
    const a: { $rng: number } = { $rng: 42 };
    const b = copyState(a);
    const ra = [rand(a), rand(a), rand(a)];
    expect([rand(b), rand(b), rand(b)]).toEqual(ra);
    expect(ra.every((v) => v >= 0 && v < 1)).toBe(true);
  });
});

describe("clock", () => {
  it("runs timers and machines in the state", () => {
    const s = {};
    after(s, "boom", 0.05);
    every(s, "tick", 0.02);
    let booms = 0;
    let ticks = 0;
    for (let i = 0; i < 12; i++) {
      tickTimers(s);
      if (due(s, "boom")) booms++;
      if (due(s, "tick")) ticks++;
    }
    expect(booms).toBe(1);
    expect(ticks).toBeGreaterThanOrEqual(9);
    const m = machine("idle");
    go(m, "run");
    expect(entered(m, "run")).toBe(true);
    stepMachine(m); // the step after the change still reads as entered
    expect(entered(m, "run")).toBe(true);
    stepMachine(m);
    expect(entered(m, "run")).toBe(false);
  });
});

describe("board", () => {
  it("finds a match-three, clears it and lets the column fall", () => {
    const b = boardFromRows(["abca", "abcb", "dbcd"], { a: 1, b: 2, c: 3, d: 4 });
    const groups = findMatches(b, 3);
    expect(groups.map((g) => g.length).sort()).toEqual([3, 3]);
    for (const g of groups) for (const [x, y] of g) b.cells[y * b.w + x] = 0;
    const falls = collapse(b);
    expect(falls.length).toBeGreaterThanOrEqual(0);
    expect(b.cells.slice(0, 4)).toEqual([1, 0, 0, 1]);
  });

  it("clears full rows and keeps what is above", () => {
    const b = boardFromRows(["#..", "###", "#.#"], { "#": 1, ".": 0 });
    expect(fullRows(b)).toEqual([1]);
    clearRows(b, [1]);
    expect(b.cells).toEqual([0, 0, 0, 1, 0, 0, 1, 0, 1]);
  });

  it("turns a piece with wall kicks and stamps it", () => {
    const b = makeBoard(4, 4);
    const bar = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ] as const;
    expect(fits(b, bar, 0, 0)).toBe(true);
    expect(rotateShape(bar, 1)).toHaveLength(4);
    const turned = turnWithKicks(b, bar, 0, 0, 0, 1);
    expect(turned).not.toBeNull();
    stamp(b, bar, 0, 3, 5);
    expect(b.cells.slice(12)).toEqual([5, 5, 5, 5]);
  });
});

describe("bodies", () => {
  it("lands on solid tiles and stops at walls", () => {
    const map = makeBoard(10, 10);
    for (let x = 0; x < 10; x++) map.cells[9 * 10 + x] = 1;
    const b = body(5, 5, 0.8, 0.8);
    for (let i = 0; i < 120; i++) move(b, map, 1 / 60, { gravity: 30 });
    expect(b.ground).toBe(true);
    expect(b.y + b.h / 2).toBeCloseTo(9, 2);
    expect(overlap(body(0, 0, 1, 1), body(0.5, 0.5, 1, 1))).toBe(true);
  });
});

describe("brain", () => {
  it("finds the winning move in a take-away game", () => {
    // take 1 or 2 from a pile; whoever takes the last wins
    const game: TurnGame<{ n: number; me: boolean }, number> = {
      moves: (p) => [1, 2].filter((m) => m <= p.n),
      play: (p, m) => ({ n: p.n - m, me: !p.me }),
      value: (p) => (p.n === 0 ? (p.me ? -100 : 100) : 0),
      over: (p) => p.n === 0,
    };
    expect(bestMove(game, { n: 4, me: true }, 6).move).toBe(1);
  });
});

describe("waves and beats", () => {
  it("spawns on schedule and deals a fair bag", () => {
    const sch = schedule([
      { at: 1, what: "slime" },
      { at: 2, what: "bat", count: 2 },
    ]);
    expect(dueSpawns(sch, 1.5)).toHaveLength(1);
    expect(dueSpawns(sch, 1)).toHaveLength(1);
    expect(dueSpawns(sch, 1)).toHaveLength(1);
    const s = { $rng: 7 };
    const bg = bag(["i", "o", "t"]);
    const seven = Array.from({ length: 3 }, () => nextFromBag(s, bg));
    expect([...seven].sort()).toEqual(["i", "o", "t"]);
  });

  it("judges a note by the song clock", () => {
    const c = songClock(120);
    for (let i = 0; i < 60; i++) stepSong(c);
    const notes = chart([[2, 0]]);
    expect(judge(c, notes, 0)).toBe("perfect");
    expect(judge(c, notes, 0)).toBe("");
  });
});

describe("forge:lib", () => {
  it("offers every building block's exports, frozen", () => {
    for (const name of [
      "plain",
      "clock",
      "board",
      "body2d",
      "body3d",
      "move",
      "brain",
      "turns",
      "waves",
      "beat",
      "score",
      "menu",
      "camera",
    ])
      expect(Object.isFrozen((api as Record<string, unknown>)[name]), name).toBe(true);
    expect(typeof api.defineGame).toBe("function");
    // every value a block file exports is on its object
    const modules: Record<string, Record<string, unknown>> = {
      plain: stateM,
      clock: clockM,
      board: boardM,
      body2d: body2dM,
      body3d: body3dM,
      move: moveM,
      brain: brainM,
      turns: turnsM,
      waves: wavesM,
      beat: beatM,
      score: scoreM,
      menu: menuM,
      camera: cameraM,
    };
    for (const [name, mod] of Object.entries(modules)) {
      const ns = (index as Record<string, Record<string, unknown>>)[name]!;
      for (const key of Object.keys(mod)) expect(ns[key], `${name}.${key}`).toBe(mod[key]);
    }
  });
});
