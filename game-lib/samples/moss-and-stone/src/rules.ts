/** The rules of Moss and Stone as pure functions on a board, so the opponent can look ahead. */
import { board, type Board, type TurnGame } from "forge:lib";

export const EMPTY = 0;
export const MOSS = 1;
export const STONE = 2;
export const WATER = 3;

/** A move: from a cell to a cell (as indexes). One step away grows; two steps away leaps. */
export interface Move {
  from: number;
  to: number;
}

export interface Position {
  b: Board;
  side: number;
  /** The side the search plays for. */
  root: number;
}

export const other = (side: number): number => (side === MOSS ? STONE : MOSS);

const reach = (b: Board, m: Move): number => {
  const dx = Math.abs((m.from % b.w) - (m.to % b.w));
  const dy = Math.abs(Math.floor(m.from / b.w) - Math.floor(m.to / b.w));
  return Math.max(dx, dy);
};

export function movesFrom(b: Board, from: number): Move[] {
  const out: Move[] = [];
  const x = from % b.w;
  const y = Math.floor(from / b.w);
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      if (board.cell(b, x + dx, y + dy) === EMPTY) out.push({ from, to: (y + dy) * b.w + x + dx });
  return out;
}

/** Every different move: growing into a cell is the same whichever neighbour it comes from. */
export function allMoves(b: Board, side: number): Move[] {
  const grown: number[] = [];
  const out: Move[] = [];
  for (let i = 0; i < b.cells.length; i++) {
    if (b.cells[i] !== side) continue;
    for (const m of movesFrom(b, i)) {
      if (reach(b, m) === 1) {
        if (grown.includes(m.to)) continue;
        grown.push(m.to);
        out.unshift(m);
      } else out.push(m);
    }
  }
  return out;
}

/** Plays a move on the board and returns the cells it won over. */
export function play(b: Board, m: Move, side: number): number[] {
  if (reach(b, m) === 2) b.cells[m.from] = EMPTY;
  b.cells[m.to] = side;
  const won: number[] = [];
  for (const [x, y] of board.neighbours(b, m.to % b.w, Math.floor(m.to / b.w), true))
    if (board.cell(b, x, y) === other(side)) {
      b.cells[y * b.w + x] = side;
      won.push(y * b.w + x);
    }
  return won;
}

export const count = (b: Board, side: number): number => board.countCells(b, side);

/** What the opponent's search needs: moves, what they lead to, and who is ahead. */
export const duel: TurnGame<Position, Move> = {
  moves: (p) => allMoves(p.b, p.side),
  play: (p, m) => {
    const b = board.copyBoard(p.b);
    play(b, m, p.side);
    return { b, side: other(p.side), root: p.root };
  },
  value: (p) => count(p.b, p.root) - count(p.b, other(p.root)),
  over: (p) => count(p.b, MOSS) === 0 || count(p.b, STONE) === 0,
};
