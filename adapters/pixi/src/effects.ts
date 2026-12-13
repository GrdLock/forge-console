/**
 * Small particle effects (dust, sparkles, pops, confetti, splashes...). One graphics object is
 * redrawn each frame for every live particle, so a few hundred of them cost almost nothing.
 */
import { Container, Graphics } from "pixi.js";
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
  shape: "circle" | "star" | "square" | "ring";
  spin: number;
  rot: number;
}

const MAX = 600;
const CONFETTI = ["#ff6b8b", "#ffd23f", "#4cc9f0", "#7bd88f", "#b388ff", "#ff9f43"];

/** A deterministic-looking but local random: effects never affect the game. */
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

export class Effects {
  readonly root = new Container();
  private readonly g = new Graphics();
  private particles: Particle[] = [];

  constructor() {
    this.root.addChild(this.g);
  }

  spawn(e: SceneEffect): void {
    const x = e.x * TILE_PX;
    const y = e.y * TILE_PX;
    const add = (p: Partial<Particle>) => {
      if (this.particles.length >= MAX) return;
      this.particles.push({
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
        ...p,
      });
    };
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
      case "rain":
      case "snow":
        break; // weather belongs to the backdrop
    }
  }

  update(dt: number): void {
    const g = this.g.clear();
    const keep: Particle[] = [];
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
          g.circle(p.x, p.y, p.size * (1 - t * 0.4)).fill({ color: p.color, alpha: a });
          break;
        case "ring":
          g.circle(p.x, p.y, p.size + t * 38).stroke({
            color: p.color,
            width: 4 * (1 - t),
            alpha: a,
          });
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
  }

  clear(): void {
    this.particles = [];
    this.g.clear();
  }
}
