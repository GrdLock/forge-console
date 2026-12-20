/**
 * The AI's own models (session 15, M6): what `painters.ts` is for drawings, for a 3D game. An
 * artist writes sculpting code, sees the model from all round and walking, and makes it again.
 * A model takes the place of a plain one of the same name and size, so mounts, hit boxes and
 * everything the game's code says about it stay true.
 */
import type { Model, PackageModelsFile } from "@forge/game-lib";
import { z } from "zod";
import { checkPainter } from "../art/check.ts";
import { modelBox } from "../art/sculpt.ts";
import type { StyleSheet } from "../art/style.ts";
import type { RunRequest } from "../loop/runner.ts";
import {
  MEDIUM_NOTES_3D,
  SCULPTOR_CRAFT,
  SCULPTOR_EXAMPLE,
  SCULPTOR_TOOLS,
} from "../prompts/sculptor.ts";
import type { ToolDef } from "../types.ts";
import type { Design } from "./design.ts";
import { type PainterState, type Subject, castFirst, withDrawing } from "./painters.ts";
import type { ModelStudio } from "./studio3d.ts";

/** Parts another model carries that the game moves itself: these stay as they are. */
const CARRIED = new Set(["wheel", "flag"]);

const words3 = (id: string) => id.split(/[-_.]/).filter((w) => w.length >= 3);

const sizeOf = (m: Model) => {
  const { lo, hi } = modelBox(m);
  return [0, 1, 2].map((i) => hi[i]! - lo[i]!) as [number, number, number];
};

/** A model worth sculpting: not a wheel or a flag, and neither a speck nor a building. */
export function sculptable(m: Model | { readonly gltf: string } | undefined): m is Model {
  if (!m || "gltf" in m || !Array.isArray(m.parts) || (m.mount && CARRIED.has(m.mount)))
    return false;
  const tall = Math.max(...sizeOf(m));
  return tall >= 0.25 && tall <= 12;
}

/**
 * What to sculpt, most important first: the cast, what the cast rides in, then the other things
 * the design describes. In a race the scenery stays plain: there are hundreds of copies, and the
 * chase camera keeps clear of it by its parts.
 */
export function modelsToSculpt(design: Design, models: PackageModelsFile, most: number): Subject[] {
  // a racer called "biscuit" may be drawn by the model "dog-biscuit"
  const taken = new Set<string>();
  const cast = castFirst(design).flatMap((c) => {
    const own = words3(c.id);
    const is = (id: string) => id === c.id || words3(id).some((w) => own.includes(w));
    const ids = [c.id, ...Object.keys(models)].filter((id) => models[id] && is(id));
    const id = ids.find((i) => !taken.has(i) && sculptable(models[i]));
    if (!id) return [];
    taken.add(id);
    return [{ ...c, id }];
  });
  const known = new Set(cast.map((c) => c.id));
  const what = new Map((design.sheet?.models ?? []).map((e) => [e.id, e.what]));
  const words = (id: string) => what.get(id) ?? id.replace(/[-_.]/g, " ");
  const others = Object.keys(models).filter((id) => !known.has(id));
  const carries = (id: string) => {
    const m = models[id];
    return m !== undefined && !("gltf" in m) && Object.keys(m.mounts ?? {}).length > 0;
  };
  const rider = (id: string) => {
    const m = models[id];
    return m !== undefined && !("gltf" in m) && m.mount === "seat";
  };
  const rest = [
    ...others.filter(rider),
    ...others.filter((id) => !rider(id) && carries(id)),
    ...(design.family === "racing"
      ? []
      : others.filter((id) => !rider(id) && !carries(id) && what.has(id))),
  ].map((id) => ({ id, name: "the models", what: words(id) }));
  // riders and rides by turns, so a race doesn't get six drivers in six boxes
  const all = [...cast, ...rest].filter((s) => sculptable(models[s.id]));
  const rides = all.filter((s) => carries(s.id));
  const others2 = all.filter((s) => !carries(s.id));
  const out: Subject[] = [];
  while (out.length < most && (rides.length || others2.length)) {
    const a = others2.shift();
    if (a) out.push(a);
    const b = rides.shift();
    if (b && out.length < most) out.push(b);
  }
  return out;
}

const n2 = (v: number) => Math.round(v * 100) / 100;

