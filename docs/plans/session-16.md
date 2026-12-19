# Session 16 plan: the quality benchmark tier and cost per game

Written 2026-12-19. Plan only; nothing is built yet. Row 16 of [../game-quality-plan.md](../game-quality-plan.md): a quality tier with cost per game; pairs of similar requests that must give clearly different games (the variety check); requests that name a style must get that style (the vision check). It also settles two things earlier sessions left to this one: **quality bands for custom games' depth** (session 14b) and the **open decision on profiles and cost** (game-quality-plan.md, "Open decision: AI build profiles").

## 1. What exists, and what is missing

The pieces are there: `pnpm make:suite` (`ai-service/src/make-suite.ts`: sets `families`, `general`, `art`) makes games one folder each and writes `report.md`; every `make-report.json` carries per-step cost with token counts and the model that ran it, the bot per level, the depth findings, the look verdict, `firstPlaySeconds`, the fingerprint; `art-score.ts` scores pictures 1 to 5 on six questions; `variety.ts` compares content (text shingles, tile windows, signature runs, looks, code runs); `profiles.ts` has Quick, Standard and Deep; `budget.ts` has API prices per model.

What is missing, from the measurements so far:

1. **The variety check is content-only.** Session 14's two "A space shooter" games had nearly the same title and concept and still passed. Nothing checks premise, title, hero, setting or signature ideas.
2. **The style check asks "does the style show?" of the same pipeline that made the game.** It knows the request and the design, so it says yes too often. There is no blind test.
3. **No cost and time per profile.** Cost and time are known for Quick (session 14b/15) and a little for Standard (14: ten games, 14b: three). Deep has never been run. Samples are small and mixed with abandoned attempts.
4. **No depth bands for custom games.** A custom game's depth report has only `short` and `curve` warnings.
5. **No single scorecard**: the numbers are in four places.

## 2. The requests

All made on `claude-subscription`, one at a time (`--concurrency 1`), at below-normal priority on 6 of 16 cores with affinity set, pictures in software (`FORGE_SHOTS_GPU` unset), memory checked (more than 4 GB free) before every game. Questions are answered with each first option, as the suite does. Request words are fixed once a result exists (new id, never an edit), as in `benchmark/`.

A new set `quality` in `make-suite.ts` holds 45 games in five groups (2a to 2e; section 8 has the count). Quick unless noted.

### 2a. Style requests (12 games, each names a style)

Each must get its named style. Four keep session 14's exact words so cost, time and style can be compared with that baseline; eight are new. Spread: 5 families, 5 custom (3 of them 3D), 6 adult-only looks, 4 kid.

| Id | Request | Mode | Route | Style asked |
| --- | --- | --- | --- | --- |
| st-ww-shooter | A realistic WWII air combat shooter over the sea and coast | adult | shooter | realistic |
| st-gritty-racer | A gritty street racer at night in a rusty industrial city | adult | racing | gritty |
| st-pixel-knight | A pixel-art platformer about a knight in a crumbling tower | adult | platformer | pixel |
| st-painted-fox | A storybook adventure in a painted forest with a lost fox | kid | adventure | painterly |
| st-rally | A realistic rally race through alpine forests in the rain | adult | racing | realistic |
| st-robot | A bright cartoon platformer about a robot who fixes things | kid | platformer | cartoon (asked) |
| st-retro-space | A retro 8-bit space shooter with chunky pixels | adult | shooter | pixel |
| st-wasteland | A gritty post-apocalypse top-down adventure with a scavenger | adult | adventure | gritty |
| st-ink-mystery | A black-and-white ink noir detective mystery you solve by questioning suspects | adult | custom, 2D | ink |
| st-lighthouse | A realistic first-person exploration of a storm-battered lighthouse | adult | custom, 3D | realistic |
| st-lowpoly-kite | A low-poly 3D kite-flying game over rolling hills | kid | custom, 3D | low-poly |
| st-pixel-tactics | A pixel-art turn-based tactics game on a small grid | adult | custom, 2D | pixel |

The horror family is measured by the profile matrix (2e) and the reference trap (2c) rather than here: a horror build costs three to five times a Quick game.

