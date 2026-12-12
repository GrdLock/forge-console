# Session 11b: edits for `.claude/CLAUDE.md`

Session 11b could not edit `.claude/CLAUDE.md` (the folder is the coordinating session's). These are the exact edits to make there, by hand or from that session. The simulator's key list stays as it is (Esc leaves a game).

## 1. The game package commands (Commands, "Game packages")

Replace:

```
`pnpm games:e2e` runs the simulator in kid mode end to end (neither of the last two is in `pnpm check`). The AI's guide to the library is `game-lib/GUIDE.md`
```

with:

```
`pnpm games:e2e` runs the simulator in kid mode end to end, `pnpm games:shots [game] [levels…] [--at 0.2,0.5,0.8]` takes 1280x720 screenshots of levels where the pilot has got to, into `.forge/shots/` (none of the last three is in `pnpm check`). The AI's guide to the library is `game-lib/GUIDE.md`; its level-design section has the challenge bands the depth report holds levels to
```

## 2. Decisions so far, the "Game runtime 2" bullet

At the end of that bullet, after "the AI's guide is `game-lib/GUIDE.md`", add:

```
. Session 11b (after the first playtest): platformer levels carry a `challenge` (1 to 5) and a `signature`, and the bot's depth report (time, routes, height, mechanics, checkpoints, signature uses, set pieces) calls a level below its band `flat`, which blocks a built-in game; new level parts (slopes, switch and beat blocks, movers, wheels, lifts, hazards, formations, wind, doors and rooms, auto-scroll chases and climbs) and `layout` pieces; camera zoom 1.25; a level fits one scene (at most 400 wide, 120 tall, 20000 tiles); Lumi's 13 levels rebuilt
```
