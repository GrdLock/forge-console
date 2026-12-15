/**
 * Menus as plain data (session 14b): a list, a grid or a hand of cards with a cursor. The
 * runtime's pad reader moves it (with repeat when a direction is held); the game draws it with
 * text keys. The standard screens use the same pieces.
 */

export interface Menu {
  /** How many items. */
  n: number;
  /** Columns (1 for a list). */
  cols: number;
  at: number;
  /** Items that can't be chosen (locked levels, cards too dear). */
  off: number[];
}

export const menu = (n: number, cols = 1, at = 0): Menu => ({
  n: Math.max(0, n),
  cols: Math.max(1, cols),
  at: Math.max(0, Math.min(n - 1, at)),
  off: [],
});

export interface MenuInput {
  /** True on the step a direction was pressed or repeats while held. */
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/** Moves the cursor by the pad; returns true when it moved. Wraps around. */
export function moveMenu(m: Menu, input: MenuInput): boolean {
  if (m.n <= 0) return false;
  const before = m.at;
  const rows = Math.ceil(m.n / m.cols);
  let x = m.at % m.cols;
  let y = Math.floor(m.at / m.cols);
  if (m.cols > 1 || input.left || input.right) {
    if (input.left) x = (x - 1 + m.cols) % m.cols;
    if (input.right) x = (x + 1) % m.cols;
  }
  if (input.up) y = (y - 1 + rows) % rows;
  if (input.down) y = (y + 1) % rows;
  if (m.cols === 1) {
    if (input.left) y = (y - 1 + rows) % rows;
    if (input.right) y = (y + 1) % rows;
    x = 0;
  }
  m.at = Math.min(m.n - 1, y * m.cols + x);
  return m.at !== before;
}

export const choosable = (m: Menu, i = m.at): boolean => i >= 0 && i < m.n && !m.off.includes(i);
