/**
 * Small particle effects (dust, sparkles, pops, confetti, splashes...). One graphics object is
 * redrawn each frame for every live particle, so a few hundred of them cost almost nothing.
 */
import { Container, Graphics, type Renderer, Sprite, type Texture } from "pixi.js";
import type { SceneEffect } from "@forge/game-lib";
import { TILE_PX } from "./looks.ts";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  age: number;
  size: number;
  color: string;
  shape: "circle" | "star" | "square" | "ring" | "puff" | "gear" | "line";
  spin: number;
  rot: number;
  /** How far a ring or a puff grows over its life, in pixels. */
  grow: number;
  /** A ring's line width at the start. */
  width: number;
  /** Period smoke and fire: soft layered circles with no shadow, highlight or outline. */
  soft?: boolean;
}

const MAX = 600;
const CONFETTI = ["#ff6b8b", "#ffd23f", "#4cc9f0", "#7bd88f", "#b388ff", "#ff9f43"];

/** The baked soft disc's radius in pixels. */
const BLOB = 64;

/** Smoke and fire have no edge: thin layers that build up toward the middle. */
function softBlob(
  g: Graphics,
  x: number,
  y: number,
  r: number,
  color: string,
  a: number,
  layers?: number,
): void {
  // more layers on a big one, so its steps stay too small to see
  const n = layers ?? Math.max(5, Math.min(16, Math.round(r / 6)));
  for (let i = 0; i < n; i++) g.circle(x, y, r * (1 - (i / n) * 0.7)).fill({ color, alpha: a / n });
}

/** A deterministic-looking but local random: effects never affect the game. */
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

/** Which way effects are drawn (`style.json`'s `fx`). */
export type EffectsMode = "cartoon" | "period";

const SMOKE = ["#3a3632", "#4a4540", "#2c2926", "#5a544c"];
const FIRE = ["#ffb347", "#ff8a2a", "#e8561e", "#ffd27a"];

export class Effects {
  readonly root = new Container();
  private readonly g = new Graphics();
  private particles: Particle[] = [];

  /** Period smoke and fire as sprites of one baked soft disc (far cheaper than layered circles). */
  private readonly soft = new Container();
  private readonly pool: Sprite[] = [];
  private blob: Texture | null = null;

  constructor(
    private readonly mode: EffectsMode = "cartoon",
    renderer?: Renderer,
  ) {
    if (mode === "period" && renderer) {
      const disc = new Graphics();
      softBlob(disc, BLOB, BLOB, BLOB, "#ffffff", 1, 24);
      this.blob = renderer.generateTexture({ target: disc, resolution: 1, antialias: true });
      disc.destroy();
      this.root.addChild(this.soft);
    }
    this.root.addChild(this.g);
  }

