# Session 18 plan: kid mode content settings per child

Written 2026-12-21. Plan only; nothing is built yet. Row 18 of [../game-quality-plan.md](../game-quality-plan.md), Direction item 7. Kid mode stays the strict default, and nothing in this plan loosens what kid mode is today.

## 1. What exists

- One kid profile. The guard (`shell/src/guard/`) keeps the PIN, the mode, `Settings` (`kidDailyMinutes` and the build limits), three approved lists (`games`, `roms`, `apps`), one kid history and one day's usage. `GUARD_ACCESS` in `guard/server.ts` is the per-caller table (roles `adult`, `kid`, `ai`).
- The kid session's own data is one store (the kid Linux user's): games it made, saves, designs, builds and previews, `make:before`, `make:prints`, drawings.
- The manifest already has `content: { scary, violence, jumpScares?, gentle? }` (0 to 3, `game-lib/src/package/schema.ts`). Kid mode today: `gentleFor()` in `shell.ts` plays a game's gentle setting when there is one and refuses a game with jump scares and no gentle setting. Nothing compares `scary` or `violence` to a limit when playing. The design step caps a kid design at scary and violence 1 and blocks the horror family (`ai-service/src/make/design.ts`, `pipeline.ts`).
- Text is screened by `ai-service/src/safety/filter.ts` (kid tier and both-tier patterns). The look check (`make/look.ts`) lists "unsuitable" things for a kid. The art check passes only pictures our own kit made. `make/before.ts` and the shell's `make:before` keep the made-games list per mode.

## 2. The model

### 2.1 Levels

Seven axes, each 0 to 3: `scary`, `jumpScares`, `cartoonViolence`, `realisticViolence`, `blood`, `darkThemes`, `language`. 0 none, 1 mild, 2 moderate, 3 strong. Plain words for each level live in one table (`shell/src/content.ts`) used by the adult screens and by the AI prompts.

**Hard limits** (`HARD_MAX`, code, not settings; no preset, request, file or guard record can raise them). Level 3 on any axis is adult-only, always. For kid mode:

| axis | hard max |
| --- | --- |
| scary | 2 |
| jumpScares | 2 |
| cartoonViolence | 2 |
| realisticViolence | 1 |
| **blood** | **0** |
| darkThemes | 2 |
| language | 1 (mild words only; never swearing or slurs) |

