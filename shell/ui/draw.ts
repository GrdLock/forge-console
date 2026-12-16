/** The drawing screen: draw a hero by finger, stylus or mouse, or with the D-pad and A. */
import { DRAWING_SIDE as N, type Drawing, unpackDrawing } from "@forge/game-lib/drawing";
import { PALETTE, Pad } from "../src/pad.ts";
import { h, toast } from "./dom.ts";
import { captureButtons } from "./nav.ts";

/** Pixels on the screen a side of the paper takes. */
const SHOWN = 560;
const HINT = "Draw all of your hero, head to toe. Don't write on it.";
const PENS = [3, 7, 14, 26] as const;

const rgbaOf = (pixels: Uint8Array, colours: readonly string[], out: ImageData): void => {
  const table = new Uint32Array(colours.length + 1);
  colours.forEach((c, i) => {
    const [r, g, b] = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
    table[i + 1] = (255 << 24) | (b! << 16) | (g! << 8) | r!;
  });
  const all = new Uint32Array(out.data.buffer);
  for (let i = 0; i < pixels.length; i++) all[i] = table[pixels[i]!]!;
};

function show(canvas: HTMLCanvasElement, pixels: Uint8Array, colours: readonly string[]): void {
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(N, N);
  rgbaOf(pixels, colours, img);
  g.putImageData(img, 0, 0);
}

/** A drawing, small, on paper. */
export function thumb(d: Drawing, size = 120): HTMLElement {
  const c = h("canvas", {
    width: String(N),
    height: String(N),
    style: `width:${size}px;height:${size}px;background:#fbf7ec;border-radius:12px;flex:none`,
  });
  const pixels = unpackDrawing(d);
  if (pixels) show(c, pixels, d.colours);
  return c;
}

/** A faint figure to draw over: head, body, arms and legs. */
function guideFigure(): HTMLCanvasElement {
  const c = h("canvas", { width: String(N), height: String(N), class: "over" });
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(60,80,120,0.28)";
  g.lineWidth = 3;
  g.setLineDash([10, 8]);
  const line = (...p: number[]) => {
    g.beginPath();
    g.moveTo(p[0]!, p[1]!);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i]!, p[i + 1]!);
    g.stroke();
  };
  g.beginPath();
  g.ellipse(256, 130, 78, 74, 0, 0, 7);
  g.stroke();
  g.beginPath();
  g.ellipse(256, 290, 76, 92, 0, 0, 7);
  g.stroke();
  line(190, 250, 120, 320, 110, 350);
  line(322, 250, 392, 320, 402, 350);
  line(226, 372, 216, 470, 186, 474);
  line(286, 372, 296, 470, 326, 474);
  return c;
}

