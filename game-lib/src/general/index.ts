/**
 * The general building blocks as games see them (session 14b): one frozen object per file, so a
 * game writes `board.findMatches(b, 3)` or `clock.after(s, "spawn", 2)`. Plain objects (not module
 * namespaces) so the worker can harden them. Kept in step with the files' exports; a test
 * checks every export is here.
 */
import * as stateModule from "./state.ts";
import * as clockModule from "./clock.ts";
import * as boardModule from "./board.ts";
import * as body2dModule from "./body2d.ts";
import * as body3dModule from "./body3d.ts";
import * as moveModule from "./move.ts";
import * as brainModule from "./brain.ts";
import * as turnsModule from "./turns.ts";
import * as wavesModule from "./waves.ts";
import * as beatModule from "./beat.ts";
import * as scoreModule from "./score.ts";
import * as menuModule from "./menu.ts";
import * as cameraModule from "./camera.ts";

/** state.ts: plain-data checks, copies, hashes and the seeded random numbers. */
export const plain = Object.freeze({
  MAX_STATE_VALUES: stateModule.MAX_STATE_VALUES,
  MAX_STATE_STRING: stateModule.MAX_STATE_STRING,
  MAX_STATE_DEPTH: stateModule.MAX_STATE_DEPTH,
  plainProblem: stateModule.plainProblem,
  checkPlain: stateModule.checkPlain,
  copyState: stateModule.copyState,
  hashState: stateModule.hashState,
  rand: stateModule.rand,
  randInt: stateModule.randInt,
  pick: stateModule.pick,
  shuffle: stateModule.shuffle,
  weighted: stateModule.weighted,
});

/** clock.ts */
export const clock = Object.freeze({
  STEP_SECONDS: clockModule.STEP_SECONDS,
  after: clockModule.after,
  every: clockModule.every,
  stopTimer: clockModule.stopTimer,
  due: clockModule.due,
  left: clockModule.left,
  running: clockModule.running,
  tickTimers: clockModule.tickTimers,
  EASINGS: clockModule.EASINGS,
  tween: clockModule.tween,
  stepTween: clockModule.stepTween,
  tweenValue: clockModule.tweenValue,
  tweenDone: clockModule.tweenDone,
  machine: clockModule.machine,
  go: clockModule.go,
  stepMachine: clockModule.stepMachine,
  is: clockModule.is,
  entered: clockModule.entered,
  elapsed: clockModule.elapsed,
});

/** board.ts */
export const board = Object.freeze({
  MAX_BOARD_CELLS: boardModule.MAX_BOARD_CELLS,
  makeBoard: boardModule.makeBoard,
  boardFromRows: boardModule.boardFromRows,
  inside: boardModule.inside,
  cell: boardModule.cell,
  setCell: boardModule.setCell,
  fillBoard: boardModule.fillBoard,
  copyBoard: boardModule.copyBoard,
  swapCells: boardModule.swapCells,
  DIRS4: boardModule.DIRS4,
  DIRS8: boardModule.DIRS8,
  neighbours: boardModule.neighbours,
  findRuns: boardModule.findRuns,
  findMatches: boardModule.findMatches,
  collapse: boardModule.collapse,
  refill: boardModule.refill,
  fullRows: boardModule.fullRows,
  clearRows: boardModule.clearRows,
  rotateShape: boardModule.rotateShape,
  fits: boardModule.fits,
  turnWithKicks: boardModule.turnWithKicks,
  stamp: boardModule.stamp,
  dropDistance: boardModule.dropDistance,
  region: boardModule.region,
  countCells: boardModule.countCells,
  columnHeights: boardModule.columnHeights,
  holes: boardModule.holes,
});

/** body2d.ts */
export const body2d = Object.freeze({
  body: body2dModule.body,
  move: body2dModule.move,
  overlap: body2dModule.overlap,
  touching: body2dModule.touching,
  distance: body2dModule.distance,
  separate: body2dModule.separate,
  bounceCircles: body2dModule.bounceCircles,
  keepInside: body2dModule.keepInside,
  friction: body2dModule.friction,
  query: body2dModule.query,
  nearest: body2dModule.nearest,
});

