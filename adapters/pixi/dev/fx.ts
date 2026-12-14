/**
 * The effects page: every effect name in the cartoon look (left) and the period look (right),
 * run forward to `?at=` seconds (default 0.15) and frozen, so a contact sheet shows them all.
 */
import "pixi.js/unsafe-eval";
import { Application, Container, Text } from "pixi.js";
import { EFFECT_NAMES, type EffectName } from "@forge/game-lib";
import { Effects } from "../src/effects.ts";
import { TILE_PX } from "../src/looks.ts";

const at = Number(new URLSearchParams(location.search).get("at") ?? "0.15");
const names = EFFECT_NAMES.filter((n) => n !== "rain" && n !== "snow");
const cols = 6;
const cell = 200;
const rows = Math.ceil(names.length / cols);
const app = new Application();
await app.init({ width: cols * cell * 2 + 20, height: rows * cell, background: 0x2f3a33 });
document.body.appendChild(app.canvas);

for (const [side, mode] of [
  [0, "cartoon"],
  [1, "period"],
] as const) {
  const fx = new Effects(mode, app.renderer);
  const box = new Container();
  box.x = side * (cols * cell + 20);
  box.addChild(fx.root);
  app.stage.addChild(box);
  names.forEach((name: EffectName, i) => {
    const cx = (i % cols) * cell + cell / 2;
    const cy = Math.floor(i / cols) * cell + cell / 2;
    fx.spawn({ name, x: cx / TILE_PX, y: cy / TILE_PX });
    const label = new Text({ text: name, style: { fill: "#dfe6dc", fontSize: 13 } });
    label.position.set(cx - cell / 2 + 6, cy - cell / 2 + 4);
    box.addChild(label);
  });
  for (let t = 0; t < at; t += 1 / 60) fx.update(1 / 60);
}
(globalThis as { fxReady?: boolean }).fxReady = true;
