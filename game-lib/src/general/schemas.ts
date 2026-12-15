/**
 * The data a general game may carry (session 14b). Its shape is the game's own, so the schemas
 * check only what the runtime reads (a level's goal, seconds and star targets); every string
 * is still held to the data rule (an id, a key or a colour, never a sentence) by the loader,
 * and every file to the package's size caps.
 */
import { z } from "zod";
import { GOALS } from "./runtime.ts";

const json = z.json();

/** Any other data file of a general game: an object of the game's own. */
export const customDataSchema = z.record(z.string(), json);

/** `data/levels/<id>.json`: what the runtime reads, then anything the game wants. */
export const customLevelSchema = z
  .object({
    goal: z.enum(GOALS).optional(),
    /** A `survive` level lasts this long. */
    seconds: z.number().min(1).max(3600).optional(),
    /** Score (or, with `starsBy: "time"`, seconds at most) for one, two and three stars. */
    stars: z.array(z.number().min(0).max(1e9)).max(3).optional(),
    starsBy: z.enum(["score", "time"]).optional(),
  })
  .catchall(json);
