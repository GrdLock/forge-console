/**
 * The on-screen HUD: score, hearts, lives, time, a counter, laps, messages and the win or
 * lose banner. A plain DOM overlay on top of the canvas; `NO_HUD` draws nothing (tests).
 */
import type { HudState } from "@forge/game-kit";

export interface Hud {
  show(hud: HudState): void;
  message(text: string, seconds: number): void;
  outcome(outcome: "won" | "lost", reason: string): void;
  /** Per render frame: fades messages out. */
  update(dt: number): void;
  /** Clear messages and the banner (restart). */
  reset(): void;
  dispose(): void;
}

export const NO_HUD: Hud = {
  show: () => {},
  message: () => {},
  outcome: () => {},
  update: () => {},
  reset: () => {},
  dispose: () => {},
};

const STYLE = `
.forge-hud { position: absolute; inset: 0; pointer-events: none; font: 600 28px system-ui, sans-serif; color: #fff; text-shadow: 0 2px 4px #0008; }
.forge-hud .bar { position: absolute; top: 16px; left: 24px; right: 24px; display: flex; gap: 32px; align-items: center; }
.forge-hud .bar span:empty { display: none; }
.forge-hud .time { margin-left: auto; }
.forge-hud .message { position: absolute; top: 22%; width: 100%; text-align: center; font-size: 40px; transition: opacity .3s; }
.forge-hud .banner { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; background: #0006; font-size: 72px; }
.forge-hud .banner small { font-size: 28px; margin-top: 12px; opacity: .85; }
`;

export function createDomHud(container: HTMLElement): Hud {
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "forge-hud";
  root.innerHTML = `<style>${STYLE}</style>
    <div class="bar"><span class="score"></span><span class="health"></span><span class="lives"></span><span class="counter"></span><span class="laps"></span><span class="time"></span></div>
    <div class="message"></div>
    <div class="banner"><div class="title"></div><small></small></div>`;
  container.appendChild(root);
  const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
  const set = (sel: string, text: string) => {
    const el = $(sel);
    if (el.textContent !== text) el.textContent = text;
  };
  let messageLeft = 0;

  return {
    show(hud) {
      set(".score", hud.score === null ? "" : `★ ${hud.score}`);
      set(
        ".health",
        hud.health === null
          ? ""
          : "♥".repeat(hud.health.current) + "♡".repeat(hud.health.max - hud.health.current),
      );
      set(".lives", hud.lives === null ? "" : `× ${hud.lives}`);
      set(".counter", hud.counter === null ? "" : `${hud.counter.label}: ${hud.counter.value}`);
      set(
        ".laps",
        hud.laps === null
          ? ""
          : `Lap ${Math.min(hud.laps.done + 1, hud.laps.total)}/${hud.laps.total}`,
      );
      set(".time", hud.timeLeft === null ? "" : formatTime(hud.timeLeft));
    },
    message(text, seconds) {
      set(".message", text);
      $(".message").style.opacity = "1";
      messageLeft = seconds;
    },
    outcome(outcome, reason) {
      set(".banner .title", outcome === "won" ? "You win!" : "Game over");
      set(".banner small", `${reason} · press A to play again`);
      $(".banner").style.display = "flex";
    },
    update(dt) {
      if (messageLeft <= 0) return;
      messageLeft -= dt;
      if (messageLeft <= 0) $(".message").style.opacity = "0";
    },
    reset() {
      messageLeft = 0;
      $(".message").style.opacity = "0";
      $(".banner").style.display = "none";
    },
    dispose() {
      root.remove();
    },
  };
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
