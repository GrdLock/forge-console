# Session 17 plan: the launcher's home, guided creation, progress and the new logo

Written 2026-12-20. Plan only; nothing is built yet. Row 17 of [../game-quality-plan.md](../game-quality-plan.md): a home screen, guided creation, questions and plan, the progress screen, playing another game while one builds, and the new logo ("Brand").

## 1. What exists

- `shell/ui/main.ts` (1420 lines) is a single-file launcher: `Screen` union, `go()`, `render()` with a header (title, badges) and a `main` body. `home()` is a grid of text tiles plus up to two build rows; `make()`, `games()`, `retroGames()`, `buildRows()` and `watchBuilds()` (a poller) already drive questions, plan, progress and "play the levels so far" (14/14b).
- `shell/ui/nav.ts` already moves focus with D-pad (keys, gamepad, host buttons), A clicks, B or Select goes back. It has no Start or X/Y handling, and focus movement is geometric, so any new layout works with it as long as cards are `button`s.
- `make.questions`, `make.design`, `make.start`, `make.builds`, `make.playPartial`, `make.cancel`, `make.approve` exist. `Builds.start` accepts a `profile` but `make.start` never passes one and Settings has no profile or budget. `ai-service/src/make/estimate.ts` has `estimateBuild` and `perGameCap`.
- The header shows a flame placeholder and the word FORGE; `assets/brand/forge-logo.png` (2016 x 780, hazy dark background) is the new logo.

## 2. Screens (1280 x 720 canvas scaled to the 5 in panel; touch targets at least 64 px high; the D-pad reaches everything)

1. **Home.** Top bar: the logo (wordmark version), mode badge, time left (kid), battery and Wi-Fi as today. Below, a horizontal **shelf** of big game cards (cover art from the game's title colour or its hero image where a package has one; otherwise a generated tile), scrolled by left and right, focus ring in the logo orange. First card is always **Make a game** (orange, plus icon). Then the mode's games (built-in, made), then **Retro** and, when available, **Android** group cards that open their lists. A **build badge** in the corner while a build is going: title, stage line, a thin progress bar, tap or A to open the progress screen; it turns into "Ready: play it" with a notice when finished. Buttons: A open, B back to the top of the shelf, X refine the focused game, Y quick delete or details (adult), Start opens the menu (Settings, AI accounts, Activity, drawings, switch mode; kid shows only Grown-up PIN), Select goes back (existing).
   *Kid mode shows exactly what `games.list` and `retro.list` return for kid today, and the same menu. The redesign only changes how the existing lists are drawn; no new request widens a list.*
2. **Make: describe.** One big text box and a large Talk button (voice already exists in `voice.ts`), with a few example prompts. On-screen keyboard is the host's; the physical keyboard works for tests.
3. **Questions.** Up to three questions, one per screen, big option buttons (D-pad pick), "Skip" and "Back".
4. **Plan.** Title, summary, style, and (adult only) the **profile picker** (Quick default, Standard, Deep) with, for the chosen profile and the design's family, the dollar and minute range from `estimate.ts` and the words "not measured for this kind of game yet, so this is the whole range" when `measured` is false. It shows the **per-game cap** (monthly cap divided by expected games a month, never under the profile's 90th percentile) and, when the cap cannot cover the build, a plain message: "Your monthly limit is too low for a [Quick] game of this kind. It will be built with the offline models and saved art only" (the fall back the plan already settled), with a button to change the profile or open Settings. **Kid mode never sees prices, ranges or caps**: it sees title, summary, a rough "about N minutes" only if the adult allowed it (default: no times either; the plan's open question is settled here as: kids see neither cost nor time), and Build / Change it. A kid build uses the profile and cap the adult set.
5. **Progress.** Stage line, a stage list (Foundations, Levels n of m, Painting, Checking, Looking) with the current one lit, elapsed time, "Play the first level now" (or "Play what's ready") when `preview.playable`, **Leave this screen** (build keeps going), Cancel (confirm). Kid rules from 14b unchanged (`playable` is computed by the shell). Needs-approval, failed and ready states each get their own message; ready offers Play.
6. **Settings (adult).** New "Game building" section: default profile, monthly cap ($5, $20, $50, custom), games expected a month, and a usage line.

## 3. Playing while a build runs

`go("play")` already works while a build runs because builds live in the shell's queue and the AI service. Work: (a) keep the badge visible on every screen but the game window; (b) a build that finishes during a game raises a notice when the game closes, and on the home screen; (c) retro games too (confirm `retro.play` does not stop builds; the shell's low-battery pause stays); (d) one build per mode at a time: `make.start` while one is running is queued by `Builds` already, the plan screen says "Your next game starts after the current one" (tested); (e) a kid build stays in the kid store, and a mode change leaves the other mode's build running but invisible (tested).

