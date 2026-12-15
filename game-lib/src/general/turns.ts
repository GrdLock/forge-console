/**
 * Turns, cards and dice as plain data (session 14b): a deck, hand and discard with a seeded
 * shuffle, turn order, and an action queue that plays one action at a time so each can be
 * shown before the next.
 */
import { randInt, shuffle } from "./state.ts";

export interface Cards {
  deck: string[];
  hand: string[];
  discard: string[];
}

/** A deck from card ids (each id `count` times), shuffled with the state's seed. */
export function makeCards(state: object, ids: readonly string[], count = 1): Cards {
  const deck: string[] = [];
  for (const id of ids) for (let i = 0; i < count; i++) deck.push(id);
  shuffle(state, deck);
  return { deck, hand: [], discard: [] };
}

/** Draws up to `n` cards into the hand, shuffling the discard back in when the deck runs out. */
export function draw(state: object, c: Cards, n = 1, maxHand = 10): string[] {
  const drawn: string[] = [];
  for (let i = 0; i < n && c.hand.length < maxHand; i++) {
    if (!c.deck.length) {
      if (!c.discard.length) break;
      c.deck = shuffle(state, c.discard);
      c.discard = [];
    }
    const card = c.deck.pop()!;
    c.hand.push(card);
    drawn.push(card);
  }
  return drawn;
}

/** Plays the card at a hand position onto the discard. Returns it, or undefined. */
export function playCard(c: Cards, index: number): string | undefined {
  const [card] = c.hand.splice(index, 1);
  if (card !== undefined) c.discard.push(card);
  return card;
}

export function discardHand(c: Cards): void {
  c.discard.push(...c.hand);
  c.hand = [];
}

/** Rolls `n` dice of `sides` sides. */
export function roll(state: object, n = 1, sides = 6): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(randInt(state, 1, sides));
  return out;
}

/** Whose turn it is among `sides` players, and which round. */
export interface Turns {
  side: number;
  sides: number;
  round: number;
}

export const turns = (sides = 2): Turns => ({ side: 0, sides, round: 1 });

export function nextTurn(t: Turns): void {
  t.side = (t.side + 1) % t.sides;
  if (t.side === 0) t.round++;
}

/** Actions waiting to be shown one at a time (an attack, then its damage number, then a death). */
export interface ActionQueue<A> {
  items: A[];
  /** Seconds the current action has been showing. */
  t: number;
}

export const actionQueue = <A>(): ActionQueue<A> => ({ items: [], t: 0 });

export function queueAction<A>(q: ActionQueue<A>, action: A): void {
  q.items.push(action);
}

/** The action being shown, or undefined. */
export const currentAction = <A>(q: ActionQueue<A>): A | undefined => q.items[0];

/**
 * Moves the queue on: when the current action has shown for `seconds`, it is removed and
 * returned so the game can apply what comes after it.
 */
export function stepQueue<A>(q: ActionQueue<A>, seconds: number, dt = 1 / 60): A | undefined {
  if (!q.items.length) {
    q.t = 0;
    return undefined;
  }
  q.t += dt;
  if (q.t < seconds) return undefined;
  q.t = 0;
  return q.items.shift();
}
