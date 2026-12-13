/** The game's words (`text.json`) and its conversations (`data/dialogue.json`), written in one place. */
export const TEXT: Record<string, string> = {};
export const DIALOGUE: Record<string, unknown> = {};

/** Registers a line of text and returns its key. */
export function t(key: string, words: string): string {
  if (TEXT[key] !== undefined && TEXT[key] !== words) throw new Error(`text key twice: ${key}`);
  TEXT[key] = words;
  return key;
}

interface Node {
  speaker?: string;
  say: string;
  next?: string;
  choices?: { text: string; go?: string; do?: unknown[]; if?: unknown; yes?: boolean }[];
  do?: unknown[];
}

/**
 * A chain of lines: `lines` are `[speaker, words]` (speaker `hero` for Tansy). `after` is a list of
 * effects done at the last line. With `ask`, the last line is followed by a choice.
 */
export function talk(
  id: string,
  lines: [string, string][],
  after?: unknown[],
  ask?: {
    yes: string;
    no: string;
    yesDo?: unknown[];
    yesSay?: [string, string];
    noSay?: [string, string];
  },
): void {
  const nodes: Record<string, Node> = {};
  lines.forEach(([speaker, words], i) => {
    const last = i === lines.length - 1;
    const node: Node = { speaker, say: t(`d.${id}.${i}`, words) };
    if (!last) node.next = `n${i + 1}`;
    else if (ask) {
      node.choices = [
        {
          text: t(`d.${id}.yes`, ask.yes),
          yes: true,
          go: ask.yesSay ? "yes" : undefined,
          do: ask.yesDo,
        },
        { text: t(`d.${id}.no`, ask.no), go: ask.noSay ? "no" : undefined },
      ].map((c) => JSON.parse(JSON.stringify(c)) as NonNullable<Node["choices"]>[number]);
      if (after) node.do = after;
    } else if (after) node.do = after;
    nodes[i === 0 ? "n0" : `n${i}`] = node;
  });
  if (ask?.yesSay) nodes.yes = { speaker: ask.yesSay[0], say: t(`d.${id}.yessay`, ask.yesSay[1]) };
  if (ask?.noSay) nodes.no = { speaker: ask.noSay[0], say: t(`d.${id}.nosay`, ask.noSay[1]) };
  DIALOGUE[id] = { start: "n0", nodes };
}
