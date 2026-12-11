/**
 * The simulation, in a worker: no DOM, no page, no engine. SES `lockdown()` hardens the
 * built-ins before the game loads (safety layer 2; compartments come in session 11). The page
 * sends the pad each frame; the worker runs fixed 1/60 s steps and sends back a scene.
 */
import "ses";

lockdown({ errorTaming: "unsafe", consoleTaming: "unsafe", overrideTaming: "severe" });

const { createDogRaceGame, NO_BUTTONS, STEP } = await import("../src/index.ts");
type PadState = import("../src/index.ts").PadState;

interface InputMessage {
  readonly type: "input";
  readonly seq: number;
  readonly pad: PadState;
}

const scope = self as unknown as {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent<InputMessage>) => void) | null;
};

const game = createDogRaceGame();
game.start("meadow", { seed: Math.floor(Math.random() * 1e6) });
let race = game.race;
let last = performance.now();
let carry = 0;
let pad: PadState = NO_BUTTONS;
let steps = 0;
let total = 0;
let max = 0;

const sendTrack = () =>
  scope.postMessage({
    type: "track",
    shape: game.shape(),
    hardened: Object.isFrozen(Array.prototype),
  });
sendTrack();

scope.onmessage = (event) => {
  const message = event.data;
  if (message?.type !== "input") return;
  pad = message.pad;
  const now = performance.now();
  carry = Math.min(carry + (now - last) / 1000, 0.1);
  last = now;
  while (carry >= STEP) {
    const t0 = performance.now();
    game.step(pad);
    const ms = performance.now() - t0;
    steps++;
    total += ms;
    max = Math.max(max, ms);
    carry -= STEP;
  }
  if (game.race !== race) {
    race = game.race;
    sendTrack();
  }
  scope.postMessage({
    type: "scene",
    seq: message.seq,
    scene: game.scene(),
    stepMs: { mean: steps ? total / steps : 0, max },
  });
};
