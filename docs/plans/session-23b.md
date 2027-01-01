# Session 23b: an on-screen keyboard

The handheld has no keyboard, so nothing typed can be entered on it: the Claude sign-in code
(session 23), API keys, names, the home PC's pairing code, a game idea. The owner asked for the
keyboard on 2026-12-31.

## What it does

- A panel along the bottom of the launcher, with a line at the top showing what's in the field
  (dots for passwords and keys), since the panel can cover the field.
- It opens when a text field is pressed: a touch, or A with the D-pad on the field. Fields with
  `inputmode="numeric"` get a number pad. The pairing code starts in capitals.
- Two pages of keys that together hold every printable ASCII character.
- Touch presses keys. The D-pad moves between them and A presses. X deletes, Y is a space, L is
  capitals (twice locks them), R changes page, Start is done, B closes.
- Done and B only close it. Nothing is sent: the screen's own button does that.
- A key typed on a real keyboard closes it and goes into the field, so testing on a PC works as
  before.

## How

- `shell/ui/keyboard.ts`: the layouts and the editing (pure, tested in Node), and the panel.
- `shell/ui/nav.ts` gains a layer: while one is open, focus stays inside it and B and the other
  buttons go to it. Nothing else in navigation changes.
- It sits outside the page that `render()` replaces, and closes if its field goes away.

## Kid mode

It only types into fields a screen already has, keeps their length limits, stores nothing and
asks the shell for nothing. Text is screened where it was before (in the shell and the AI
service), so kid mode is no looser.

## Checks

Unit tests for the keys and the editing; the launcher page and the simulator by hand with
screenshots; `pnpm check`; `pnpm games:e2e`; `pnpm import:e2e`.
