/**
 * Rhythm (session 14b): a song clock that comes from the game's own ticks (so it is exact and
 * deterministic), beats and bars, note charts from data, and judging a press against the
 * nearest note. The runtime sends the clock to the page with the song's name, and the page keeps
 * the music in step with it.
 */

export interface SongClock {
  /** Beats a minute. */
  bpm: number;
  /** Seconds since the song started (the game's time, not the page's). */
  t: number;
  /** Seconds before beat 0 (a count-in). */
  lead: number;
}

export const songClock = (bpm: number, lead = 0): SongClock => ({ bpm, t: 0, lead });

export function stepSong(c: SongClock, dt = 1 / 60): void {
  c.t += dt;
}

/** The beat number now (fractional; negative during the count-in). */
export const beatOf = (c: SongClock): number => ((c.t - c.lead) * c.bpm) / 60;
/** Seconds at a beat number. */
export const timeOfBeat = (c: SongClock, beat: number): number => c.lead + (beat * 60) / c.bpm;
/** True on the step a new whole beat starts. */
export function onBeat(c: SongClock, dt = 1 / 60): boolean {
  const now = beatOf(c);
  const before = ((c.t - dt - c.lead) * c.bpm) / 60;
  return Math.floor(now) !== Math.floor(before) && now >= 0;
}

/** A note in a chart: the beat it falls on, its lane, and how many beats it is held (0 for a tap). */
export interface Note {
  beat: number;
  lane: number;
  hold: number;
  /** Set when judged: "perfect", "good" or "miss". */
  judged: string;
}

/** Notes from a chart in data: `[beat, lane, hold?]` triples. */
export function chart(rows: readonly (readonly number[])[]): Note[] {
  return rows
    .filter((r) => r.length >= 2)
    .map((r) => ({ beat: r[0]!, lane: Math.floor(r[1]!), hold: r[2] ?? 0, judged: "" }))
    .sort((a, b) => a.beat - b.beat);
}

export interface Windows {
  /** Seconds either side of the note for each grade. */
  readonly perfect: number;
  readonly good: number;
}

export const WINDOWS: Windows = { perfect: 0.05, good: 0.12 };

/**
 * Judges a press in a lane: the nearest unjudged note in that lane within the good window is
 * marked and its grade returned ("perfect" or "good"), or "" when nothing was near.
 */
export function judge(c: SongClock, notes: Note[], lane: number, w: Windows = WINDOWS): string {
  let best: Note | undefined;
  let bd = Infinity;
  for (const n of notes) {
    if (n.judged || n.lane !== lane) continue;
    const d = Math.abs(timeOfBeat(c, n.beat) - c.t);
    if (d < bd) {
      bd = d;
      best = n;
    }
    if (timeOfBeat(c, n.beat) - c.t > w.good) break;
  }
  if (!best || bd > w.good) return "";
  best.judged = bd <= w.perfect ? "perfect" : "good";
  return best.judged;
}

/** Marks notes that have passed without a press as missed; returns how many were missed now. */
export function missPassed(c: SongClock, notes: Note[], w: Windows = WINDOWS): number {
  let n = 0;
  for (const note of notes) {
    if (note.judged) continue;
    if (c.t - timeOfBeat(c, note.beat) > w.good) {
      note.judged = "miss";
      n++;
    } else if (timeOfBeat(c, note.beat) > c.t) break;
  }
  return n;
}

/** Notes coming up in the next `beats` beats (to draw them falling toward the line). */
export function upcoming(c: SongClock, notes: readonly Note[], beats: number): Note[] {
  const now = beatOf(c);
  return notes.filter((n) => !n.judged && n.beat >= now - 0.5 && n.beat <= now + beats);
}

/** The lane of the nearest unjudged note in time, and seconds until it (for a pilot). */
export function nextNote(
  c: SongClock,
  notes: readonly Note[],
): { lane: number; in: number } | null {
  for (const n of notes) {
    if (n.judged) continue;
    return { lane: n.lane, in: timeOfBeat(c, n.beat) - c.t };
  }
  return null;
}