/** body3d.ts */
export const body3d = Object.freeze({
  walker: body3dModule.walker,
  ball: body3dModule.ball,
  topAt: body3dModule.topAt,
  surfaceBelow: body3dModule.surfaceBelow,
  moveWalker: body3dModule.moveWalker,
  moveBall: body3dModule.moveBall,
  raycast: body3dModule.raycast,
  canSee: body3dModule.canSee,
  touching3d: body3dModule.touching3d,
  wallsFromRows: body3dModule.wallsFromRows,
  cellCentre: body3dModule.cellCentre,
  cellAt: body3dModule.cellAt,
});

/** move.ts */
export const move = Object.freeze({
  path: moveModule.path,
  walker: moveModule.walker,
  walk: moveModule.walk,
  routeLength: moveModule.routeLength,
  seek: moveModule.seek,
  flee: moveModule.flee,
  turnToward: moveModule.turnToward,
  angleTo: moveModule.angleTo,
  dirOf: moveModule.dirOf,
  furthest: moveModule.furthest,
});

/** brain.ts */
export const brain = Object.freeze({
  choose: brainModule.choose,
  bestMove: brainModule.bestMove,
});

/** turns.ts */
export const turns = Object.freeze({
  makeCards: turnsModule.makeCards,
  draw: turnsModule.draw,
  playCard: turnsModule.playCard,
  discardHand: turnsModule.discardHand,
  roll: turnsModule.roll,
  turns: turnsModule.turns,
  nextTurn: turnsModule.nextTurn,
  actionQueue: turnsModule.actionQueue,
  queueAction: turnsModule.queueAction,
  currentAction: turnsModule.currentAction,
  stepQueue: turnsModule.stepQueue,
});

/** waves.ts */
export const waves = Object.freeze({
  schedule: wavesModule.schedule,
  dueSpawns: wavesModule.dueSpawns,
  scheduleDone: wavesModule.scheduleDone,
  ramp: wavesModule.ramp,
  bag: wavesModule.bag,
  nextFromBag: wavesModule.nextFromBag,
  peekBag: wavesModule.peekBag,
});

/** beat.ts */
export const beat = Object.freeze({
  songClock: beatModule.songClock,
  stepSong: beatModule.stepSong,
  beatOf: beatModule.beatOf,
  timeOfBeat: beatModule.timeOfBeat,
  onBeat: beatModule.onBeat,
  chart: beatModule.chart,
  WINDOWS: beatModule.WINDOWS,
  judge: beatModule.judge,
  missPassed: beatModule.missPassed,
  upcoming: beatModule.upcoming,
  nextNote: beatModule.nextNote,
});

/** score.ts */
export const score = Object.freeze({
  combo: scoreModule.combo,
  hit: scoreModule.hit,
  breakCombo: scoreModule.breakCombo,
  stepCombo: scoreModule.stepCombo,
  multiplier: scoreModule.multiplier,
  stars: scoreModule.stars,
});

/** menu.ts */
export const menu = Object.freeze({
  menu: menuModule.menu,
  moveMenu: menuModule.moveMenu,
  choosable: menuModule.choosable,
});

/** camera.ts */
export const camera = Object.freeze({
  camera2d: cameraModule.camera2d,
  follow: cameraModule.follow,
  clampCamera: cameraModule.clampCamera,
  fitZoom: cameraModule.fitZoom,
  chase: cameraModule.chase,
  firstPerson: cameraModule.firstPerson,
  orbit: cameraModule.orbit,
  topDown: cameraModule.topDown,
  blendCamera: cameraModule.blendCamera,
});

export type { Plain, PlainObject } from "./state.ts";
export type { TimerTable, Tween, Machine } from "./clock.ts";
export type { Board, Fall, PieceShape } from "./board.ts";
export type { Body, MoveOptions } from "./body2d.ts";
export type { Body3D, Move3DOptions, RayHit, Solid, WallOptions } from "./body3d.ts";
export type { Walker } from "./move.ts";
export type { TurnGame, SearchResult } from "./brain.ts";
export type { Cards, Turns, ActionQueue } from "./turns.ts";
export type { ScheduleEntry, Schedule, Bag } from "./waves.ts";
export type { SongClock, Note, Windows } from "./beat.ts";
export type { Combo } from "./score.ts";
export type { Menu, MenuInput } from "./menu.ts";
export type { Camera2D, Camera3D } from "./camera.ts";