export function sculptorPrompt(
  s: Subject,
  m: Model,
  sheet: StyleSheet,
  medium: ModelStudio["medium"],
  design: Design,
): string {
  const { lo, hi } = modelBox(m);
  const [w, h, l] = sizeOf(m);
  const mounts = Object.entries(m.mounts ?? {});
  const tints = JSON.stringify(m.parts).includes('"$tint');
  const wheels = mounts.filter(([k]) => k.startsWith("wheel"));
  return `Sculpt this for the 3D game "${design.title}": ${s.what}.
World: ${design.world.setting}. Tone: ${design.world.tone}.
Medium: ${medium}. ${MEDIUM_NOTES_3D[medium] ?? ""}. The game's style: ${design.style.style}, ${design.style.note}. Its colours: ${design.style.palette.join(" ")}.

It must fill a box ${n2(w)} wide, ${n2(h)} tall and ${n2(l)} long, centred on x = 0 and z = 0${lo[1]! > 0.02 ? `. In the game its lowest place hangs ${n2(lo[1]!)} above the ground` : ", standing on y = 0"}. The kit scales the whole to fit that box, so keep these proportions: if yours is twice as wide, it comes out half as tall.
${mounts.length ? `Other models are joined to it at these places (x, y, z with the ground at 0): ${mounts.map(([k, p]) => `${k} ${p.map(n2).join(", ")}`).join("; ")}.${wheels.length ? " The wheels there are separate models: make none, and leave room for them with arches." : ""}${m.mounts?.seat ? " Someone else sits at the seat: leave an open place there, with no driver." : ""}\n` : ""}${m.mount === "seat" ? 'Make ONLY the one who sits there, whatever the description says about a car, cart or boat: the vehicle, its wheels, its steering wheel and its seat are separate models the game already has, so leave all of them out. Use pose "sit" for someone upright, hands forward as if steering, and remember the player sees its back.\n' : ""}${tints ? 'Each player or rival has their own colour: use color "tint" for its main painted surface (bodywork, coat), and real colours for the rest. "tint2" is their second colour.\n' : ""}What the game has there now is ${m.parts.length} plain blocks, ${n2(lo[1]!)} to ${n2(hi[1]!)} high. Yours must be far better: a real silhouette and construction that anyone names at once, from any side.

Your own design, always: never a known character from a game, film, show or toy, and no brand or logo.`;
}

export const SCULPTOR_SYSTEM = `You are a skilled character and prop modeller who makes game models by writing JavaScript against a sculpting kit.\n\n${SCULPTOR_TOOLS}\n\n${SCULPTOR_CRAFT}\n\n${SCULPTOR_EXAMPLE}`;

/** Sculpt, look, sculpt again, keep. */
export function sculptorTools(
  state: PainterState,
  d: { readonly redraws: number; readonly model: Model } & {
    readonly make: (source: string) => ReturnType<ModelStudio["make"]>;
    readonly fault?: (source: string) => Promise<string | undefined>;
  },
): ToolDef[] {
  const want = sizeOf(d.model);
  let refused = 0;
  return [
    {
      name: "sculpt",
      description: "Runs your code and shows you the model from all round.",
      input: { code: z.string() },
      async run(a) {
        const source = a.code as string;
        const bad = checkPainter(source, "sculpt");
        if (bad.length) return { content: bad.join("\n"), isError: true };
        const p = await d.make(source);
        if (p.error || !p.png || !p.model)
          return { content: `It failed: ${p.error ?? "no model"}`, isError: true };
        state.source = source;
        state.tries++;
        const [x, y, zz] = p.model.size;
        const got = [x * 2, y, zz * 2];
        const short = ["wide", "tall", "long"].flatMap((name, i) =>
          got[i]! < want[i]! * 0.7
            ? [`only ${n2(got[i]!)} ${name} where it should be ${n2(want[i]!)}`]
            : [],
        );
        return {
          content: `Model ${state.tries}: ${p.model.triangles} triangles, ${got.map(n2).join(" x ")} m.${short.length ? ` Its proportions are off: ${short.join(", ")}.` : ""} ${d.fault ? "All the way round from the front; then from above, from below, and walking. Below that the same in false colours, for the art check." : "Large: from the front, to one side. Then all the way round from the front, and walking seen from the side and from behind and above, as the game shows it."} ${
            state.tries <= d.redraws
              ? "Look hard. From behind, would anyone name it? Is the face right? What floats, sinks in, or is a plain lump? Then sculpt a better one."
              : "Call finish, or sculpt once more only if something is plainly broken."
          }`,
          images: [Buffer.from(p.png).toString("base64")],
        };
      },
    },
    {
      name: "finish",
      description: "The last model is the one to keep.",
      input: {},
      async run() {
        if (!state.source) return { content: "Nothing is made yet.", isError: true };
        if (state.tries <= d.redraws)
          return { content: "Look at it again and sculpt a better one first.", isError: true };
        const fault = await d.fault?.(state.source);
        if (fault) {
          delete state.source;
          // one more try, then the plain model stays
          if (refused++) return { content: "Stopped. You are done.", done: true };
          return {
            content: `This is for a child's game, and the check stopped your model: ${fault}. Make it again without that, then call finish.`,
            isError: true,
          };
        }
        state.done = true;
        return { content: "Kept. You are done.", done: true };
      },
    },
  ];
}

/** One model made by an artist: its code, or undefined when the plain one should stay. */
export async function sculptSubject(
  s: Subject,
  model: Model,
  o: {
    readonly studio: ModelStudio;
    readonly sheet: StyleSheet;
    readonly design: Design;
    readonly redraws: number;
    readonly kid: boolean;
    /** The player's own drawing of it (PNG, base64). */
    readonly drawn?: string;
    readonly run: (request: Omit<RunRequest, "budget" | "signal">) => Promise<void>;
  },
): Promise<string | undefined> {
  const state: PainterState = { tries: 0 };
  try {
    await o.run({
      system: { stable: SCULPTOR_SYSTEM, extra: "" },
      prompt: withDrawing(sculptorPrompt(s, model, o.sheet, o.studio.medium, o.design), o.drawn),
      ...(o.drawn ? { images: [o.drawn] } : {}),
      tools: sculptorTools(state, {
        model,
        redraws: o.redraws,
        make: (source) => o.studio.make(model, s.id, source),
        ...(o.kid ? { fault: (source: string) => o.studio.fault(model, s.id, source) } : {}),
      }),
    });
  } catch {
    // stopped or broken off: what is in hand still counts below
  }
  return state.done || !o.kid ? state.source : undefined;
}