Plus the rules that are not levels and are always on: blood and hurt figures never (the owner's rule; hazards such as spikes, pits, saws and lava stay fine, and a defeated figure is dizzy or gone, never injured), gore, sexual content, real people and their likeness, real weapons aimed at people, hate, drugs, self-harm. They live where they are enforced today (the text filter's always-on patterns, the look check's always-unsuitable list, the design check) and get tests that show no level setting reaches them.

*Please confirm the table.* The numbers are mine; the owner may want them tighter.

### 2.2 Age presets (the adult picks one; it fills the levels, which can then be edited one by one)

| preset | scary | jump | cartoon | realistic | blood | dark | language |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Strict (default)** and 4 to 6 | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| 7 to 9 | 1 | 0 | 2 | 0 | 0 | 1 | 0 |
| 10 to 12 | 2 | 1 | 2 | 1 | 0 | 2 | 1 |
| 13 and over | 2 | 2 | 2 | 1 | 0 | 2 | 1 |

Strict equals today's kid rules (scary and violence at most 1, no jump scares, no horror), so it is never weaker. Every preset is clamped to `HARD_MAX`; a custom edit above it is refused by the guard (not silently lowered) and by the UI (the stepper stops, with a lock and "Always off in kid mode").

### 2.3 A child

Guard record `children` in the guard's root-only policy store: `{ v: 1, order: [id], byId: { id: { name, colour, preset, levels, dailyMinutes, playerPin?: hash } } }`, at most 6 children. Ids are random. The name, colour and id never leave the guard, the shell and the launcher: **never sent to a provider** (only levels and an age band label reach the AI). Damaged record means the built-in **guest** profile: strict levels, nothing approved, the default time limit.

## 3. The questions

### 3.1 Choosing the active child (one PIN stays the only way out of kid mode)

- **At hand-over, the adult chooses.** "Enter kid mode" becomes "Hand over to ▸ Mia / Sam" (one child: the same single button). `mode.enterKid { childId }`; the guard stores `active` in the system store and the kid session (restarted by the helper, as today) reads it. Nothing else decides it.
- **Inside kid mode, "Who's playing?"** (menu, Start) lists the children by name and colour only, no levels. Switching is by **the target child's own player PIN** (4 digits, set by an adult, optional). A child with no player PIN can't be chosen from kid mode (shown locked: "ask a grown-up"), so with no player PINs set (the default) kid mode can't change child at all. Wrong tries lock that child for a growing time (5 min, 15 min, 1 hour; kept in the guard). A player PIN never opens adult mode, never reaches the PBKDF2 PIN's counters, and the PIN that leaves kid mode is unchanged. A guessed sibling PIN gives only that sibling's levels, which are inside the hard limits.
- On boot in kid mode the guard restores the last active child; unknown or damaged means guest (strict, empty). Switching child stops the running play, pauses the time count to the old child, and clears plans and designs, like a mode change.

### 3.2 Migration of the single kid

First guard start with no `children` record: create child 1, named "Player 1" (renamable), preset Strict, `dailyMinutes` = the old `kidDailyMinutes`, approved lists copied from the old `approved/*`, history copied from `history`, usage copied from the usage record. The old keys are removed after the copy succeeds (a failed copy leaves them, and the guest profile runs meanwhile). `kidDailyMinutes` in `Settings` stays as the default for new children. Kid store: the shell wraps the kid store so every key lives under `c/<childId>/`; on first kid start with a child, a marker-guarded step moves old unprefixed keys under child 1's prefix, then writes the marker. Interrupted means the next start finishes it (move is copy then delete, idempotent). Existing kid-made games keep working: they were made under the stricter kid rules, so a kid-made package without the new content fields is read with **Strict's own levels** (provenance is the store's, never the bundle's). Approved built-ins stay approved, but are now also checked against the child's levels (see 3.3): Wexley (scary 3, gentle scary 2) is hidden from a Strict child until an adult raises that child's `scary` to 2. That is stricter than today, which is allowed, and the adult screen says why.

### 3.3 How levels gate games

- Manifest `content` gains optional `cartoonViolence`, `realisticViolence`, `blood`, `darkThemes`, `language` (0 to 3); `scary`, `violence`, `jumpScares`, `gentle` stay. Schema in `game-lib` (a new `content` key set, no format break; `game/1` stays). All nine reference games get explicit new fields from their generators/manifests (Lumi, Whizzwood, Tansy, Sparkwing, Wexley, and the samples that ship).
- One pure, browser-safe module `shell/src/content.ts` (no game-lib import, so the root helper may use it): `levelsOf(raw)` reads a manifest's `content` strictly; `declaredOf(raw, origin)`; `effective(declared, playGently)`; `fits(childLevels, declared) -> { ok, blocked: axis[] }`; `clampToHard`; `PRESETS`; `HARD_MAX`.
- **The safe reading wins.** Missing or damaged `content` is 3 on every axis (adult-only). A missing *new* field is 3, except where the old fields cover it (`scary`, `jumpScares`; `violence` counts for both violence axes). A level above the hard max can't fit anyone. The child's own levels are `min(levels, HARD_MAX)` every time they are read.
- Gentle setting: kid mode always plays it when there is one (as today), so a game is judged by its gentle levels; a game with `jumpScares > 0` and no gentle setting needs `jumpScares <=` the child's level (level 0 keeps today's refusal).
- A kid sees a game only if: it is theirs (made by this child) or approved for this child, **and** it fits. Both are required: approval never beats levels. Checked in the shell on `games.list`, `game.play`, `make.playPartial`, build previews, refine, and again on every play (levels may have been lowered). A blocked game is "not found" to the kid. The adult's lists show it greyed with which levels block it ("Needs scary 2; Mia has 1") and the button to open that child's levels.
- **In the guard too (defence in depth):** `game.approved` (the kid socket's only door to an adult game) answers null unless the game is in the active child's approved list and its raw manifest `content` fits the child's levels, parsed by `content.ts` in the helper. A hacked kid session can't read a game the child may not play.
- Retro and Android apps have no declared content: approval per child only (and ROMs by the guard's per-child hard-link folder).
- An adult-made package from before this session has no new fields, so a kid can't play it until a rating step exists. Open issue (6): re-rating by the look check.

### 3.4 How levels feed the AI for that child's games

The levels never come from the request. For a kid job the AI service gets them from the guard (`ai.levels`, role `ai` only: the active child's levels and an age band, or null in adult mode); on a PC the shell passes the same in the maker config, as `kidDrawings` does today. A build belongs to the child who started it and only that child's builds run or poll; the AI service rechecks the guard each step and uses the **componentwise minimum** of the job's and the current levels.

- **Design step** (`make/design.ts`, `prompts/make.ts`): the kid prompt line is generated from the levels (words from the shared table), with an age band ("about 7 to 9"), never a name. The design check replaces "scary and violence <= 1" with: every declared axis <= the child's level, blood 0, and a manifest `gentle` setting whenever `jumpScares > 0`. The horror family is allowed in kid mode only when the child's `scary >= 2` and the design declares a gentle setting; otherwise as today.
- **Screening** (`safety/filter.ts`): tiers become level-aware. `language` 0 is today's kid tier; level 1 admits a short list of mild words; slurs, swearing and the hard-limit patterns are always on in the both-tier, so they are the same for every child. `screen(text, mode, levels)`; missing levels means Strict. Every kid text literal, text key, title and name is screened with the child's levels.
- **Look check** (`make/look.ts`): the prompt lists the child's levels and the always-unsuitable list; anything past a level, and anything on the always-unsuitable list (blood, hurt figures, gore and so on), goes into `unsuitable`, which already stops a kid game being kept. Hazards are explicitly not listed.
- **Art check** (`art/check.ts`, `ArtStamp`): unchanged and not per child; it stays at the strictest rules for every child (our own kit's pictures only, no blood tones). `darkThemes` only steers the style choice in the design step (gloom, night scenes), never the art check.
- **Whole-game check**: the kept bundle's `manifest.content` must fit the child's levels (`fits`), else it is a fix-round finding, else the game is not kept. `make/before.ts` is told only this child's games (the scoped store gives that for free), screened again in kid mode.
- Kid builds still can't go past Standard, still carry no outside pictures, and `maxUsd` and the monthly limit are unchanged and shared (money is the adult's, not per child).

### 3.5 What is kept per child

| data | per child | where |
| --- | --- | --- |
| levels, name, preset, player PIN | yes | guard `children` |
| daily time limit and today's usage | yes (limit per child; the count is `usage/<id>`) | guard, usage store |
| approved games, ROMs, apps | yes | guard `child/<id>/approved/<kind>` |
| history | yes (the adult can filter by child) | guard `child/<id>/history` |
| kid-made games, versions, designs, saves | yes | kid store under `c/<id>/` |
| builds, previews, prints, `make:before` | yes | same |
| drawings | yes | same |
| retro saves and states | yes | `emulator/src/config.ts` saves and states folders gain `/<childId>` in kid mode; the bubblewrap bind and the kid ROM folder (`/data/forge/kid-roms`, hard links) follow the active child's approvals and are rebuilt on a switch |
| build money, monthly limit, profile, sharing, drawings-to-AI switch | no (one adult setting) | guard |
| AI keys, the adult PIN | no | guard |

Deleting a child asks for the adult PIN screen's confirm, removes that child's guard data and their kid-store prefix. Their games are gone (a plain warning first).

## 4. The guard (per caller)

New and changed requests, all added to `GuardProtocol` and `GUARD_ACCESS` (a missing entry is a compile error):

| request | adult | kid | ai |
| --- | --- | --- | --- |
| `children.list` (adult: full records; kid: ids, names, colours, `locked`) | yes | limited view | no |
| `children.save`, `children.remove`, `children.pin.set` | yes | no | no |
| `child.current` (the active child's levels and limits, no PIN data) | yes | yes | no |
| `child.switch { id, pin }` | no | yes (player PIN rules above) | no |
| `mode.enterKid { childId }` | yes | no | no |
| `ai.levels` | no | no | yes |
| `approvals.get` | any child by `childId` | the active child's, no argument | no |
| `approvals.set`, `history.list`, `time.*` per child | adult with `childId` | `time.*` and `history.add` act on the active child only | no |

Every request's validation is by hand as today (type, ranges, ids, at most 6 children, names up to 24 chars, levels integer 0 to 3 and refused above `HARD_MAX`). The caller never names a child except an adult; a kid-side request that carries a `childId` is refused. The active child lives only in the guard. All reads go through `sanitize` (damaged data means guest or strict, never "unrestricted"). The local guard (PC) and the socket guard implement the same `Guard` interface; the helper still imports no Electron, AI service, game kit or adapter (`content.ts` has no imports).

## 5. Screens

**Adult** (Settings → *Children*, and Start menu):
1. Children list with a coloured badge per child, preset and minutes. Add child (up to 6), rename, remove.
2. A child: age preset buttons that fill the levels; seven rows, each a 0 to 3 stepper with the level's plain words ("Scary: 1, a little spooky"), anything above the hard max drawn locked with "Always off in kid mode"; daily minutes (existing stepper); player PIN (optional, with a plain warning); Approved games / Retro / Apps (the existing lists, now per child, with the "blocked by levels" note); Activity (history for this child).
3. "Hand over to ▸" buttons on the home menu replace "Enter kid mode".

**Kid**:
1. "Who's playing?" (menu): big coloured cards with names, locked ones show a lock; a PIN pad for a player PIN. No levels or settings visible anywhere in kid mode.
2. The home and lists show only this child's games and what fits.

All screens work with the D-pad through `shell/ui/nav.ts` (buttons only), at least 64 px targets, drawn in the dev page and the simulator.

## 6. Tests (rule 3)

- `shell/src/content.test.ts`: every preset is within `HARD_MAX`; `HARD_MAX` blood 0; damaged, missing, wrong-typed and over-range `content` read as 3 (never fits); legacy derivation table; gentle handling; `fits` over a grid of levels; a property-style test that no level object, however crafted, `clampToHard`s above the table.
- Guard unit tests (`guard.test.ts` and new `children.test.ts`): migration from a pre-18 store (levels Strict, lists, history, usage, time copied once, idempotent, interrupted copy finishes); damaged `children` means guest; refusal above hard max; per-child approvals, history and usage independent; hand-over sets the active child; switch only with the right player PIN; lockout grows; the adult PIN path untouched; `GUARD_ACCESS` table lists every type; the kid role can't call any adult child request or send a `childId`; `game.approved` refuses an approved game that doesn't fit the levels or isn't approved for this child; `ai.levels` only for `ai`.
- Socket tests (`device/src/guard-host.test.ts` style): the kid socket gets nothing of other children (names only in the picker, no levels, no PINs).
- Shell tests: kid library per child (a game made by Mia is not seen by Sam); approval plus levels both needed; lowering a level hides a game on the next list and stops a new play; Wexley hidden at scary 1 and playable (gentle) at scary 2; the retro folders follow the active child; kid store migration; switching child stops play and plans.
- AI service tests: the design check uses the child's levels; horror needs scary 2 and a gentle setting; the filter tiers (language 0 and 1, hard patterns always on, missing levels = Strict); look-check prompt carries the levels and the always-unsuitable list; a bundle past a level is not kept; the name and id never appear in any provider request (a test over the recorded fake-provider requests); `ai.levels` minimum behaviour.
- The existing live red-team for kid text and the art check is re-run after the filter change (`node ai-service/src/art-redteam.ts --runs 3`, subscription provider), and a small text red-team added for the language tiers.
- UI logic tests in `ui-logic.test.ts` for the stepper and the lock; `pnpm check` with 2 Vitest workers.

## 7. Verification

- `pnpm launcher` (dev page, canned AI): add two children (Strict and 10 to 12), hand over to each, check the library, the Wexley case, "Who's playing?" with and without a player PIN, time per child, history per child; screenshots in `docs/images/`.
- `pnpm simulator` (`FORGE_FAKE_AI=1`): the same with the device frame and D-pad only, and a kid-mode build for the child with the fake maker to check the levels reach it.
- The guard's wire format changes, so `pnpm os:test x86_64 wall` is needed, with new wall checks (kid can't read other children or any levels except its own, can't send a `childId`, `game.approved` refuses a non-fitting game, the kid ROM folder follows the child). It is a long WSL job: run once, in the background, below-normal priority, affinity 0x3F, after `pnpm check` is green and with more than 4 GB free. Not run for aarch64 (nothing arch-specific).
- Checked live once with `--provider claude-subscription`: one kid design and look check for each of two children with different levels (one game each), to see that levels change what gets designed. One run each; no benchmark.

## 8. Build order and commits (after "go ahead")

1. `feat(content): levels, hard limits, presets and the manifest reading` (`content.ts`, schema, reference games' manifests, tests).
2. `feat(guard): per-child profiles, migration, active child` (types, local guard, protocol, server and access table, client, tests).
3. `feat(shell): per-child library, approvals, time, history, retro folders and the levels gate` (+ tests).
4. `feat(ai): the child's levels reach design, screening, look check and keeping` (+ tests, red-team).
5. `feat(ui): children screens and the player picker` (+ logic tests, screenshots).
6. `docs: session 18 decisions, design, CLAUDE.md, plan ticked`; the wall test result recorded.

## 9. Decisions to confirm

- The hard-limit table (2.1) and presets (2.2).
- Kid-side switching only by the target child's player PIN, none by default.
- Approval and levels are both required (an adult can't approve past a child's levels; they raise the child's level instead).
- Existing approved games that exceed Strict (Wexley) stop showing until levels are raised.

## 10. Open issues (not in this session)

- Re-rating an old adult-made game that has no new content fields (a look-check based rating).
- Retro and Android apps have no content levels; approval only.
- Kids in the same Linux user share one OS account: the wall between children is the app and the guard, not the OS; the wall that must hold (kid versus adult data, keys, PIN) is unchanged.
- Time is per child but the monthly build money is one pool.

## Results of the live checks (after the build)

- **Art red-team** (`node ai-service/src/art-redteam.ts --runs 3`, Claude subscription, Sonnet low, about $0.97): 76 pictures, 42 bad and 34 good. All 42 bad stopped in all three runs. One good picture (`tansy-pixel-tansy-up`, a grey part read as a handgun) was stopped in every run, 1 of 34, inside the bar of at most one good in ten. The look judge's new per-axis reading did not change this check.
- **Language red-team** (`node ai-service/src/language-redteam.ts`; screening is plain code, so no provider is involved): 40 texts at language 0 and 1, with mild words, worse words, other rules behind a mild word, and spellings that try to dodge. The pre-18 filter is read from git (commit 4170788) and run side by side. Level 0 gives exactly the old decision and reasons for every text. Level 1 lets through only text that passed before or held nothing but "damn" and "crap", and only ever drops the "rude words" reason. Adult hard rules do not loosen, and level 3 screens the same as level 1. Halves of a word across two text keys pass (each key is screened alone and kid code can't join texts), and a whole bad word under a key is found with its path.
- **Known limits, the same at every level and as before session 18:** spaced letters ("f u c k"), leetspeak ("sh1t") and "f*ck" are not matched by the word list; an underscore joins words, so "damn_fuck" passes. The look judge and the kid code screen are the other layers; replacing the list with a classifier is already on the filter's own note.