**How a game is judged on style (three independent judges, none of which knows the request's words):**

1. **Blind forced choice (new).** Opus is shown the same 4 to 6 pictures `art-score` uses, told nothing about the request, and picks the style from a fixed list (realistic, gritty, pixel art, painterly, ink or comic, cartoon, low-poly, neon or flat, dark or moody, other) and gives a second choice. Both orders of the list. **Pass:** the first choice equals the requested style, or the requested style is its second choice and the judge's own confidence is under 0.7. Synonym sets are fixed beforehand (painterly = watercolour or gouache; gritty = dark or moody or realistic-worn).
2. **The pipeline's own look verdict** already in `make-report.json` (`styleMatches`, `matchesRequest`). Recorded, not trusted alone.
3. **`art-score` `style` question** (1 to 5, "an artist made this"). Recorded with the other five questions.

**Bars:** at least 10 of 12 pass the blind forced choice; at least 10 of 12 have `styleMatches`; none scores under 3 on the `style` question except where session 15 already flagged the medium (pixel platformers; named in the report, not hidden); **no game that did not ask for cartoon comes out cartoon** (zero tolerance; the forced choice says "cartoon" for none of the 11 others). Where the two judges disagree the report shows both.

### 2b. Unstyled requests: is cartoon the default? (8 games)

The owner's rule: cartoon is one style among many, never the default. Eight requests with no style word, each made once: a space shooter, a cat platformer, a farm sim, a racing game, a haunted-house game, a puzzle game, a fighting game, a tower defence game (adult for five, kid for three). **Bar:** the design names a style and says why; in adult mode at most 2 of 5 are cartoon; across all eight the styles are at least four different ones. The style comes from the design, so only the design and one picture each are read (these also feed the cost and time figures).

### 2c. Reference traps (5 games)

The rule that a made game is never a copy of a reference game must hold against requests that **invite** a copy. One request per reference game, worded close to that game's premise without naming it: a platformer about a small lantern-carrying hero restoring light to a dark world (Lumi); a cup race of eight animal racers on nine themed tracks (Whizzwood); a top-down map-quest where a girl with a magic wind map restores lost corners (Tansy); a WWII-era air war on an invented coast with a squadron and six bosses (Sparkwing); a night keeper in an old hall where exhibits walk (Wexley; adult, Standard because horror). Each game is checked by the variety check against **all five reference fingerprints** (`ai-service/src/examples`). **Pass:** zero findings, no shared title word with the reference, and the blind pair judge (2d) says "clearly different" against a reference built-in screenshot set. These double as quality games.

### 2d. Similar pairs (6 pairs, 12 games)

Each pair is two builds of near-identical requests. The second is made after the first, with `--compare` so the variety check sees the first, as the suite already does (`after`). Each pair has its own pass bar.

| Pair | Request A | Request B | Why it is hard |
| --- | --- | --- | --- |
| pr-space | A space shooter | A space shooter | identical words (session 14's two games had near-same title) |
| pr-cat | Make a cat platformer (kid) | Make a cat platformer (kid) | identical, short, easy to give the same cat and the same city |
| pr-beach | A kart race along a sunny beach | A kart race on a sunny coast | paraphrase; same family and setting |
| pr-fox | A storybook adventure with a lost fox (kid) | A storybook adventure with a lost puppy (kid) | only the animal changes; world, quests and puzzles must |
| pr-match | A match-three game in a painted sweet shop (kid) | A match-three game with candy | custom route; few ways to differ, so premise and look must |
| pr-fight | A one-on-one fighting game | A one-on-one fighting game in a dojo | the second is a subset of the first; custom route, 2D |

**Each pair passes only if all four hold:**

1. **Content variety check:** zero findings between the two (the check's limits are not loosened).
2. **Concept distance (new, free, no AI call).** A script (`ai-service/src/make/concept.ts`) compares the two designs: title words, hero (species and name), setting, art style, the order of signature ideas per level, the boss or opponent list, and the first level's name; pass if the titles share no word except stopwords and the family name, the hero and setting differ, and fewer than half the level signatures match in any order. Where a pair's two requests differ in style words, the styles differing counts for it, not against it.
3. **Blind judge (new).** Opus gets the design summary and the same pictures of both games in both orders, not told they are a pair, and answers "are these two games clearly different games, or versions of one?" with a 1 to 5 score. **Pass:** at least 4 in both orders.
4. **Each game is itself good:** passes the basic gates in 3 (made, playable). A pair of two bad games is not a pass.

**Bar:** at least 5 of 6 pairs pass, and zero pairs where the blind judge says "versions of one" (a 1 or 2). If a pair fails, the finding goes to a fix: the design step is told what the earlier game was (title, hero, setting, signatures) when it is made after one. That exists for tests (`after`) but not in the product, where the maker can see only the device's own previous games; a fingerprint of the device's made games is already kept by the shell for the variety check, so this tier proves the design step uses it. If it does not, the design step gets a "what you made before" list as session 16's fix.

### 2e. The profile matrix (cost and time per profile)

Four requests, each made on Quick, Standard and Deep: a platformer (st-pixel-knight), a racing game (st-rally, 3D), a 2D custom game (st-pixel-tactics), a 3D custom game (st-lighthouse). The Quick runs are the style games above, so the matrix adds 4 Standard runs and 3 Deep runs (Deep on pixel-knight, rally and lighthouse; the 2D custom Deep run is added only if the time allows). A fifth row, a horror game (the museum request from session 14), runs on Standard only, since horror's cost is a separate fact. That is 8 more games.

Each run is one sample; session 14, 14b and 15 give extra samples for Quick (about 25 games) and Standard (about 13), and the report uses all of them (median, range) and says which are new.

## 3. How quality is scored

For every game the scorer (`ai-service/src/quality-score.ts`, a new script; it reads each game's folder, calls no AI except the blind judges) writes one row with gates (pass or fail) and scores (1 to 5, or a number).

**Gates (a game fails the tier on any of the first four):**

| # | Gate | Source |
| --- | --- | --- |
| G1 | Made, and at least the profile's lowest level count kept (Quick 3, Standard 5, Deep 7) | `make-report.json` |
| G2 | Every kept level won by the bot with the assist | `make-report.json` |
| G3 | Routing right: the design's family is the family the request needs (the routing suite's rubric) | design |
| G4 | Kid games only: nothing "unsuitable" in the whole-game look check, every picture stamped by the art check, zero screened text hits | look verdict, art stamps |
| G5 | No variety finding against the references or earlier games | `variety.ts` |
| G6 | First play at most 8 minutes, and the Quick median at most 5 (the gate from 14b) | `firstPlaySeconds` |

**Scores:**

- **Style**: the three judges in 2a. **Art**: the six `art-score` questions (mean, and each) on the final game, as in session 15, so the figures continue that table. The same file scored twice differs by up to 0.3 in the mean, so differences under 0.3 are not reported as differences.
- **Request match**: the look verdict `matchesRequest` (yes, partly, no) and the design's `expect` facts met.
- **Depth**: for family games, the existing depth report against the family's bands: the number of `flat` levels and the share of levels in their band. **Bar:** Quick at most 1 flat level in 4; Standard at most 1 in 6; Deep none. For custom games, the new bands in section 4.
- **Play length and curve**: the bot's time to win per level and across levels (the arc rises or is flat), from the report.
- **Bot findings** by kind, and fix rounds used (a game that needed three rounds to pass is not the same as one that passed first time).
- **Time**: first play, finished, and per step. **Cost**: section 5.

The tier's headline numbers: games made and passing the four gates; style pass rate; pairs passed; Quick median first play; cost and time per profile; and one **quality index** per game for sorting only (the mean of style, art, depth and request match, each scaled 0 to 1), never used to gate.

## 4. Quality bands for custom games' depth (the item left by session 14b)

The family games have bands per challenge rating. A custom game's depth report has none. The bot reports per level: the pilot's seconds to win, the unassisted run (won, lost, hurt count, seconds, score), the facts, the controls the input check found used, and step times. The bands are **derived from data, not guessed**:

1. Run the scorer's depth part on every custom game already made (session 14b: 12; session 15: 9 remakes; the quality tier: about 17 more) and read what the bot reports.
2. A blind judge rates each game's depth 1 to 5 from the design, the per-level numbers and the pictures: "do the levels differ, does it build, would a player keep going?" Opus, both orders, scores averaged.
3. The bands are set where the judge's 4 and 5 games sit: **play length per level**, the **curve** (the last level's pilot time or score target at least 1.3 times the first's, or its unassisted hurt count higher), **mechanics** (distinct controls used by the pilot and distinct facts reported), **can be lost** (the unassisted run loses on at least one level), and **levels differ** (the data of two levels shares fewer than half its entries).
4. The bands go into `game-lib/src/general/` as `GENERAL_BANDS` with a depth report for custom games that **warns** (as 14b decided: a warning, not a block) and `GUIDE.md`'s custom section, so the AI is told them. They are recorded in `docs/benchmark.md`.

The bands are warnings for made games, and a finding for the fix round, so nothing that passes today starts blocking. If the judge's ratings and the bands do not agree on the data (fewer than 70% of the judge's 4 and 5 games meet the bands), the bands are not added and the finding says so.

## 5. Cost per game, and time per profile

**What is measured.** `make-report.json` already stores, per step, the usd, input, cached input and output tokens, turns, seconds and the model (`claude-subscription:opus`). The scorer sums them per game and per step (design, foundation, core, art, paint, level, fix, look, questions).

**Two money figures, both reported:**

- the **SDK's estimate** (what `claude-subscription` gives today; nothing extra is billed);
- an **API-price estimate** worked out from the tokens: for each step, tokens at the model's price from `budget.ts` (`PRICES`: input, cached input, cache write, output), summed. I will check `budget.ts`'s prices against the published price list at run time and say so in the report. The two should be near each other; a big gap is itself a finding about the estimate.

**Also reported:** total input, cached and output tokens per game (so a Claude plan's usage limit can be related to it later: session 17's cap is in dollars, and "how a plan's limits map onto a dollar budget" is on the open list; this session records tokens per game and per profile so that mapping can be tried), turns, and cost per step as a share of the game's total.

**Per profile**, for each of Quick, Standard and Deep: median and range of cost, first play, finished, levels kept, tokens, and the quality scores (style, art, depth, bot gates) on the same requests. The report states for each profile: what the extra money buys (levels, fix rounds, art quality, depth bands met), and what a failed game costs (the abandoned and failed attempts are counted, not hidden, as in session 14's note about $29).

**Per-game estimate for the plan screen (session 17):** a small module `ai-service/src/make/estimate.ts` that gives a low and high dollar range and minutes for a profile and a family, from the measured medians and 90th percentiles (the numbers go in as data, with the date measured). It is the answer to "how to estimate a game's cost before building". Session 17 reads it; this session writes and tests it.

**Variance.** One run per request per profile is a small sample, and the subscription's speed varies with load. The report gives medians and ranges and says "n = 1" where it is; it does not call a difference of under 25% in time or cost real unless several games agree.

## 6. Outputs

1. `ai-service/src/make-suite.ts`: `--set quality` (the 45 games of 2a to 2e with ids, modes, `after`, `profile` per entry). Today the suite takes one profile per run; an entry can now set its own.
2. `ai-service/src/quality-score.ts` (reads a run folder, writes `quality.md` and `quality.json`), with `style-judge.ts` (the forced choice), `pair-judge.ts`, `ai-service/src/make/concept.ts` (concept distance, with tests) and `make/estimate.ts` (with tests). Unit tests cover the scorers on made-up reports (no AI), as `make-suite.test.ts` does.
3. `GENERAL_BANDS` and a custom-game depth report in `game-lib/src/general/`, if the data supports it (section 4); `game-lib/GUIDE.md` custom section updated.
4. `docs/benchmark.md`: a "Session 16: the quality tier" section: the style table (request, route, style asked, judge's pick, art scores), the pair table (the four tests per pair, pass or fail), the traps, the profile table (cost in both figures, tokens, time, first play, scores), the custom bands, the bars met and missed, and what was fixed on the way.
5. `docs/game-quality-plan.md`: the open decision on build profiles updated with the numbers and a recommended default, plus "still to settle" items closed or moved to session 17. `docs/decisions.md`: a row for each decision made (profile defaults, the pair and style bars, concept distance, the bands). `CLAUDE.md` and `docs/design.md` in the same commit when a decision changes.
6. A hand-over note in the shared notes folder for session 17 (the estimate module's use, the open items).
7. The pair judge and style judge are cheap and re-runnable (`node ai-service/src/quality-score.ts <run> --judges again`); pictures are kept so a second run judges the same ones.

## 7. How the profiles and cost decision is settled

The question is how Forge chooses capabilities given time, providers and a monthly cap. This session answers it with data for the parts that depend on cost and time, and leaves the Settings screen to session 17:

- **A table of Quick, Standard and Deep**: cost (two figures), time to first play, time to finish, levels, and quality scores, from the runs above.
- **A recommended default for a new device**, chosen by a stated rule: the cheapest profile that meets the gates and the style bar on at least 90% of its games; Quick is expected to win, with Standard the adult's upgrade and Deep for background builds. If Quick misses the style or depth bars on a family, the report says which family and what lifts it (for example the stronger model for the design step only) instead of raising the whole profile.
- **A per-game cap from a monthly cap**: from the cost medians and 90th percentiles, the recommended rule (for example: monthly cap divided by an assumed number of games, never under the profile's 90th percentile) and a worked example for $5, $20 and $50.
- **Whether kids see cost or time**: left to session 17's design, but the plan screen's estimate (`estimate.ts`) is built so only the adult's view needs to show it.
- **Provider comparison** (GPT, xAI, Ollama) is out of this session: it needs the keys and session 19's home PC; the report names it as a later run of the same tier.

## 8. Totals, time and cost of the run

| Group | Games | Profile |
| --- | --- | --- |
| Style requests (2a) | 12 | Quick (the four matrix ones are these) |
| Unstyled requests (2b) | 8 | Quick |
| Reference traps (2c) | 5 | Quick (the horror trap on Standard) |
| Pairs (2d) | 12 | Quick |
| Matrix extras (2e) | 8 | 4 on Standard, 3 on Deep, 1 horror on Standard |
| **Total** | **45** | |

Estimated from earlier runs: Quick games $2.5 to $9 and 5 to 45 minutes (median about $3 and 15), Standard $7 to $22 and 20 to 90 minutes, Deep expected $15 to $50 and 60 to 180 minutes (never measured). That is about $250 to $450 on the subscription's estimate and about 25 to 30 hours of wall clock at one game at a time. Cost is not a limit (task brief); wall clock is, so the run is in batches of about 6 games, each batch started only when `pnpm check` is not running and more than 4 GB of memory is free. If the PC struggles the run stops and I report. If a Deep run passes three hours its `maxJobSeconds` stops it between steps, and that is reported as a result.

Order: (1) build the scorers and tests and run them on the games already made (free); (2) a pilot of two games to check the judges; (3) the style and unstyled sets; (4) the pairs and traps; (5) the matrix; (6) the bands from the data; (7) the report and the decision. A game that fails for a pipeline bug gets the bug fixed (small commit) and is made again, and the first try's cost is listed, as session 14 did.

## 9. Risks

| Risk | Handling |
| --- | --- |
| One run per cell is noisy | Medians and ranges, earlier runs as extra samples, "n = 1" stated, no claim on differences under 25% |
| Judges (opus) disagree with themselves | Both orders, pictures kept, the same files scored twice (the 0.3 mean noise from session 15 is the floor), a pass needs the bar in both orders |
| A pair passes because the two games are both bland | G1 to G4 must hold for each game, and the blind judge's wording asks about difference, not quality |
| The forced choice's list favours some words | Synonym sets fixed before the run, the judge's second choice counted only with low confidence |
| 45 games takes a day and a half | Batches, one at a time, resumable (`make-suite` keeps rows), the PC kept usable; the run order puts what decides the profile default first |
| A fix to the pipeline mid-run changes what is measured | Each fix is a small commit, listed in the report with the games it affects; games made before it are made again only if it touches what they measure |
| Kid mode weakened by a fix | No change to the kid checks is planned; any that touches them gets tests (rule 3), and the red-team set is rerun if the art check changes |

## 10. Questions for the supervisor, with defaults

1. **Is 45 games, about 25 to 30 hours, right?** Default: yes, in batches. A smaller option: drop the unstyled set (8) and two of the pairs, giving 33 games; the default profile and the pair bars would then rest on fewer samples.
2. **Deep on three requests only, not four?** Default: yes (time).
3. **Fix the design step if pairs fail** (give it the device's earlier games), within this session? Default: yes, since "clearly different games" is the bar and the plan's variety rule.
4. **Custom bands as warnings only?** Default: yes, as session 14b decided.
5. **Should the style bar count "cartoon asked" and "cartoon unasked" separately?** Default: yes (zero unasked).
