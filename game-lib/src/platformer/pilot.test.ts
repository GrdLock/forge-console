import { describe, expect, it } from "vitest";
import { DEFAULT_TUNING, type LevelData } from "./data.ts";
import { createPilot } from "./pilot.ts";
import { createSim } from "./sim.ts";

const level = (rows: string[], extra: Partial<LevelData> = {}): LevelData =>
  ({ title: "t", theme: "a", background: "b", rows, ...extra }) as LevelData;

function play(rows: string[], extra: Partial<LevelData> = {}, maxSeconds = 90) {
  const sim = createSim(level(rows, extra), {
    tuning: DEFAULT_TUNING,
    assist: { invulnerable: true },
    helper: false,
    oldLanterns: 0,
    seed: 1,
  });
  const pilot = createPilot(sim);
  let frames = 0;
  const t0 = Date.now();
  while (sim.state.outcome === "playing" && frames < maxSeconds * 60) {
    sim.step(pilot.pad());
    frames++;
  }
  return { sim, seconds: frames / 60, ms: Date.now() - t0 };
}

describe("the platformer pilot", () => {
  it("crosses gaps", () => {
    const { sim } = play([
      "                                  ",
      "                                  ",
      "                                  ",
      "                                  ",
      "                                  ",
      "  P                             G ",
      "#####   ####   #####   ##########",
      "#####   ####   #####   ##########",
    ]);
    expect(sim.state.outcome).toBe("won");
  });

  it("climbs stairs of platforms", () => {
    const { sim } = play([
      "                                  ",
      "                              G   ",
      "                           ====   ",
      "                                  ",
      "                    ====          ",
      "                                  ",
      "          ====                    ",
      "                                  ",
      "  P                               ",
      "##################################",
    ]);
    expect(sim.state.outcome).toBe("won");
  });

  it("gets past a wall by jumping and uses a spring", () => {
    const { sim } = play([
      "                         ",
      "                         ",
      "                         ",
      "                         ",
      "                         ",
      "              #          ",
      "              #          ",
      "              #        G ",
      "  P      S    #   ########",
      "##########    ###########",
      "##########    ###########",
    ]);
    expect(sim.state.outcome).toBe("won");
  });
});