export function drawScreen(o: {
  readonly from?: Drawing;
  readonly onSave: (drawing: Drawing) => void;
}): HTMLElement {
  const pad = new Pad(o.from);
  let tool: "pen" | "fill" | "rub" = "pen";
  let colour: string = PALETTE[0];
  let pen: number = PENS[1];
  let dirty = false;

  const paper = h("canvas", { width: String(N), height: String(N), class: "over" });
  const guide = guideFigure();
  const cursor = h("div", { class: "cursor" });
  cursor.style.display = "none";
  const sheet = h("div", { class: "paper" }, guide, paper, cursor);
  const paint = () => {
    if (dirty) return;
    dirty = true;
    requestAnimationFrame(() => {
      dirty = false;
      show(paper, pad.pixels, pad.colours);
      undo.toggleAttribute("disabled", !pad.canUndo);
    });
  };

  let last: [number, number] | undefined;
  const press = (x: number, y: number) => {
    if (tool === "fill") {
      if (!pad.fill(x, y, pad.colour(colour)))
        toast("There's a gap in that shape. Close the line, then fill it.");
      return paint();
    }
    pad.mark();
    last = [x, y];
    move(x, y);
  };
  const move = (x: number, y: number) => {
    if (!last) return;
    pad.stroke(...last, x, y, pen, tool === "rub" ? 0 : pad.colour(colour));
    last = [x, y];
    paint();
  };
  const at = (e: PointerEvent): [number, number] => {
    const r = paper.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * N, ((e.clientY - r.top) / r.height) * N];
  };
  paper.addEventListener("pointerdown", (e) => {
    paper.setPointerCapture(e.pointerId);
    press(...at(e));
  });
  paper.addEventListener("pointermove", (e) => {
    for (const p of e.getCoalescedEvents?.() ?? [e]) move(...at(p));
  });
  for (const end of ["pointerup", "pointercancel"] as const)
    paper.addEventListener(end, () => (last = undefined));

  // --- tools ---------------------------------------------------------------------------------
  const buttons: [HTMLElement, () => boolean][] = [];
  const choice = (label: HTMLElement | string, on: () => boolean, pick: () => void, name = "") => {
    const b = h("button", { class: "tool", ...(name ? { "aria-label": name } : {}) }, label);
    b.addEventListener("click", () => {
      pick();
      refresh();
    });
    buttons.push([b, on]);
    return b;
  };
  const refresh = () => {
    for (const [b, on] of buttons) b.classList.toggle("on", on());
  };
  const swatch = (c: string) => {
    const b = choice(
      "",
      () => colour === c && tool !== "rub",
      () => {
        colour = c;
        if (tool === "rub") tool = "pen";
      },
      `Colour ${c}`,
    );
    b.classList.add("swatch");
    b.style.background = c;
    return b;
  };
  const any = h("input", { type: "color", value: "#ff8855", "aria-label": "Any colour" });
  any.className = "swatch";
  any.addEventListener("input", () => {
    colour = any.value;
    if (tool === "rub") tool = "pen";
    refresh();
  });
  const undo = h("button", { class: "tool", onclick: () => (pad.undo(), paint()) }, "Undo");

  /** D-pad drawing: the cursor moves while a direction is held, and A is the pen. */
  let place: [number, number] = [N / 2, N / 2];
  let free: (() => void) | undefined;
  const byButtons = () => {
    if (free) return free();
    const held = new Set<string>();
    let speed = 1;
    let going = true;
    cursor.style.display = "block";
    const tick = () => {
      if (!going || !paper.isConnected) return stop();
      const dx = Number(held.has("right")) - Number(held.has("left"));
      const dy = Number(held.has("down")) - Number(held.has("up"));
      speed = dx || dy ? Math.min(6, speed + 0.12) : 1;
      const clamp = (v: number) => Math.max(0, Math.min(N - 1, v));
      place = [clamp(place[0] + dx * speed), clamp(place[1] + dy * speed)];
      if (dx || dy) move(...place);
      cursor.style.left = `${(place[0] / N) * 100}%`;
      cursor.style.top = `${(place[1] / N) * 100}%`;
      requestAnimationFrame(tick);
    };
    const release = captureButtons((button, down) => {
      if (button === "b" && down) stop();
      else if (button === "a") {
        if (down) press(...place);
        else last = undefined;
      } else if (down) held.add(button);
      else held.delete(button);
    });
    const stop = () => {
      going = false;
      last = undefined;
      free = undefined;
      release();
      cursor.style.display = "none";
      hint.textContent = HINT;
      refresh();
    };
    free = stop;
    hint.textContent = "Move with the D-pad, draw with A, and press B when you're done.";
    tick();
  };

  const hint = h("p", { class: "muted" }, HINT);
  const side = h(
    "div",
    { class: "tools" },
    h("div", { class: "swatches" }, ...PALETTE.map(swatch), any),
    h(
      "div",
      { class: "row" },
      ...PENS.map((r) => {
        const dot = h("span", { class: "dot" });
        dot.style.width = dot.style.height = `${r * 1.6 + 4}px`;
        return choice(
          dot,
          () => pen === r,
          () => (pen = r),
          `Pen size ${r}`,
        );
      }),
    ),
    h(
      "div",
      { class: "row" },
      choice(
        "Pen",
        () => tool === "pen",
        () => (tool = "pen"),
      ),
      choice(
        "Fill",
        () => tool === "fill",
        () => (tool = "fill"),
      ),
      choice(
        "Rubber",
        () => tool === "rub",
        () => (tool = "rub"),
      ),
      undo,
    ),
    h(
      "div",
      { class: "row" },
      choice(
        "Mirror",
        () => pad.mirror,
        () => (pad.mirror = !pad.mirror),
      ),
      choice(
        "Guide",
        () => guide.style.display !== "none",
        () => (guide.style.display = guide.style.display === "none" ? "" : "none"),
      ),
      choice("Use buttons", () => free !== undefined, byButtons),
      h("button", { class: "tool", onclick: () => (pad.clear(), paint()) }, "Start again"),
    ),
    h(
      "div",
      { class: "row" },
      h("button", { class: "primary", onclick: () => o.onSave(pad.drawing()) }, "Keep it"),
    ),
    hint,
  );
  refresh();
  paint();
  return h("div", { class: "drawing", style: `--shown:${SHOWN}px` }, sheet, side);
}