  spawn(e: SceneEffect): void {
    const x = e.x * TILE_PX;
    const y = e.y * TILE_PX;
    const add = (p: Partial<Particle>) => {
      if (this.particles.length >= MAX) return;
      this.particles.push({
        ...(this.mode === "period" ? { soft: true } : {}),
        x,
        y,
        vx: 0,
        vy: 0,
        g: 0,
        life: 0.5,
        age: 0,
        size: 4,
        color: "#ffffff",
        shape: "circle",
        spin: 0,
        rot: 0,
        grow: 38,
        width: 4,
        ...p,
      });
    };
    if (this.mode === "period" && this.period(e, x, y, add)) return;
    switch (e.name) {
      case "dust":
        for (let i = 0; i < 5; i++)
          add({
            vx: rnd(-60, 60),
            vy: rnd(-40, -5),
            g: 20,
            life: rnd(0.3, 0.55),
            size: rnd(3, 6),
            color: e.color ?? "#e8dcc8",
          });
        break;
      case "puff":
        for (let i = 0; i < 8; i++)
          add({
            vx: rnd(-90, 90),
            vy: rnd(-90, 30),
            g: 40,
            life: rnd(0.3, 0.6),
            size: rnd(5, 10),
            color: e.color ?? "#ffffff",
          });
        break;
      case "sparkle":
        for (let i = 0; i < 9; i++) {
          const a = rnd(0, Math.PI * 2);
          const v = rnd(60, 190);
          add({
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v - 40,
            g: 120,
            life: rnd(0.45, 0.9),
            size: rnd(5, 9),
            color: e.color ?? "#ffe27a",
            shape: "star",
            spin: rnd(-6, 6),
          });
        }
        break;
      case "pop":
        add({ life: 0.28, size: 8, color: e.color ?? "#ffffff", shape: "ring", g: 0 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          add({
            vx: Math.cos(a) * 150,
            vy: Math.sin(a) * 150,
            life: 0.3,
            size: rnd(3, 5),
            color: e.color ?? "#ffffff",
          });
        }
        break;
      case "confetti":
        for (let i = 0; i < 26; i++) {
          add({
            x: x + rnd(-30, 30),
            vx: rnd(-170, 170),
            vy: rnd(-420, -150),
            g: 520,
            life: rnd(1.1, 1.9),
            size: rnd(5, 9),
            color: e.color ?? CONFETTI[i % CONFETTI.length]!,
            shape: "square",
            spin: rnd(-10, 10),
            rot: rnd(0, 6),
          });
        }
        break;
      case "splash":
        for (let i = 0; i < 14; i++)
          add({
            vx: rnd(-130, 130),
            vy: rnd(-330, -120),
            g: 760,
            life: rnd(0.4, 0.75),
            size: rnd(3, 6),
            color: e.color ?? "#bfeaff",
          });
        break;
      case "drip":
        add({ vy: 40, g: 700, life: 0.5, size: 4, color: e.color ?? "#8fd3ff" });
        break;
      case "flash":
        add({ life: 0.22, size: 60, color: e.color ?? "#ffffff", shape: "ring" });
        break;
      case "leaves":
        for (let i = 0; i < 7; i++)
          add({
            vx: rnd(-110, 110),
            vy: rnd(-150, -30),
            g: 260,
            life: rnd(0.5, 0.95),
            size: rnd(4, 7),
            color: e.color ?? (i % 2 ? "#66cc78" : "#3fae55"),
            shape: "square",
            spin: rnd(-9, 9),
            rot: rnd(0, 6),
          });
        break;
      case "ripple":
        add({ life: 0.7, size: 6, color: e.color ?? "#e8f8ff", shape: "ring" });
        add({ life: 0.9, size: 2, color: e.color ?? "#e8f8ff", shape: "ring" });
        break;
      case "gust":
        for (let i = 0; i < 10; i++)
          add({
            x: x + rnd(-30, 30),
            y: y + rnd(-26, 26),
            vx: rnd(-200, 200),
            vy: rnd(-60, 60),
            life: rnd(0.3, 0.6),
            size: rnd(3, 5),
            color: e.color ?? "#eefaff",
          });
        break;
      case "boom":
      case "boom-big": {
        // a cartoon blast: a bright flash, round puffs that swell and fade, sparks flying out
        const big = e.name === "boom-big";
        const k = big ? 2.2 : 1;
        add({ life: 0.16, size: 26 * k, color: "#fffbe8", shape: "circle" });
        add({
          life: 0.35,
          size: 10 * k,
          grow: 70 * k,
          width: 6 * k,
          color: "#fff2b0",
          shape: "ring",
        });
        const fire = ["#ffd23f", "#ff9f43", "#ff6b4a", "#fff3b0"];
        for (let i = 0; i < (big ? 14 : 7); i++) {
          const a = rnd(0, Math.PI * 2);
          const v = rnd(20, 90) * k;
          add({
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v,
            life: rnd(0.35, 0.6) * (big ? 1.4 : 1),
            size: rnd(9, 15) * k,
            grow: rnd(6, 16) * k,
            color: e.color ?? fire[i % fire.length]!,
            shape: "puff",
          });
        }
        for (let i = 0; i < (big ? 18 : 9); i++) {
          const a = rnd(0, Math.PI * 2);
          const v = rnd(180, 360) * (big ? 1.3 : 1);
          add({
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v,
            life: rnd(0.25, 0.45),
            size: rnd(2.5, 4),
            color: "#ffffff",
            shape: "circle",
          });
        }
        if (big)
          for (let i = 0; i < 8; i++)
            add({
              x: x + rnd(-40, 40),
              y: y + rnd(-40, 40),
              vy: rnd(-40, -10),
              life: rnd(0.9, 1.4),
              size: rnd(12, 20),
              grow: 18,
              color: "#9a92a8",
              shape: "puff",
            });
        break;
      }
      case "spark":
        add({ life: 0.12, size: 9, color: e.color ?? "#ffffff", shape: "star", spin: 8 });
        for (let i = 0; i < 4; i++) {
          const a = rnd(0, Math.PI * 2);
          add({
            vx: Math.cos(a) * rnd(120, 220),
            vy: Math.sin(a) * rnd(120, 220),
            life: rnd(0.12, 0.22),
            size: rnd(1.5, 2.8),
            color: e.color ?? "#fff6c0",
          });
        }
        break;
      case "shock":
        add({
          life: 0.7,
          size: 20,
          grow: 900,
          width: 18,
          color: e.color ?? "#ffffff",
          shape: "ring",
        });
        add({
          life: 0.55,
          size: 10,
          grow: 620,
          width: 10,
          color: e.color ?? "#ffe9a8",
          shape: "ring",
        });
        add({ life: 0.3, size: 200, color: "#ffffff", shape: "circle" });
        break;
      case "gears":
        // springs and gears tumbling out: what a wind-up toy is made of
        for (let i = 0; i < 6; i++)
          add({
            vx: rnd(-160, 160),
            vy: rnd(-200, 40),
            g: 380,
            life: rnd(0.6, 1.0),
            size: rnd(5, 9),
            color: e.color ?? (i % 2 ? "#c9ced8" : "#e8b64a"),
            shape: i % 3 === 2 ? "square" : "gear",
            spin: rnd(-12, 12),
            rot: rnd(0, 6),
          });
        break;
      case "smoke":
        add({
          x: x + rnd(-6, 6),
          vx: rnd(-15, 15),
          vy: rnd(30, 60),
          life: rnd(0.6, 1.0),
          size: rnd(6, 10),
          grow: 14,
          color: e.color ?? "#7a7288",
          shape: "puff",
        });
        break;
      case "streak":
        for (let i = 0; i < 3; i++)
          add({
            x: x + rnd(-300, 300),
            y: y + rnd(-200, 200),
            vy: 1400,
            life: rnd(0.18, 0.3),
            size: rnd(30, 60),
            color: e.color ?? "#ffffff",
            shape: "line",
          });
        break;
      // session 13d: period air combat. Dark bursts, falling pieces, a trail, a column of sea
      // water and a parachute. No fire: a hit shows as smoke and pieces.
      case "flak":
        add({ life: 0.9, size: 10, grow: 26, color: e.color ?? "#2a2724", shape: "puff" });
        for (let i = 0; i < 5; i++)
          add({
            x: x + rnd(-10, 10),
            y: y + rnd(-10, 10),
            vx: rnd(-20, 20),
            vy: rnd(-20, 20),
            life: rnd(0.6, 1.1),
            size: rnd(5, 9),
            grow: 16,
            color: e.color ?? "#3b3631",
            shape: "puff",
          });
        add({ life: 0.08, size: 10, color: "#f3e3b8", g: 0 });
        break;
      case "debris":
        for (let i = 0; i < 10; i++) {
          const a = rnd(0, Math.PI * 2);
          const v = rnd(50, 170);
          add({
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v,
            g: 60,
            life: rnd(0.5, 1.0),
            size: rnd(2, 5),
            color: e.color ?? "#4a4640",
            shape: "square",
            spin: rnd(-9, 9),
          });
        }
        break;
      case "smoke-trail":
        add({
          x: x + rnd(-3, 3),
          y: y + rnd(-3, 3),
          vx: rnd(-8, 8),
          vy: rnd(10, 30),
          life: rnd(0.8, 1.3),
          size: rnd(4, 7),
          grow: 20,
          color: e.color ?? "#55504a",
          shape: "puff",
        });
        break;
      case "water-column":
        if (this.mode === "cartoon")
          add({ life: 0.6, size: 10, grow: 30, color: "#ffffff", shape: "ring", width: 3 });
        for (let i = 0; i < 14; i++)
          add({
            x: x + rnd(-8, 8),
            vx: rnd(-25, 25),
            vy: rnd(-260, -120),
            g: 420,
            life: rnd(0.6, 1.0),
            size: rnd(4, 8),
            grow: 10,
            color: e.color ?? "#e9f1f2",
            shape: "puff",
          });
        break;
      case "chute":
        // a canopy drifting down, drawn as a pale dome over a small dark dot
        add({
          vy: 18,
          vx: rnd(-6, 6),
          life: 2.4,
          size: 9,
          grow: 0,
          color: e.color ?? "#e8e2cf",
          shape: "puff",
          soft: false,
        });
        add({ y: y + 12, vy: 18, life: 2.4, size: 2.5, color: "#2e2a24" });
        break;
      case "rain":
      case "snow":
        break; // weather belongs to the backdrop
    }
  }

  /**
   * The period look of the effects whose old look is a cartoon (true when drawn here). Fire is a
   * short hot core that goes to oily smoke; pieces fall; nothing has a ring, a star or a gear.
   */
  private period(
    e: SceneEffect,
    x: number,
    y: number,
    add: (p: Partial<Particle>) => void,
  ): boolean {
    const smoke = (n: number, k: number, life: number) => {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2);
        const v = rnd(8, 40) * k;
        add({
          x: x + Math.cos(a) * rnd(0, 8) * k,
          y: y + Math.sin(a) * rnd(0, 8) * k,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v + rnd(10, 30),
          life: rnd(0.8, 1.2) * life,
          size: rnd(7, 11) * k,
          grow: rnd(14, 24) * k,
          color: SMOKE[i % SMOKE.length]!,
          shape: "puff",
        });
      }
    };
    const fire = (n: number, k: number) => {
      add({ life: 0.12, size: 20 * k, color: "#fff1c8", shape: "circle" });
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2);
        const v = rnd(15, 60) * k;
        add({
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          life: rnd(0.25, 0.45),
          size: rnd(8, 13) * k,
          grow: rnd(4, 12) * k,
          color: FIRE[i % FIRE.length]!,
          shape: "puff",
        });
      }
    };
    const embers = (n: number, speed: number) => {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2);
        const v = rnd(0.5, 1) * speed;
        add({
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          g: 120,
          life: rnd(0.3, 0.7),
          size: rnd(1.2, 2.2),
          color: i % 2 ? "#ffc060" : "#ff7a2a",
        });
      }
    };
    const pieces = (n: number, speed: number) => {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2);
        const v = rnd(0.4, 1) * speed;
        add({
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          g: 90,
          life: rnd(0.5, 0.9),
          size: rnd(2, 4.5),
          color: i % 3 ? "#3e3b36" : "#6a665e",
          shape: "square",
          spin: rnd(-10, 10),
        });
      }
    };
    switch (e.name) {
      case "boom":
        // a burst of fuel going up over black smoke, with embers and pieces thrown out
        smoke(6, 1, 1);
        fire(8, 1.3);
        embers(8, 170);
        pieces(5, 140);
        return true;
      case "boom-big":
        smoke(14, 1.9, 1.5);
        fire(16, 2.4);
        embers(18, 270);
        pieces(12, 220);
        return true;
      case "spark":
        // a hit: a small hot strike, a fleck or two and a wisp of smoke
        add({ life: 0.07, size: 5, color: e.color ?? "#ffe2a0", shape: "circle" });
        embers(3, 140);
        add({
          vx: rnd(-8, 8),
          vy: rnd(15, 30),
          life: rnd(0.4, 0.6),
          size: 3,
          grow: 8,
          color: "#5a544c",
          shape: "puff",
        });
        return true;
      case "sparkle":
        // a glint: a short soft light, no star
        add({ life: 0.22, size: 10, color: e.color ?? "#fff4d0", shape: "circle" });
        add({ life: 0.35, size: 4, grow: 6, color: "#ffe6a0", shape: "puff" });
        return true;
      case "shock":
        // a squadron strike landing: a wide pale flash and a rolling bank of smoke
        add({ life: 0.18, size: 170, color: "#fff0d0", shape: "circle" });
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          add({
            vx: Math.cos(a) * rnd(260, 340),
            vy: Math.sin(a) * rnd(260, 340),
            life: rnd(0.7, 1.0),
            size: rnd(14, 22),
            grow: 30,
            color: SMOKE[i % SMOKE.length]!,
            shape: "puff",
          });
        }
        return true;
      case "gears":
      case "pop":
        pieces(8, 170);
        smoke(3, 0.8, 0.8);
        return true;
      case "smoke":
        smoke(2, 0.9, 1.1);
        return true;
    }
    return false;
  }

  update(dt: number): void {
    const g = this.g.clear();
    const keep: Particle[] = [];
    let used = 0;
    const blob = this.blob;
    const sprite = (x: number, y: number, r: number, color: string, alpha: number) => {
      let sp = this.pool[used++];
      if (!sp) {
        sp = new Sprite(blob!);
        sp.anchor.set(0.5);
        this.pool.push(sp);
        this.soft.addChild(sp);
      }
      sp.visible = true;
      sp.position.set(x, y);
      sp.scale.set(r / BLOB);
      sp.tint = color;
      sp.alpha = alpha;
    };
    for (const p of this.particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      const t = p.age / p.life;
      const a = 1 - t * t;
      switch (p.shape) {
        case "circle":
          if (p.soft) {
            const r = p.size * (1 - t * 0.4);
            if (blob) sprite(p.x, p.y, r, p.color, a);
            else softBlob(g, p.x, p.y, r, p.color, a);
            break;
          }
          g.circle(p.x, p.y, p.size * (1 - t * 0.4)).fill({ color: p.color, alpha: a });
          break;
        case "ring":
          g.circle(p.x, p.y, p.size + t * p.grow).stroke({
            color: p.color,
            width: p.width * (1 - t),
            alpha: a,
          });
          break;
        case "puff": {
          const r = p.size + t * p.grow;
          if (p.soft) {
            if (blob) sprite(p.x, p.y, r, p.color, a);
            else softBlob(g, p.x, p.y, r, p.color, a);
            break;
          }
          g.circle(p.x, p.y + r * 0.12, r).fill({ color: "#3a2a40", alpha: a * 0.25 });
          g.circle(p.x, p.y, r).fill({ color: p.color, alpha: a * 0.9 });
          g.circle(p.x - r * 0.3, p.y - r * 0.3, r * 0.45).fill({
            color: "#ffffff",
            alpha: a * 0.35,
          });
          break;
        }
        case "gear": {
          const pts: number[] = [];
          for (let i = 0; i < 16; i++) {
            const r = i % 2 ? p.size : p.size * 0.72;
            const ang = p.rot + (i / 16) * Math.PI * 2;
            pts.push(p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r);
          }
          g.poly(pts).fill({ color: p.color, alpha: a });
          g.circle(p.x, p.y, p.size * 0.3).fill({ color: "#3a3440", alpha: a });
          break;
        }
        case "line":
          g.rect(p.x - 1, p.y - p.size / 2, 2, p.size).fill({ color: p.color, alpha: a * 0.55 });
          break;
        case "square": {
          const s = p.size;
          const c = Math.cos(p.rot);
          const sn = Math.sin(p.rot);
          const w = s * Math.abs(c) + 1;
          g.poly([
            p.x - w,
            p.y - s * 0.5,
            p.x + w,
            p.y - s * 0.5 + sn,
            p.x + w,
            p.y + s * 0.5,
            p.x - w,
            p.y + s * 0.5 - sn,
          ]).fill({ color: p.color, alpha: Math.min(1, a * 1.5) });
          break;
        }
        case "star": {
          const s = p.size * (1 - t * 0.5);
          const pts: number[] = [];
          for (let i = 0; i < 8; i++) {
            const r = i % 2 ? s * 0.4 : s;
            const ang = p.rot + (i / 8) * Math.PI * 2;
            pts.push(p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r);
          }
          g.poly(pts).fill({ color: p.color, alpha: a });
          break;
        }
      }
      keep.push(p);
    }
    this.particles = keep;
    for (let i = used; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }

  clear(): void {
    this.particles = [];
    this.g.clear();
    for (const sp of this.pool) sp.visible = false;
  }
}
