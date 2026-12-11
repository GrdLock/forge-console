/**
 * The fixed benchmark requests. The 20 core requests are the Phase 1 gate: at least 16 must
 * come out playable. The 5 stretch requests ask for advanced games and are tracked over time,
 * not gated. Never change a request's words once results exist for it: add a new id instead,
 * so runs stay comparable.
 */
import * as c from "./checks.ts";
import type { Check } from "./checks.ts";

export type Tier = "core" | "stretch";

export interface BenchmarkRequest {
  readonly id: string;
  readonly tier: Tier;
  readonly mode: "kid" | "adult";
  /** What the player says. */
  readonly request: string;
  /** Core: does the game fit the request? Stretch: which advanced features it has. */
  readonly checks: readonly Check[];
}

const core = (
  id: string,
  mode: "kid" | "adult",
  request: string,
  checks: Check[],
): BenchmarkRequest => ({ id, tier: "core", mode, request, checks });
const stretch = (id: string, request: string, checks: Check[]): BenchmarkRequest => ({
  id,
  tier: "stretch",
  mode: "adult",
  request,
  checks,
});

const platformer = c.controller("player.platformer");
const topdown = c.controller("player.topdown");
const kart = c.controller("player.kart");

export const REQUESTS: readonly BenchmarkRequest[] = [
  // 3D platformers
  core("cat-fish", "kid", "Make a cat platformer where I jump on clouds and collect fish", [
    platformer,
    c.playerModel("cat"),
    c.pickups(3),
  ]),
  core(
    "star-climb",
    "kid",
    "A hero climbs floating platforms to grab stars and reach a flag at the top",
    [platformer, c.pickups(3, "star"), c.goal("goal.reach")],
  ),
  core("slime-stomp", "kid", "A game where you stomp on 5 slimes to win", [
    platformer,
    c.goal("goal.defeat"),
    c.enemies(5),
  ]),
  core(
    "lava-run",
    "adult",
    "A tricky platformer with lava you must not touch and moving platforms",
    [
      platformer,
      c.objectsAtLeast(1, "hazards", (o) => o.role === "hazard"),
      c.objectsAtLeast(1, "moving platforms", (o) => o.motion !== undefined),
    ],
  ),
  core("gem-timer", "kid", "Collect 10 gems before the timer runs out", [
    c.goal("goal.collect"),
    c.timeLimit(),
    c.pickups(10),
  ]),
  core("double-jump", "kid", "A jumping game with double jump and really high platforms", [
    platformer,
    c.doubleJump(),
  ]),
  core("side-scroller", "kid", "A 2D side-scrolling platformer like an old-school game", [
    platformer,
    c.camera("camera.side"),
  ]),
  // Top-down adventures
  core("key-gate", "kid", "Find three keys to open a gate and escape the garden", [
    topdown,
    c.pickups(3, "key"),
    c.ruleAction("despawn"),
  ]),
  core("shell-beach", "kid", "Walk around a beach, collect seashells and avoid the crabs", [
    topdown,
    c.pickups(3, "seashell"),
    c.enemies(1),
  ]),
  core("slime-survive", "adult", "Survive for 60 seconds while slimes chase you", [
    c.goal("goal.survive"),
    c.enemies(2, (e) => e.behaviour === "chase", "chasing enemies"),
  ]),
  core("forest-gem", "kid", "Explore a forest full of pine trees and find the red gem", [
    topdown,
    c.objectsAtLeast(3, "pine trees", (o) => o.model === "lib:pine-tree"),
    c.pickups(1, "gem-red"),
  ]),
  core("guard-sneak", "adult", "Sneak past the guards to reach the exit", [
    c.goal("goal.reach"),
    c.enemies(2),
  ]),
  core("beetle-bop", "kid", "Bop all the beetles with your attack button", [
    c.goal("goal.defeat"),
    c.enemies(2, (e) => e.defeatBy === "attack", "enemies defeated by attack"),
  ]),
  core("hedge-maze", "kid", "A small maze you walk through to find the way out", [
    topdown,
    c.goal("goal.reach"),
    c.objectsAtLeast(8, "walls", (o) => (o.role ?? "solid") === "solid"),
  ]),
  // Kart racers
  core("beach-race", "kid", "A kart race around a beach with palm trees", [
    kart,
    c.goal("goal.race"),
    c.objectsAtLeast(2, "palm trees", (o) => o.model === "lib:palm-tree"),
  ]),
  core("five-laps", "adult", "A fast kart race with 5 laps and boost pads", [
    kart,
    c.laps(5),
    c.atLeast(1, "boost pickups", (e) => e.part === "pickup.boost"),
  ]),
  core("time-trial", "kid", "A kart time trial: finish 2 laps in under 2 minutes", [
    kart,
    c.laps(2),
    c.timeLimit(120),
  ]),
  core("snow-race", "kid", "Race karts on a snowy track", [
    kart,
    c.goal("goal.race"),
    c.material("snow"),
  ]),
  core("ramp-track", "adult", "A kart track with ramps to drive over", [
    kart,
    c.objectsAtLeast(1, "ramps", (o) => o.shape === "ramp"),
  ]),
  core("star-drive", "kid", "Drive a kart around and collect all the stars", [
    kart,
    c.goal("goal.collect"),
    c.pickups(3, "star"),
  ]),

  // Stretch: advanced games, tracked over time
  stretch("key-dungeon", "A dungeon crawler with keys, locked doors and a boss at the end", [
    c.opensSomething(),
    c.boss(),
    c.pickups(2, "key"),
    c.variables(),
  ]),
  stretch("shop-levels", "A 3-level platformer with a shop between levels where you spend coins", [
    c.levels(3),
    c.levelChange(),
    c.menus(),
    c.variables(),
  ]),
  stretch("switch-order", "Press three switches in the right order to open the vault", [
    c.objectsAtLeast(3, "switch zones", (o) => o.role === "zone"),
    c.variables(),
    c.conditions(),
    c.opensSomething(),
  ]),
  stretch("best-score", "A game with a title screen that remembers my best score", [
    c.menus(),
    c.menuAtStart(),
    c.saveData(),
  ]),
  stretch("island-hunt", "A treasure hunt across three islands; each island unlocks the next", [
    c.levels(3),
    c.levelChange(),
    c.variables(),
  ]),
];

export const coreRequests = () => REQUESTS.filter((r) => r.tier === "core");
export const stretchRequests = () => REQUESTS.filter((r) => r.tier === "stretch");
