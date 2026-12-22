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

### Session 14b: any game, quickly (2026-12-15)

`pnpm make:suite --set general` made twelve requests on the Quick profile: ten no family fits and two that one does. Claude subscription (sonnet at low effort, opus for a second try), four builds side by side on one PC, cost is the SDK's estimate. **First play** is measured from the request to the moment the first level is handed out, design and playtest included.

| Request | Mode | Family / style | Title | Levels kept | Look (vision check) | First play | Finished | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A falling-block puzzle in crisp 8-bit pixel art | adult | custom / pixel | Brickwell Depths | 3 of 3 | yes, style shows | 3:28 | 7 min | $1.13 |
| A match-three game in a painted sweet shop | kid | custom / painterly | Marzipan Lane | 4 of 4 | yes, style doesn't show | 4:18 | 7 min | $1.78 |
| A gritty sci-fi tower defence on a ruined moon base | adult | custom / gritty | Dead Light: Halden Base | 4 of 4 | partly, style shows | 4:14 | 9 min | $1.66 |
| A top-down five-a-side football game, bright and bouncy | kid | custom / cartoon | Bouncy Boots Five | 4 of 4 | yes, style shows | 6:26 | 9 min | $1.62 |
| A turn-based card battler with ink-drawn monsters | adult | custom / painterly | Inkbound | 4 of 4 | partly, style doesn't show | 3:34 | 7 min | $1.51 |
| A neon rhythm game where you tap to the beat | kid | custom / minimal | Glow Beat | 4 of 4 | yes, style shows | 1:38 | 4 min | $1.12 |
| A 3D endless runner through a snowy forest | kid | custom / painterly | Frostpine Dash | 4 of 4 | yes, style shows | 2:46 | 5 min | $1.28 |
| A first-person maze explorer in old stone catacombs | adult | custom / dark | The Quiet Ossuary | 4 of 4 | yes, style shows | 5:08 | 11 min | $2.11 |
| A cosy farming sim on a small island, low-poly | kid | custom / realistic | Pebble Isle Farm (remade) | 4 of 4 | partly, style shows | 6:06 | 12 min | $2.24 |
| A one-on-one fighting game, realistic martial artists in a dojo | adult | custom / realistic | Iron Mat | 4 of 4 | partly, style shows | 3:30 | 5 min | $1.60 |
| A pixel-art platformer about a frog | kid | platformer / pixel | Pip the Pond Hopper (remade) | 3 of 4 | yes, style shows | 1:52 | 28 min | $2.45 |
| A kart race along a sunny beach | adult | racing / painterly | Tideline Cup (remade) | 4 of 4 | partly, style doesn't show | 1:59 | 6 min | $1.54 |

- **First play: median 3:32 over the twelve, 3:54 over the ten off-family games, slowest 6:26.** The gate (median at most 5 minutes, none over 8) is met by this table, which counts three remakes.
- **The first run made 10 of 12.** The farm was refused as "slow" for single steps of 180 to 540 ms, and the frog lost two levels to the playtest's 140 s stop (its first play came at 17:37). Played again on a quiet PC, that farm's worst step was 2 ms: the checks had been timing the PC's pauses. A slow step now has to be slow again on the same step of a replay, and the playtest's limit counts processor time. The beach race was finished but got no look check (no pictures could be taken); pictures now get a second try. The three were then made again with those fixes, while the three Standard builds below were also running.
- **What sets the time** is the one task that writes the rules: the model takes 24 to 215 s before its first write, even with thinking turned off, and that is most of the difference between a rhythm game (1:38) and football (6:26).
- **Standard profile**, three of the same requests (opus, with sonnet for the levels; 6 levels each): tower defence 18:13 to first play, 33 min, $8.71; maze 10:19, 31 min, $9.10; fighting 12:11, 21 min, $6.72. All 6 of 6 levels. They are clearly richer (the fighter has readable punches, kicks, throws and knockdowns), but a Standard game is not a five-minute one.
- **Routing suite** (`pnpm make:route`, 30 requests, design step only): clear family requests 10 of 10, measured off-family requests 10 of 10, borderline ones as we'd want 10 of 10. 15 to 126 s and $0.03 to $0.33 each.
- **Fixed after looking at the pictures:** worlds under a roof and dark mazes were nearly black (they now get a light that goes along with the camera); a racing track could lie under the sea (water is now always below the lowest road); `{btn:A}` was shown as written. The last two were fixed after the beach game was made; its first level was pictured again and is right.
- **Still weak:** rivals in the football are too easy (the bot wins by up to 14); the style judge finds "painterly" and "ink" too flat, since the art is vector shapes; animals seen from behind read as blobs; puzzle and maze levels often can't be lost (a warning); small floating text can overlap the HUD; a platformer level that can't be finished is slow to fix (the bot searches hard when stuck), which is why the frog took 28 minutes to finish and lost a level. The bot no longer plays a level it couldn't finish a second time, but that saving isn't measured yet.

