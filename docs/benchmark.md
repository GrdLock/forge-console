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
