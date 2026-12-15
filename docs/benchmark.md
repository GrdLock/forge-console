# Benchmark

The benchmark asks the AI service for 25 fixed games and scores what comes back. The request list is in `benchmark/src/requests.ts`, and the scoring is in `benchmark/src/score.ts`.

- **Core tier (20 requests).** Games the format-1 kit can already make, across the 3 templates: 7 platformers, 7 top-down adventures and 6 kart races. Most are in kid mode. A game is **playable** when it validates and the auto-test bot finds nothing wrong (no crash, unsafe start, unwinnable goal or softlock). **Fit** checks whether the game matches what was asked: the template, the kind of goal, and what must exist (a cat, an enemy, a time limit, five laps). Fit doesn't decide playability. The Phase 1 gate is **16 of 20 playable**.
- **Stretch tier (5 requests).** Advanced games that need recipe format 2: a dungeon with keys and a boss, 3 levels with a shop, switches in order, a title screen with a best score, and islands that unlock each other. Each request is scored as *playable × the share of its feature checks met* (levels, menus, variables, conditions, save data, a boss with health…). The checks read the recipe JSON and don't depend on the format, so the same requests measure format 2 when it arrives.

## Running it

```powershell
pnpm benchmark --provider claude-subscription --model sonnet
```

`--tier core|stretch|all` (default all), `--only cat-fish,lava-run`, `--concurrency 3`. Each run writes `benchmark/results/<date>-<provider>-<model>.{json,md}` (gitignored) and saves every game to `.forge/benchmark/<run>/`, where `pnpm play` lists them. `pnpm benchmark --compare` prints one row per saved run. This page keeps the summary, because the results folder isn't committed.

Cost is what the provider reports for the run. For the Claude subscription, that is the Agent SDK's API-equivalent estimate; nothing extra is billed. Time is wall clock for plan, build and checks.

## Results

### Session 7: recipe format 1 (2026-12-11)

Claude subscription, full run (20 core and 5 stretch requests), concurrency 3.

| Model | Core playable | Fit | Cost per game | Median time | 90th pct time | Within 30 s | Stretch playable | Stretch score |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| haiku | 20/20 | 100 | $0.005 | 20.8 s | 30.9 s | 18/20 | 5/5 | 25 |
| sonnet | 20/20 | 98.3 | $0.069 | 16.9 s | 25.2 s | 19/20 | 5/5 | 20 |
| opus | 20/20 | 100 | $0.194 | 35.6 s | 46.8 s | 1/20 | 5/5 | 25 |

What it shows:

- Every model passes the Phase 1 gate with room to spare. The bot found nothing wrong in any of the 75 games.
- **Haiku is the cheapest model that passes**, at about a fortieth of Opus's cost per game. Sonnet is the fastest, and Opus is the only one that usually misses the 30 s target.
- The stretch tier is where the models differ from what was asked: every stretch game is playable, but format 1 can't express levels, menus, variables or saving. Each model falls back to one level with keys and gates (key-dungeon 3/4, switch-order 1 to 2 of 4), and the other three requests score 0. This is the gap recipe format 2 (session 7b) closes.

### Session 7b: recipe format 2

Rerun on 2026-12-11 after format 2 landed. The prompt now has a short format 2 guide, the Key Dungeon sample and the v2 JSON Schema. Everything else is the same: the same requests, the same checks and the same bot. Every stretch game was playable for every model, and the feature scores went up 3 to 4 times.

| Model | Stretch score (format 1) | Stretch score (format 2) | Stretch cost per game | Stretch median time |
| --- | --- | --- | --- | --- |
| haiku | 25 | **81.7** | $0.022 | 55 s |
| sonnet | 20 | **75** | $0.234 | 19 s |
| opus | 25 | **95** | $0.702 | 58 s |

Checks met per stretch request (format 2):

| Model | key-dungeon | shop-levels | switch-order | best-score | island-hunt |
| --- | --- | --- | --- | --- | --- |
| haiku | 3/4 | 4/4 | 4/4 | 3/3 | 1/3 |
| sonnet | 3/4 | 4/4 | 4/4 | 3/3 | 0/3 |
| opus | 3/4 | 4/4 | 4/4 | 3/3 | 3/3 |

- **What's still missing:** no model used variables in key-dungeon, because a pickup counter already does the job. haiku and sonnet built island-hunt as one level with gates rather than 3 levels; only opus split it into levels.
- **Cost:** the stretch games are bigger and the prompt is longer, so they cost more than core games. Opus costs 30 times as much as haiku for 13 more points.
- **Core still passes:** a haiku core rerun with the format 2 prompt made 20/20 playable, with a fit score of 96.7. It cost $0.009 a game (was $0.005), with a median time of 24 s (was 20.8 s) and 16/20 within 30 s (was 18/20). The longer prompt costs a little; caching the stable prompt should win most of it back.