## 4. Protocol and shell changes

- `Settings` gains `buildProfile: "quick" | "standard" | "deep"` (default `quick`), `monthlyCapUsd: number` (default 20), `gamesPerMonth: number` (default 5). `settings.set` stays adult-only; kid gets no new setter. Values validated and clamped.
- New `make.estimate` (adult only; kid gets `forbidden`): `{ designId, profile? } -> { family, profile, estimate, perGameCap, covered, p90 }`. It calls `estimateBuild`, `perGameCap`, and the profile's p90 table (added to `estimate.ts` as data from `docs/benchmark.md`). `make.design` also returns the design's `family` (a plain string, safe for kids).
- `make.start` gains optional `profile` (adult only, otherwise ignored; kid always uses the settings' profile) and passes it to `Builds.start`. When the cap does not cover the build, the profile used falls back to offline (the plan's rule); this is decided in the shell, never by the launcher.
- `BuildView` gains `startedAt` use in the UI (exists) and `stages` (done/current list) derived by `stageOf`; additive.
- `ShellState` is unchanged; kid views never include cost. Test: `make.design`, `make.builds`, `state` responses for kid contain no dollar fields.

## 5. Brand

In `assets/brand/`: `forge-logo.svg` (redraw: orange controller-shaped F, white FORGE with the play triangle inside the O) plus transparent PNG exports, `forge-mark.svg` with 256, 128, 64, 32 PNGs, `forge-wordmark.svg` and PNG. Redraws are scripted (`scripts/make-brand.ts`, a plain Node script using headless Chromium already used by the repo's tools to rasterise, deterministic). Replace the flame in the launcher header and the device startup page, the simulator frame and window icon, the device app's window icon (Electron `icon`), and the top of `README.md`. The accent colour is the mark's orange, sampled from the original PNG, as the launcher's CSS variable `--accent`, used for focus rings, primary buttons and the build badge. Contrast checked against the dark background.

## 6. Tests

Vitest (shell): kid `games.list`/`retro.list` unchanged (snapshot of ids against the old behaviour); kid cannot call `make.estimate`, `settings.set`, or set a profile in `make.start` (profile ignored); kid responses have no cost fields; a kid build stays in the kid store and does not appear in adult `make.builds`; one build at a time per mode with the second queued; per-game cap rule (below p90 -> offline fallback; $5 monthly, $20, $50 cases from session 16); unmeasured families flagged; `estimate.ts` p90 table matches `docs/benchmark.md` numbers. UI logic (cap message, stage list) is pure functions in `shell/ui/` with unit tests. `pnpm check` with 2 workers before each push.

## 7. Verification

`pnpm launcher` (:5174, fake AI) and `FORGE_FAKE_AI=1 pnpm simulator`, adult and kid, driven by keyboard and by scripted D-pad key presses only (no mouse) through: home, describe, questions, plan (adult with each profile and a too-low cap; kid), progress, leave and play a game and a retro stand-in while the badge runs, ready notice. Screenshots of every new screen in both modes into the report. Low priority, affinity 0x3F, memory checked first, games muted.

## 8. Commit order

1. Plan (this file). 2. Brand assets and replacement. 3. `estimate.ts` p90, settings, `make.estimate`, `make.start` profile, with tests. 4. Home and shelf. 5. Describe, questions, plan screens. 6. Progress screen and badge, background play. 7. Docs (CLAUDE.md, decisions, design, plan ticks), verification screenshots.

## 9. Open points for the supervisor

- Kids see no cost and no time (settled above; say if you want times for kids).
- Defaults `$20` a month and 5 games are my choice; Quick at $20 covers about 5 median games.
- Android group card only appears when `android/` lists approved apps; no new Android list request unless one already exists (I will check, and not add one).
- Cover art is generated from title and style colours; no new asset pipeline.
