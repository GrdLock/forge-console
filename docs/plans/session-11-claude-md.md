# Session 11: edits under `.claude/` that need the owner

These edits were refused for the build session, so they are written here to apply by hand.

## `.claude/launch.json`: add the 2D game page

Add this entry to `configurations` (after `spike-dog-race`, or anywhere):

```json
{
  "name": "play-2d",
  "runtimeExecutable": "pnpm",
  "runtimeArgs": ["play:2d"],
  "port": 5176
}
```

`pnpm play:2d` starts the Vite page in `adapters/pixi/dev/` on http://localhost:5176. Open
`/?game=lumi` to play Lumi and the Lost Lanterns; add `&assist=1` to make the player unhurtable.