### Session 14: AI service 2, game packages (2026-12-15)

`pnpm make:suite` (standard profile: opus designs, fixes and judges the look, sonnet builds levels; Claude subscription, cost is the SDK's estimate) made the measured set of ten requests: style-named, across all five families, 2D and 3D, three in kid mode. Games that hit a pipeline bug were made again once it was fixed (the costs below are the final builds; the abandoned attempts cost about $29 more). "Won" is the bot with the assist on; "flat" means the depth report puts a level below its challenge band (a warning for a made game).

| Request | Mode | Family / style | Title | Levels kept | Bot | Look (vision check) | Cost | Time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A realistic WWII air combat shooter over the sea and coast | adult | shooter / realistic | Grey Tide | 6 of 6 | 6 won | yes, style shows | $9.17 | 40 min |
| A gritty street racer at night in a rusty industrial city | adult | racing / gritty | Sodium Line | 6 of 6 | 6 won | partly, style doesn't show (too dark) | $5.16 | 19 min |
| A pixel-art platformer about a knight in a crumbling tower | adult | platformer / pixel | The Leaning Keep | 6 of 6 | 6 won, 1 flat | yes, style shows | $6.94 | 77 min |
| A storybook adventure in a painted forest with a lost fox | kid | adventure / painterly | Bramble Finds the Way Home | 6 of 6 | 6 won, 1 flat | partly, style shows | $12.71 | 61 min |
| A dog racing a car against other dogs, collecting bones | kid | racing / cartoon | Bone Dash Park | 6 of 6 | 6 won | partly, style shows | $4.72 | 16 min |
| Make a cat platformer | kid | platformer / cartoon | Nib's Rooftop Ramble | 3 of 5 | 3 won, 3 flat | yes, style shows | $4.67 | 89 min |
| A space shooter | adult | shooter / pixel | Starlance Drift | 6 of 6 | 6 won, 1 flat | partly, style shows (white cloud floor) | $7.19 | 34 min |
| A space shooter (made after the one above, to differ from it) | adult | shooter / pixel | Starlance Run | 6 of 6 | 6 won, 2 flat | yes, style shows | $6.92 | 31 min |
| A noir rooftop chase | adult | platformer / dark | Wet Ink | 5 of 6 | 5 won | yes, style shows | $4.79 | 104 min |
| A night watch in an old museum where the statues move | adult | horror / dark | The Plaster Hours | 4 of 6 | 4 won | partly, style shows | $22.29 | 92 min |

- **Every request made a playable game in its family and its style**, with every kept level won by the bot. The vision check said the style shows in 9 of 10. An earlier horror build (The Cast Court, 6 of 6 nights, $6.40, 26 min) had no look check because its picture page's port was taken; the rebuild above lost two nights to softlocks and cost three times as much.
- **Cost and time:** $4.67 to $22.29 a game, median about $7. Three builds ran side by side on one subscription, so the times (16 to 104 minutes) include waiting; a lone build is nearer the low end. Levels that never work are what costs most: each gets two tries before it is left out.
- **Fixed along the way** (so later builds don't pay for them): a family's whole-game check ran before any level existed, so an adventure's or shooter's foundation could never pass; a step that used all its turns was taken for the provider being down and lost its cost; the picture page gave up when another dev page held its port; pictures caught dialogue one letter in, which the judge called "single letters drawn large" and so blocked the kid's adventure; a request's count of nights was checked as a fact a fix round can't change once nights were dropped; a shooter stage could be given a signature no boss fight can count, and stage 1 of the first WWII build burned two tries on it (the stage check now says what the boss needs, and the design is offered only the signatures a boss can use); the adventure drew its tool hint over the speaker's name; the time on a racing HUD had no value; the dev page's debug line and keyboard hints showed in pictures.
- **Still weak:** the two space shooters came out with nearly the same title (the variety check compares content, not names or concepts; that is session 16's pairs); 3D night scenes are often too dark to read; a made racing track can put scenery over the road where the chase camera clips it (the camera check runs only for Whizzwood); flat levels pass as warnings; a horror night that softlocks is hard for the model to fix (the bot now says where the pilot stood); a shooter's HUD text has no backing panel over busy tiles; one aerial picture showed a black block, perhaps a tile chunk captured before it was painted (not yet looked into).
