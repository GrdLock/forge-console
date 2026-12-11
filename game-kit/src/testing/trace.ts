/**
 * A fixed, repeatable play of a recipe on the fake world, reduced to a short fingerprint.
 * Used to prove that a change to the runtime (or a format migration) leaves old games
 * playing exactly as before: same commands, same events, same end state.
 */
import { type GameInput, makeInput } from "../input.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { GameSession } from "../runtime/engine.ts";
import { createFakeWorld, play } from "./fake-world.ts";

export interface Trace {
  readonly frames: number;
  /** FNV-1a hash of every frame's commands, events and outcome. */
  readonly hash: string;
  readonly outcome: string;
  readonly score: number;
  readonly events: number;
}

/** 32-bit FNV-1a, as hex. Enough to notice any change; not for security. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Run, jump, turn and attack in a fixed pattern. */
const scriptedInput = (frame: number): GameInput => {
  const phase = Math.floor(frame / 60) % 4;
  const stick = [
    { x: 0, y: 1 },
    { x: 1, y: 0.5 },
    { x: -0.7, y: 0.7 },
    { x: 0, y: -1 },
  ][phase]!;
  return makeInput({
    stick,
    a: frame % 45 < 8,
    b: frame % 70 === 0,
    x: frame % 90 === 30,
    l: phase === 2 && frame % 20 < 5,
  });
};

/**
 * Play 600 scripted frames, then stand on every entity and zone in turn (stomping
 * enemies), so pickups, rules and goals all fire. Stops early when the game ends.
 */
export function traceSession(session: GameSession): Trace {
  const world = createFakeWorld(session.game);
  let text = "";
  let frames = 0;
  let events = 0;
  const record = (results: ReturnType<typeof play>) => {
    for (const r of results) {
      text = fnv1a(text + JSON.stringify(r));
      frames++;
      events += r.events.length;
    }
  };
  record(play(session, world, 600, scriptedInput));
  const spots: Vec3[] = [
    ...session.game.entities.flatMap((e) => (e.position ? [e.position] : [])),
    ...session.game.level.filter((o) => o.role === "zone").map((o) => o.position),
  ];
  for (let round = 0; round < 3; round++)
    for (const p of spots) {
      if (session.snapshot().outcome !== "running") break;
      world.place([p[0], p[1] + 0.5, p[2]]);
      record(play(session, world, 20, (f) => makeInput({ b: f === 0 })));
    }
  const snap = session.snapshot();
  return { frames, hash: text, outcome: snap.outcome, score: snap.score, events };
}