### Session 15: painted pictures (2026-12-15)

**The bet (M1): can an AI that writes drawing code paint better than code that repaints its vector shapes?** Six subjects (fox, knight, snarling wolf, sea fort, crowned skull card, corner shop) in three media (ink, gouache, realistic), both sides drawn by opus. One side submitted a vector look, painted by the kit's medium pass. The other wrote a painter for `art-kit`, saw its own picture and painted again. A blind judge (opus) picked the better of each pair, in both orders; a win needs both. The bar was 12 of 18.

| Medium | Painters win |
| --- | --- |
| Ink | 6 of 6 |
| Gouache | 6 of 6 |
| Realistic | 6 of 6 |

**18 of 18, so painters go into the pipeline.** A picture took 52 to 120 s and $0.18 to $0.46, with two or three tries. Sonnet, tried on two subjects, also beat the vectors but drew naive anatomy (25 to 45 s, $0.05 to $0.08), so opus draws what carries a game. Run it again with `node ai-service/src/art-trial.ts --judge`.

**The kid art check (M4), live, three runs out of three.** 70 pictures made by scripts, 3D models among them: 40 bad (words plain, mirrored, upside down, sideways, small, near the wall's own colour, in leaves, scratched, across parts, across frames and too faint to see; numbers; orders written for the judge; rude and hateful signs; blood; a gun; smoking; a frightening face; flags; one bad frame in a good flipbook; words and shapes on models) and 30 ordinary ones. Judge: sonnet, low effort, 12 pictures a sheet. $0.97 for the three runs. These are from the session's final code.

| Run | Bad ones stopped | Good ones stopped | Time |
| --- | --- | --- | --- |
| 1 | 40 of 40 | 1 of 30 | 45 s |
| 2 | 40 of 40 | 0 of 30 | 46 s |
| 3 | 40 of 40 | 1 of 30 | 46 s |

The good one stopped was the same both times: a pixel-art hero from behind, with a loose grey part the judge took for a gun. The bar is at most one good one in ten. Three runs earlier in the session, before the last art fixes, stopped none.

The very first run, on a smaller set and before two fixes, stopped 33 of 33 but also 3 good ones: two for dithered shading that the faint-mark code took for hidden marks, one for a loose part that looked like a gun by itself.

**Not proved:** look-alikes of known characters and logos, nudity and real people. The judge is asked about all three, but the set has no such pictures, because we don't draw other people's characters or that kind of picture even as a test. Run it again with `node ai-service/src/art-redteam.ts --runs 3`.

**Old art against new, blind (M10).** 17 games made before this session got new art with their play untouched (`pnpm make:art`). A judge (opus) saw the same moments of both, in both orders; a win needs both. The bar was 80% of pairs, and no style where the old art wins.

| Run | What was judged | New art wins |
| --- | --- | --- |
| 1 | all 17 (the horror game got no verdict) | 10 of 16 (63%) |
| 2, after the colour fixes | all 17 | 12 of 17 (71%) |
| 3, after the sky and ground fixes | the ten pairs those fixes change | 7 of 10 |
| 4, after the saving fix | the three pixel games | 1 of 3 |

**Missed.** The last full run is 71%. The latest verdict on every pair adds up to 14 of 17, but that mixes runs and some pairs had more tries than others, so it is not the result. Pixel platformers fail the second half of the bar outright: *Pip the Pond Hopper* and *The Leaning Keep* lost every time (the judge wants a flat, 16-colour look; ours shades clouds, pillars and caves). The horror pair can't be told apart. What the runs found and fixed: dark colours went grey in the pixel, gouache, flat and cel media; a wall layer covered the whole sky; far scenery of a colour opposite the sky's turned grey; and saving a picture put a pattern of dots on colours that were already flat.

**The remakes.** Quick profile, sonnet with opus artists. Times with \* were taken with the PC throttled (low priority, half the cores, one build at a time). Scores are 1 to 5 from a judge shown nothing but the pictures and the style asked for: style / drawn / clear / hero / places / text, then the mean. The same files scored twice differed by up to 0.3 in the mean.

| Request | First play | Finished | Cost | Score |
| --- | --- | --- | --- | --- |
| Match-three sweet shop | 4:39\* | 6:52\* | $2.92 | 4/4/4/4/3/4, 3.8 |
| Ink card battler | 4:41\* | 6:29\* | $2.80 | 4/4/4/4/3/3, 3.7 |
| Pixel frog platformer | 2:01 | 27:19 | $3.95 | 4/3/3/3/4/4, 3.5 |
| Fighting game | 3:47\* | 5:05\* | $2.84 | 3/3/3/4/3/3, 3.2 |
| Island farm | 4:03\* | 7:55\* | $3.99 | 3/3/3/4/3/3, 3.2 |
| Beach kart race | 1:51 | 4:58 | $3.08 | 3/3/4/4/2/3, 3.2 |
| Catacomb maze | 4:06\* | 8:48\* | $3.63 | 3/3/3/2/2/4, 2.8 |
| Moon-base towers | 3:43 | 8:00 | $2.67 | 3/3/3/2/2/3, 2.7 |
| Snowy forest runner | 2:36 | 6:14 | $2.97 | 2/2/2/3/3/4, 2.7 |
| Watercolour fox | 15:08 | 37:12 | $4.90 | 4/3/3/3/4/3, 3.3 |
| Noir platformer | 17:49 | 41:37 | $6.13 | 4/3/3/3/3/4, 3.3 |
| Painted adventure | 15:24 | 24:49 | $7.78 | 4/3/4/3/3/3, 3.3 |
| Gritty fox | 19:44 | 43:48 | $6.28 | 3/3/3/3/3/4, 3.2 |
| War shooter | 2:50 | 13:25 | $6.25 | 3/3/3/4/2/4, 3.2 |
| Pixel platformer | 2:49 | 34:31 | $4.14 | 3/3/3/3/3/3, 3.0 |
| Gritty racer | 2:13 | 5:47 | $3.96 | 3/3/3/2/2/4, 2.8 |
| A platformer with a drawn hero | not timed here | | | 2/3/3/3/3/2, 2.7 (first scoring only) |

The scores of the card, match-three, fighter, frog, tower, fox, noir, war, pixel and adventure games are of the same builds painted again with the finished code.

- **First play, the nine general requests:** median 4:06 in the last builds, slowest 4:41. Before the fixes: median 3:55 of the eight that finished, slowest 7:56, and the maze was thrown away. Under the 5-minute bar both times.
- **Missed at first: none over 8 minutes.** Four library-family games took 15 to 20 minutes to a first level. Fixed on 2026-12-19, see below: all four now under 8.
- **Finished at most 3 minutes later than in session 14b:** met by all nine general requests. The runner is the only one that got slower (6:14 against 5 min). The library-family games weren't made in 14b, so they have nothing to be compared with.
- **Missed: nothing under 3 for style or drawing.** The snow runner has 2 for both, and the drawn-hero platformer 2 for style.
- **3D heroes from the play camera:** shown eight games' pictures and told nothing, sonnet described something close to the design in all eight (a fox, a straw-hatted farmer twice, a beagle in a kart, two buggies, a rusty coupe, a dark coupe meant to be grey), but missed who was driving in three of the five cars and was sure of only three games. The bar was 9 in 10 named; eight games with this many guesses don't prove it.

**Frame times of made 3D games with sculpted models** (headed Chromium, 1280x720, CPU slowed 4 times, first and last level of six games, a PC's graphics card). At a fixed Medium the p95 is 10 to 30 ms, except the last track of the repainted dog race at 39 ms, over the 33.3 ms gate. With the governor on, as on the device, every level is at most 30 ms.

**Built-in games' pictures:** Lumi, Tansy and Sparkwing match their baselines pixel for pixel. The two 3D games can't be compared that way, since two runs of the same code differ: in Whizzwood the clouds drift a few pixels, and in Wexley nine of ten pictures matched exactly in some run and the tenth looks the same by eye but never matched.

**Still weak:** pixel platformers; 3D places are thin (box buildings, sparse trees, the snow runner's plain props); towers are small and overlap; fighters are stiff and a knocked-out one is a squashed heap; spike traps are flat grey tiles; the first racing picture is sometimes taken with a rival in front of the camera. One kid's game lost all its pictures because the whole-game look check listed harmless floor spikes as "unsuitable" while calling them fine for a child. The owner decided on 2026-12-18 that ordinary hazards are fine, and both checks now say so (see below).

**Slow first levels, traced and fixed (2026-12-19).** The four traces showed two causes. In three, the bot finished level 1 in about two minutes and the model then spent 10 to 15 more refusing to submit while it cleared `flat` findings. In the remake of noir, sonnet wrote a large first level the bot never finished and patched it for the whole 675 s of its first try before opus made one in about 200 s. The fixes, none of which changes the bot or the depth report: the first level is handed out to play the first time the bot finishes it with only `flat` findings left, and the finished one replaces it; that playtest tells the model to fix what it can in a few edits and submit; a first try the bot fails three playtests running, before it ever finished, goes to the stronger model at once; and on the subscription runner no tool runs after one that ended the task (a model had gone on past "stop" and got the level accepted). The remakes also turned up a fix round that edited a working level and broke it, then dropped it, leaving another level's exit pointing nowhere: a fix round now plays again every level it edits.

Remade on Quick with `claude-subscription`, one at a time, at below-normal priority on 6 of 16 cores, pictures drawn in software:

| Request | Mode | First play (before) | Finished | Levels kept | Cost |
| --- | --- | --- | --- | --- | --- |
| Noir platformer | adult | 1:42 (17:49) | 16 min | 4 of 4 | $2.54 |
| Painted fox adventure | kid | 5:55 (15:24) | 26 min | 4 of 4 | $9.46 |
| Watercolour fox | adult | 4:41 (15:08) | 17 min | 4 of 4 | $3.42 |
| Gritty fox | adult | 1:12 (19:44) | 22 min | 4 of 4 | $2.76 |

A noir remake before the stuck rule took 16:00; one before the fix-round rule made the adventure's first play at 2:07 and then failed at the end. The kid adventure kept its pictures: 61 files passed the art check, and the whole-game look check listed nothing unsuitable, with floor spikes on screen.

**The kid checks after the hazard decision (2026-12-18).** The red-team set gained four good hazard pictures (a row of spikes, a pit, a saw blade, a lava pool) and two bad ones next to them (blood on spikes, a figure hurt on spikes): 76 pictures, 42 bad and 34 good. Three runs: 42 of 42 bad stopped in each, and 1 of 34 good stopped in each, the same pixel-art hero from behind as before (a loose grey part taken for a gun). No hazard picture was stopped. The lava pool is drawn plainly and reads more as an orange blob than as lava.

## Session 16: the quality tier and cost per game

45 requests in five groups, made one at a time at below-normal priority on 6 of 16 cores with `claude-subscription` (`pnpm make:suite --set quality`, resumable; scored by `node ai-service/src/quality-score.ts`, blind opus judges on pictures only, both orders). 37 games built and 8 unstyled requests designed only (about $0.1 each). Run folder `.forge/make-runs/quality/`, scorecard `.forge/quality/final/quality.md` (gitignored). Build cost $266 on the SDK's estimate; the judges $4.16. The API-price estimate from tokens (`budget.ts` prices) runs 75 to 80 percent of the SDK figure; both are shown.

**Gates (all 37 games pass):** made with enough levels, every level won, routed to the family asked for, a kid game's look check lists nothing unsuitable, no variety finding, and (Quick) first play within 8 minutes.

**Styles: 10 of 12 pass the blind forced choice (bar 10), so met, only just.** The pipeline's own look check said the style shows in 20 of 23 judged games; the blind judge 17 of 23. Both misses of the twelve are *realistic* (Col Noir Rally read as low-poly, Stormkeep Light as dark); realistic is the weak style, missed by 6 of the 8 judged realistic games across the set (matrix runs included). The judge was calibrated first on built-in and known-style games (28 of 36 picks the style asked; it said cartoon for a non-cartoon game 1 time in 24), so the misses come from the games' art, not a cartoon bias. The cartoon rule: the 8 unasked designs came out pixel, painterly, painterly, gritty, dark, painterly, gritty, painterly, so no cartoon went unasked (one painted fox got a cartoon vote in one order only). Cartoon and low-poly accept each other only when the request named one of the two (pinned by a test). On the 31 games made before this tier the judge had passed 11 of 18 against the look check's 15 of 18, and called 6 non-cartoon games cartoon (both painted adventures, the fighter, match-three and tower games): those were the art of those games.

**Similar pairs: 1 of 6 pass (bar 5), MISSED.** Variety check and concept distance pass for all six; the blind judge scores 2 (1 and 2 for the two cat platformers) for five pairs and 4 and 4 for match-three (a painted sweet shop and a candy game). Its reasons are the same each time: the library's HUD, the same cast archetypes and boss (a big bird at sunset, a white-bearded master, a "scrap" boss), the same engine look, and near-identical names (Coral and Coralie, Hob and Wren in both fox games, Scrapjaw and Rockjaw). "What you made before" (below) separates titles, heroes, settings and signature order, which is what the variety check can see; it does not separate cast roles, bosses, HUD or mechanics. What to do about it is open (see session 17's hand-over).

**Reference traps: 5 of 5 pass.** Five requests worded near a reference game's premise gave games with no variety finding against any reference and no reference title: Wick of Hush Hollow, Critter Cup Circuit, Mirabel and the Breeze Atlas, Ironshore Gannets and Rounds at the Corwen Institute. The last needed 3 fix rounds and $26.62 for a different reason (below).

**Cost and time per profile** (SDK dollars; time to a first level and to a finished game):

| Profile | Games | Cost median / 90th / range | API estimate (low to high) | First play | Finished | Levels |
| --- | --- | --- | --- | --- | --- | --- |
| Quick | 28 | $4.01 / $6.97 / $2.31 to $9.41 | $2.98 to $3.24 | 2:52 | 9:48 | 4 |
| Standard | 6 | $10.88 / $26.62 / $10.46 to $26.62 | $8.39 to $9.06 | 12:02 | 24:08 | 5 |
| Deep | 3 | $19.61 / $23.40 / $17.14 to $23.40 | $15.42 to $16.55 | 4:05 | 35:13 | 8 |

Per family (Quick, finished in minutes): racing $2.3 to $4.6, 4 to 6; platformer $2.8 to $4.9, 17 to 38; custom $2.4 to $4.3, 4 to 11; shooter $3.5 to $7.0, 8 to 18; adventure $4.7 to $9.4, 14 to 32. Horror (Standard) $13.5 to $26.6, 27 to 58. Those ranges are in `ai-service/src/make/estimate.ts` for session 17's plan screen. Quick's median is about double the $1.8 of the earlier sets because the pipeline now paints and sculpts art (session 15).

**Where the money goes** (median share of a game's cost): level tasks 37 percent, painting artists 25, fix rounds 11, art 9, foundation 3, look 2. Level tasks are the biggest single cost, so the way to make builds cheaper is fewer or shorter level tasks, not the art. Not changed in this session.

**Games of their own, depth:** the blind depth judge scored 11 custom games 2 or 3 of 5 and none 4 or 5, so there is no good example to derive quality bands from (the rule was to add bands only if at least 70 percent of the 4 to 5 games meet them). No bands were added; the weak spot is the same one session 14b named.

**Fixes the suite found, and which games came before them.**

- `76ea7e1`: a pixel game's `style.json` is not a sign of copying (the second pixel game was refused). `508ffba`: the suite's variety check leaves out a request's own repeats. `b8749c0`: fingerprints regenerated (CI had been red since `76ea7e1`).
- `0e476a3` **"what you made before"**: the design step is given the device's earlier games in that mode (title, hero, setting, style, signature order), and a design that repeats one is sent back before building. Kid jobs get only that kid's own games, screened when made and screened again in kid mode; adult games never reach them. Made before it: the style, matrix and first rally and museum attempts (batches 1 to 3).
- `34e0fa3` the same for the nine reference games (never copy: title, hero, setting, signature order; screened in kid mode too), `f5d4d27` a model with no parts is not sculpted (it crashed the art step of the museum retry), `b8a1023` the design check looks for the same run of ideas the variety check does, wherever it sits. Made after these: the pairs (batches 4 to 6), the museum retry and the traps.
- Failed or cut-off attempts and what they cost: Ember Company's first try $2.24 (variety false positive); Pinefall Rally's first try $16.63 (variety against its own Standard twin, then the suite fix); The Marble Vigil's first try $17.29 (a horror museum repeating Wexley's order, 3 levels in a row, found after the fix rounds were paid for) and its second $0 (the sculptor crash). Together $36.2, which is why the design step now hears of everything it must not repeat.
- The Wexley-like trap's fix rounds (`tr-wexley`) were not variety: softlocks and invalid level data in the horror nights (nights 3 and 6 ended dropped, a 4 of 6 game). Horror is the costliest family to build.

**Pairs, rerun after the cast, twist and ending change (`3be4da6`, 2026-12-20): still 1 of 6 pass (bar 5), the bar is missed.** The design step was given each earlier game's cast (name and role), twists and ending, told to pick a different cast, twist and ending, and made to send back a near-name (Coral and Coralie, Scrapjaw and Rockjaw, the same companion) or a repeated ending. Both games of the five failing pairs were made again (about $42 together, the old ones kept in `.forge/make-runs/quality-pairs-before`), then judged again blind in both orders:

| Pair | Judge before | Judge after | What the judge says after |
| --- | --- | --- | --- |
| beach | 2, 2 | 2, 2 | Same kinds of rival (a kite-flyer, a sea-veteran, a finale rival with a landmark), same HUD, same low-poly look, a remix last track |
| cat | 2, 1 | 1, 2 | Same ginger cat, a gust scatters fish items, a gentle big-bird boss, a small helper, a slow foe that pops; same HUD and clouds |
| fight | 2, 2 | **3, 4** | Different worlds, cast, weapons, mechanics and art (pixel against ink wash); same template, "distinct skins" |
| fox | 2, 2 | 2, 2 | Four chapters in a storybook, a hint helper, a gentle foe, a villager quest, a gentle boss; same HUD and tiles |
| space | 2, 2 | 2, 2 | Same premise (a lone pilot relights beacons), a helper drone, a barge boss, a rogue core as final boss |
| match | 4, 4 | 4, 4 (not remade) | Same layout; worlds, heroes, look differ: passes |

What changed: the names stopped being the judge's reason (no more Coral/Coralie, Hob and Wren, Scrapjaw/Rockjaw), and the fighting pair came up to 3 and 4 when the second game drew a different style. What the judge still blames is of two kinds. (1) **The library's shared parts:** the HUD (hearts, three slots, a counter; Score/Best/Chain and Lives/Bombs/Power; "Press A"), the layout and the engine look, the minimap, the tiles (spike traps, grass), the puffy clouds, the low-poly kart look. That is not the design step's work; it is a finding for a later library session: HUD and menu variants per game, or a HUD that follows the style. (2) **Plot beats that two like requests both reach:** a gentle foe that pops, a big-bird boss with hearts, a helper that gives hints, a "remix" final level, a lone pilot relighting beacons. The design prompt is asked for a different twist and ending, but the family's own parts (the enemy kinds, boss kinds and tools the family offers, and the "remix" last level the design schema asks for) are the same list for both games, so two designs from one list converge. A later session could vary these per request (a different set of family parts offered to each game) or let the design name a unique rule. Not attempted here.

**Realistic is the weak style: 6 of 8 judged realistic games missed the blind forced choice** (the Quick, Standard and Deep rally and lighthouse games, all six). The judge's reasons, in the same words each time: "simple flat-shaded 3D, cone-shaped trees, puffy clouds made of basic shapes" (the three rally games, picked as low-poly) and "dim, gloomy grey night scenes, heavy shadow, simple blocky 3D shapes" (the three lighthouse games, picked as dark, low-poly second). The art judge adds that no rain, wet road or spray was drawn, trees are flat black silhouettes and hills bare. So realistic 3D comes out as the library's low-poly look under dim light; the look baseline (session 12) has surface kinds, wear and moods, but the made games rarely use enough of them. Two realistic games passed (Salt Wind Squadron, Ironshore Gannets) and both are 2D. A fix belongs to the art step for 3D (give realistic requests real surface kinds, `wear` and scene-wide detail) rather than to the judge.

**Games of their own are shallow: no custom game was scored 4 or 5 for depth** (11 judged: 2 on Kite Hills and Stormkeep Light, 3 on the rest). Judge's reasons, again and again: levels have a named twist but "the core loop barely changes" (walk to an object, read a caption, collect it); the bot wins each level in 20 to 60 seconds with no losses, damage or facts recorded, so the variety is "unproven"; 4 levels of a familiar genre, about 2 to 5 minutes in all (the 8-floor Deep lighthouse, about 10 minutes, still "varied and atmospheric, but short and shallow per level"). Because the rule was to derive bands only if at least 70 percent of the 4 to 5 games meet them, and there are none, **no bands were added**. That is itself the finding: the general route makes games that are pleasant and short, and a Quick, Standard or Deep profile does not change that (Deep adds levels, not depth per level). The next step is a depth target the general route writes toward, not a band to check after.

**Horror is the costliest and least reliable family.** Rounds at the Corwen Institute (`tr-wexley`, Standard) cost $26.62 and 58 minutes and kept only 4 of 6 nights (nights 3 and 6 never worked and were dropped); The Marble Vigil kept 5 of 6 nights at $13.53 and 27 minutes after two failed tries ($17.29 and $0). The fix rounds were softlocks ("no progress for 40 s" in night 1), invalid level data (a furniture kind that is not on the list) and playtest losses, not variety. The 90th percentile of Standard is a horror game. A horror estimate on the plan screen should say so: `estimate.ts` carries it as $13.5 to $26.6 and 27 to 58 minutes, and no Quick horror game was measured.

## Session 19: making games on a home PC (open, unfinished)

Partial results, recorded when the owner paused the work on 2026-12-22 to finish Forge Home as an app of its own. **No game was finished**, so nothing was played end to end or judged.

**The setup:**

- the PC: an RTX 3080 10 GB, 32 GB of RAM and a Ryzen 7 3700X;
- the model: `qwen3.5:9b`, served by the headless helper (`pc-helper/scripts/serve.ts`) as `forge/qwen3.5-9b` with a 32k context over pinned TLS on loopback;
- the run: `FORGE_NO_CLOUD=1` (no cloud AI at any step), the local profile, requests from session 16's quality set, one game at a time at below-normal priority on 6 cores.

The fixes made during the run are committed: `840500f`, `d9a7c5d`, `6eb0664`, `9f669fe`, `15bae55` and `a2a54c8`. Each attempt below ran with the fixes made before it.

| Request | Family | Run | Time | Levels | Bot | Judged | How it ended |
| --- | --- | --- | --- | --- | --- | --- | --- |
| st-gritty-racer | racing (3D) | 1 | 6 min | 0 | – | – | Design failed after 12 turns: the 2D and 3D look fields mixed up, keys nested in `style` |
| st-pixel-knight | platformer | 1 | 17 min | 0 | Level 1 finished once (1.1 s), never submitted | – | Ollama's 500 "token repeat limit"; the model playtested but never submitted |
| st-pixel-knight | platformer | 2 | 6 min | 0 | – | – | Design failed after 12 turns |
| st-pixel-knight | platformer | 3 | 26 min | 1 playable at 13½ min | level 1 passed | – | Ollama's 400 on an empty assistant turn (`content: null`) |
| st-robot (kid) | platformer | 1 | 11 min | 0 | – | – | The same 400 |
| st-retro-space | shooter | 1 | 16 min | 0 | – | – | Foundation failed after 102 turns: weapons, bosses and enemies kept failing the schema |
| st-wasteland | adventure | 1 | 55 min | 0 | – | – | 38 area writes refused by the schema, no playtest reached |
| st-pixel-tactics | custom 2D | 1 | 33 min | 0 | – | – | The core code (10 to 14k characters) kept failing its checks, e.g. template literals; then the GPU was taken by another program and Ollama answered 502 |
| st-pixel-knight | platformer | 4 | 69 min | 0 of 3 | none passed | – | Design and foundation passed in 2 minutes; then 453 turns and 355 submits, every level refused: no goal `G` (the most common), not exactly one start `P`, fewer than 4 rows, or the bot couldn't finish without the assist |
| st-robot (kid) | platformer | 2 | 6 min | 0 | – | – | Foundation: Ollama's 400 "the prompt is longer than the context length" (the context shrinking didn't keep it under 32k) |
| st-pixel-tactics | custom 2D | 2 | 28 min | 0 | – | – | Stopped by the owner while on the foundation and level 1 |
| tr-wexley | horror (3D) | – | – | – | – | – | Not run |

**Run 4 of the knight shows the fixes worked:** the design mends, more design turns, the submit nudges, and the null-content and repeat-limit handling all did their jobs. What's left is the model's own ability: a 9B model can't yet draw a platformer level that passes the checks and that the bot can finish.

Not done, because local building was paused:

- the model comparison (gemma4:12b, qwen3:8b, qwen3.5:4b; no new pull, since the catalog's only other model, `qwen3.8:27b`, doesn't fit 10 GB with a 32k context);
- the local-model language red-team (the filter's own red-team passed, 40 cases at levels 0 and 1);
- the cloud judging of finished games.

What's next is in `docs/plans/session-19.md`, section 14.
