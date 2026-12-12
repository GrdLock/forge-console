<!-- Written 2026-12-12 for session 11b from web research; see docs/plans/session-11b.md for what Forge takes from it. -->
# How classic 2D Sonic and Mario build variety and challenge in levels

Research notes for an original 2D tile-based platformer library where an AI writes the levels and kids play them. Only design ideas are taken from the sources, not layouts, characters or art.

The two series use different tools to reach the same place. Mario levels are short and built around one idea that gets taught, varied and twisted, with tight timing and secrets for the curious [1][4][5]. Sonic acts are longer, wider and stacked in layers. Routes at different heights let fast, skilled players stay high while everyone else keeps moving lower down, and rings turn most hits into a lost resource instead of a death [16][17][19][20]. Both series keep levels readable for beginners and add depth through optional routes, secrets and self-chosen challenge rather than a single difficulty setting [6][8][10][11].

Where a point is my own inference rather than something a source says, it is marked *(inference)*.

---

## 1. Multiple routes at different heights

- **Stack routes vertically, not just side by side.** Sonic's large levels interweave paths joined by speed ramps, springs and moving platforms. Switching lanes is common, which teaches players that extras sit off the direct path [16].
- **High route = harder to stay on, often faster, holds the treats.** Rewards on alternate routes are typically items, rings, extra monitors and giant rings [20]. Treat "staying high" as the skill test: one missed jump drops you down.
- **Falling is a soft punishment.** The low route is the safety net: you keep moving, just on a slower or more platform-heavy path. Design so that a mistake moves you down a layer instead of killing you *(inference, consistent with [16][20])*.
- **Don't make the low route a dull default.** A route analysis of Sonic 1 shows that its paths really differ in design (some hidden, some harder, some slower). A strict "top good, bottom bad" pattern is a simplification [20].
- **Use one-way pieces to commit players to a route.** Starlight Zone acts in Sonic 1 have 16 and 21 one-way obstacles each, and its Act 3 offers six real path choices on the main path [20]. One-way gates are how routes split cleanly and rejoin later.
- **Hide some routes entirely.** False walls and crumbling floors lead to "blue" hidden paths in Sonic 1 [20].
- **Rejoin before set pieces and at the goal.** Routes branch for a stretch and then funnel back together, so that every player sees the act's key moments *(inference from [18][20])*.
- **Checkpoint placement can favour or lock out routes.** In Sonic 1 some starposts sit on only one path, so respawning there changes which routes you can take [20].

**What a 2D tile-based library needs for this:** a level made of several horizontal "lanes" with explicit split and merge points; one-way tiles and one-way gates (drop-through floors, one-way walls); springs and launchers to move up a lane; a validator that checks every route reaches the goal and that falling from any high route lands on a lower route, not a pit; per-route reward budgets (more collectibles and power-ups on the harder route).

## 2. Momentum and slopes

- **Slopes are a teaching tool, not just terrain.** SMB3 introduces slopes at the start of an early level and then uses slope sliding as an attack against enemies [14]. Walking uphill is tedious, so lay slopes out so players jump across them [14].
- **Sonic's momentum comes from a small set of devices:** horizontal springs that give an instant boost up a ramp, speed ramps, rolling into a ball to break walls, and modifiers that slow or reverse speed (bumpers, water, fans, conveyors) [16]. Each one is a level-design lever, so a level can be made faster or slower piece by piece.
- **Real Sonic physics is a lot of machinery.** The original games read the ground angle from the tile under the player's sensors, switch between floor, right-wall, ceiling and left-wall collision modes at 45-degree boundaries, and use 256-step angles [21]. Loops need two collision layers and invisible layer-switcher objects so the player can pass "behind" the loop on the way in and over it on the way out [22].
- **Practical subset for a simple tile engine:** fixed slope tiles at a few angles (for example 22.5 and 45 degrees), with speed gained going downhill and lost going uphill; springs (up, sideways, diagonal); speed boosters (a tile that sets horizontal speed); conveyors; quarter-pipes faked as a launcher that converts horizontal speed into a vertical launch rather than true wall-running *(inference)*. Full 360-degree running is a big jump in complexity [21][22].

**What a 2D tile-based library needs for this:** slope tiles with a stored angle; a speed model with slope gravity (accelerate downhill, decelerate uphill); spring, booster and conveyor objects with a direction and strength; an optional "loop" or "quarter-pipe" set piece implemented as a scripted path or launcher instead of true wall physics; a checker that every slope a level needs can be climbed from rest, or else that a booster is placed before it.

## 3. Loops, set pieces and spectacle moments

- **Spectacle comes from motion you don't fully control.** Sonic 3 & Knuckles links zones with falls, airlifts, cannons and waterfall drops so the player is carried into the next place [18]. A level should open and close with an action the player understands [18].
- **Build up to a climax across levels.** Sonic 2's later zones chain together into a theatrical finale [18]. Introduce an idea in one level that pays off in the next [18].
- **Use the background to foreshadow.** Background details hint at what is coming and guide the eye [18].
- **Loops are always entered from one side.** Yasuhara designed 2D Sonic with 3D in mind, for example loops are never approached from the reverse side [19]. A loop is a one-way set piece.
- **Wonder-style transformation.** In Super Mario Bros. Wonder, a special flower changes the course itself mid-level, suddenly and dramatically, and the team wanted at least one surprising moment in every course [9][10]. The rules the player trusts (solid pipes, safe tops of objects) stay intact while everything else changes [9].

**What a 2D tile-based library needs for this:** scripted set pieces as reusable objects (loop, launch cannon, carry-lift, collapsing bridge, camera pan); a "transformation" trigger that swaps a region's tiles or physics for a timed sequence and then restores it; camera control (zoom out, lock, pan ahead) so spectacle reads on a 720p screen.

## 4. Vertical sections (climbs, descents, shafts)

- **Vertical wrap and climbing shafts appear late in Sonic 1** (Labyrinth Act 3 and Scrap Brain Act 2 wrap vertically) and are described as a template for later games [20].
- **A long climb builds a sense of approach.** Lava Reef's repeating staircase in Sonic 3 & Knuckles conveys a long ascent toward a goal [18].
- **SMB3 opens up vertical scrolling as a reward moment.** The first time the camera scrolls in two directions is tied to learning to fly, signalled by a coin trail over a pit and urgent music [14].
- **Descents are safer than climbs.** Falling down a shaft costs nothing if the bottom is safe; climbing requires reachable platforms at every step. For kids, prefer descents with soft landings and climbs with generous ledges *(inference)*.
- **Vertical sections should still offer a middle-distance goal:** something visible above or below with no obvious route to it [19].

**What a 2D tile-based library needs for this:** a camera that follows vertically with look-ahead; vertical level chunks (shafts) as a first-class layout type; jump-through platforms; ladders or climbable walls if the character allows it; a reachability checker that uses the player's real jump height and gap distance (so every climb is possible), and "no blind drops" (the landing is on screen or marked by collectibles).

## 5. Switches, toggles and timed doors or blocks

- **Switches open new paths.** Sonic uses switches that open routes, movable blocks and destructible blocks to create small puzzles [16]. Labyrinth Act 1 in Sonic 1 has a switch-unlocked shortcut [20].
- **P-switch-style timers turn space into a race.** In SMB3 a P-switch turns bricks into coins (or coins into bricks) for a short time; a countdown tune tells the player the change is temporary [14]. It can build a temporary bridge to a bonus room or make traversal easier [14].
- **On/off switches flip two sets of blocks.** In Super Mario Maker 2 they swap red and blue blocks and can also reverse tracks and conveyor belts [28]. Difficulty rises when the player loses control of *when* the toggle happens, for example a shell bouncing into the switch [28].
- **Signal state with sound and colour, not text.** The countdown music in SMB3 is the only cue that the effect is temporary [14].
- **Rhythm as a toggle.** Wonder built a course where everything moves on the beat and jumps happen every fourth beat; sound designers joined level design early to make this work [10].

**What a 2D tile-based library needs for this:** a global or channel-based switch state (on/off, A/B, coloured channels); tiles and objects that read a channel (solid when on, passable when off); timed switches with a visible and audible countdown; a beat clock that objects can sync to; a solver check that every state needed to finish the level is reachable and cannot soft-lock the player (for example a switch you can't get back to).

## 6. Auto-scrolling sections and chase sequences

- **Auto-scrollers raise intensity.** SMB3's auto-scrolling levels and airships are more intense, playing almost like a shooter where you dodge projectiles in cramped space [14]. One early auto-scroller can be skipped on the map, so it's effectively optional [14].
- **Forced-movement scenes in Sonic 3 & Knuckles** include a collapsing area chased by a boss machine, rising water and an airship bombing run [27]. Sonic 2's Sky Chase is a full auto-scrolling zone, criticised because players can't go back for missed rings [27].
- **Don't strand collectibles behind the scroll.** Players dislike missing things they can never return for [27]. Place rewards ahead of or along the scroll line.
- **Use them sparingly.** Auto-scroll takes away the player's own pace, which is a core part of Sonic and Mario. Use one per world at most, as a climax or a change of rhythm *(inference)*.

**What a 2D tile-based library needs for this:** a scroll controller (constant speed, scripted path with speed changes, or a "chaser" object such as a rising floor, wall or water line); a kill or push edge at the screen border; checkpoints that restart the scroll section from its start; a checker that the player can always keep up at a comfortable margin, with extra margin in kid mode.

## 7. Moving and rotating hazards, enemy placement and enemy combinations

- **Introduce each element alone, then develop it, then combine.** The SMB team introduced land forms and enemies one at a time, then a developed case, then an advanced combined case. Their guiding rule was "Use one element three times" [5].
- **Small placement changes matter.** Miyamoto pushed for one-block tweaks to enemy positions and for tighter enemy spacing [5].
- **Enemies teach through the layout.** In SMB3 a slowly approaching enemy pushes the player to jump into a block above; an enemy falling into a pit shows that enemies die from falling; enemies near plants teach crouching or spin attacks; a shell becomes a tool to clear other enemies [14].
- **Enemies in front of gaps force a reaction to terrain** [14]. Enemy plus terrain is the basic combination. Dahlskog and Togelius catalogue SMB levels as recurring patterns (enemy groups, gaps, stairs and similar) built from one-tile-wide vertical slices, and use those patterns as targets for a generator [29].
- **Introduce new hazards safely first.** Fortress hazards like bouncing fireballs and rotating discs appear in safe settings before being ramped up [14].
- **Hazards that make you wait.** Sonic's timed hazards often can't be bypassed, so the player has to wait for an opening; some enemies (spiked orbiters, self-destructing bombs) make direct attacks risky [16].
- **Enemies as personalities.** Wonder's team built gaps so that enemies would get stuck in them at the right moment, then designed courses around such character moments [12].

**What a 2D tile-based library needs for this:** a small set of enemy behaviours with clear parameters (walker, jumper, flyer on a path, shooter, chaser); hazards with patterns (rotating around a point, moving on a track, timed on/off, falling); "safe intro" metadata so a generator places a new hazard first with no pit under it; a combination table of known-good pairings (enemy + gap, enemy + slope, shooter + moving platform); timing checks that a waiting hazard always opens a window long enough for the slowest player.

## 8. One signature mechanic per level, and kishōtenketsu

- **One mechanic per level, built in four steps.** Hayashida (Super Mario 3D Land / 3D World) describes learning the mechanic, a slightly harder use, a surprising twist, and a final step where players show mastery [4]. Mark Brown (Game Maker's Toolkit) frames this as introduction, development, twist and resolution [1].
- **Concrete example (described by Kotaku from GMTK):** a level about flipping platforms first shows them where falling isn't fatal, then removes the safety net, then asks for a longer stretch of them, then adds an attack to dodge while using them [3].
- **Start safe, then discard.** The level opens in a place where you can learn without real risk, and once the idea is mastered it is dropped for a new one in the next level [2]. The whole cycle takes about five minutes in 3D World [1][2].
- **The idea predates 3D Mario.** The SMB-era rule of basic, developed, then combined use is the same pattern in 2D [5].
- **Surprise is a design goal.** Wonder's team wanted at least one surprise in every course and came up with over 2,000 idea notes before choosing [9].
- **Pattern breaking.** SMB3 sets up a rule (exit pipes are always on the right) and then breaks it in one level, which feels fresh [14, part 2].

**What a 2D tile-based library needs for this:** a level template with four named beats (intro, develop, twist, conclude), each a chunk of tiles; a "signature mechanic" field on the level that the generator must use in every beat; a rule that the intro chunk has no lethal hazard; a twist catalogue per mechanic (add a hazard, add time pressure, reverse direction, combine with a second mechanic); the bot checking that the mechanic is actually used in each beat.

## 9. Optional challenge rooms, bonus areas, hidden exits and secrets

- **Coins are a guide.** In SMB3 coins act as runways, mark the best jump arcs, trace a flight arc, lead into the sky and encourage bold jumps over pits [14]. A coin trail leading off-screen into the clouds invites a blind leap to a secret [14].
- **Hint secrets with the layout.** An open ceiling with a runway hints at a sky secret; a stack of coins beside a wall rewards players who notice a drop-down; wooden blocks you push against reveal power-ups [14].
- **Repeat a missed secret.** An invisible block leading to a coin heaven in one level is repeated in a later level for players who missed it [14].
- **Sonic hides things in walls.** Some walls are fake and hide goodies or whole paths, and some extras need exploratory platforming [16][20].
- **Tell players a secret exists without saying where.** Wonder marks a course with a checkmark once everything is found, so a missing mark means there's a secret path left. Nintendo's own tips point players to suspicious corners and to pipes that look different [13]. Super Mario World marks levels with a secret exit on the map, but not the exit itself [32].
- **Collectibles per level, fixed count.** Wonder courses usually have three big flower coins and at least one Wonder Seed [13]. A small, known number lets players know when they're done.
- **Self-imposed challenge is content too.** The NSMB Wii team points to players making their own rules (no coins, no defeating enemies), and every normal course has a hidden 1-up at the very top of the goal pole, reachable by different techniques per course [8].
- **Collect-all rewards.** In SMB3, collecting every coin in certain levels unlocks a bonus house on the map [14][15].

**What a 2D tile-based library needs for this:** collectible trails as a placement primitive (line, arc that matches the real jump arc, column); fake walls, hidden blocks and breakable tiles; sub-areas (bonus rooms) connected by doors or pipes; a per-level count of big collectibles with a "found all" flag; a hint rule (every secret has at least one tell: a coin trail, a gap in the ceiling, a different-looking tile, a repeated hint later); a checker that secrets are optional (the level can be finished without them).

## 10. Pacing: teach, test, twist, breather; checkpoints; difficulty curve

- **Short, medium and long goals.** Yasuhara sets three goals per level: a long-distance one (the destination, which the level must keep reminding you of), a middle one (visible, but the route isn't obvious) and short ones of about 30 seconds each [19].
- **Fear and relief.** Yasuhara describes a constant cycle of tension and release, for example escaping an enclosed area [19].
- **Rhythm groups and rest areas.** Smith et al. model platformer levels as "rhythm groups" (short runs of player actions with a beat pattern and density), joined by flat rest platforms; a rhythm group can be repeated before a rest for extra challenge [23]. Purely random platform placement gives playable but flat, unappealing levels [23].
- **Complexity builds gradually, each mechanic repeated in harder forms** [14].
- **Checkpoints.** Mario courses usually have one midway checkpoint; some (ghost houses, some castles) have none [25]. Super Mario Maker allows one checkpoint in the main area and one in a sub-area, and the level must be clearable from the checkpoint [25]. Sonic starposts also act as restart points when time runs out [27]. Sonic 1 leaves some acts with no checkpoints at all, and some starposts lock out a route [20].
- **Difficulty across a world.** SMB3 lets players skip groups of levels through pipes and warps, so the hardest stages can be isolated and fewer players get stuck [15]. Wonder shows each course's difficulty and lets players choose the order, so challenge seekers can start with hard ones [10].
- **World 1-1 is designed last.** The first level of Super Mario Bros. was made after the others and tuned until the last minute, to teach people new to games [30].

**What a 2D tile-based library needs for this:** level chunks tagged with intensity (rest, low, medium, high) and the generator alternating them; checkpoint objects with a rule of one per roughly 60 to 90 seconds of play in kid mode *(inference)*; a "clearable from checkpoint" check; a per-world difficulty rating shown to the player; bot timing of each chunk so pacing can be measured, not guessed.

## 11. Level length

- **Mario 2D levels are short.** SMB1 gives 400 timer units on most stages and 300 on athletic levels and castles; one unit is 0.4 s, so the limits are about 160 s and 120 s of real time [24]. NSMB gives 300, 400 or 500 units (225, 300 or 375 s) for short, normal and long stages [24]. A competent run uses a fraction of that *(inference: typical clears are about 40 to 120 s)*.
- **3D World's one-idea cycle is about five minutes** [1][2].
- **Sonic acts are longer.** The Genesis games cap each act at 10 minutes [27]. Normal clears are far below that *(inference: roughly 1 to 4 minutes per act)*.
- **Yasuhara's short goal is about 30 seconds** [19], so a 2 to 3 minute act has 4 to 6 short goals.
- **Smith et al.'s rhythm groups last 5, 10, 15 or 20 seconds** [23], which is a useful unit size for generated chunks.

**What a 2D tile-based library needs for this:** a target play time per level that the generator plans to (for example 60 to 120 s for kid levels); the bot measuring actual clear time for a cautious and a fast pilot; an optional timer that kid mode turns off.

## 12. How each level or zone gets its own identity

- **One mechanic plus one theme.** Each Mario level centres on one idea [4], and each SMB3 world has its own visual theme and map layout [15].
- **Colour and mood shifts.** Sonic 3 & Knuckles uses parallax and shadowed arches for scale, a red-to-blue colour shift to cool down after a tense section, changing colours to show progress, and a non-scrolling background to show something huge [18].
- **Zone-specific gimmicks.** Water slows Sonic, fans cancel speed, conveyors complicate movement, bumpers push you away [16]. Each zone owns a few of these.
- **Acts within a zone.** Sonic Mania kept the first act of returning zones familiar and added new elements in the second act [26]. Act 1 sets the theme, act 2 twists it *(this mirrors kishōtenketsu at zone scale, inference)*.
- **Music and sound as identity.** Wonder's sound team helped design gameplay, including a course built around the beat [10].
- **Bosses fit the level's theme** [18].

**What a 2D tile-based library needs for this:** a "zone" object that bundles a tileset, palette, parallax background, music, a short list of allowed gimmicks and enemies, and a signature mechanic; palette and background changes as triggers inside a level; act 1 and act 2 variants built from the same zone with a twist added.

## 13. Accessibility for young kids

- **Rings as forgiving health.** Holding at least one ring keeps Sonic alive; a hit scatters the rings, which can be picked up again briefly; 100 rings give a life; finishing with 50 rings opens the bonus stage in Sonic 1 [17]. Mistakes cost a resource, not the attempt.
- **Super Guide.** In NSMB Wii, a stuck player can watch a computer-controlled character play the course, take over partway through, and provisionally clear it to move on; it shouldn't be offered before the player has tried [6]. The demos were recorded to look calm and readable, avoiding dashing, wall jumps and tricky timing [7]. It is offered only after a player has failed a course several times (three tries in the interview) [31].
- **Characters that can't be hurt.** In Wonder, Yoshi and Nabbit take no damage, and Yoshi can carry another player, which the team suggested for parents playing with kids [11].
- **Badges.** Wonder has over 20 badges chosen from more than 50 prototypes. Some help beginners (one bounces you out of pits), some add challenge (constant running, invisibility) [10].
- **Co-op rescue.** In NSMB Wii a player who loses a life floats in a bubble until a friend pops it [8]; in Wonder a fallen player becomes a ghost for a short count and can be rescued [11].
- **One level, many skill levels.** Beginners get safe low routes, generous checkpoints and helpers; strong players get high routes, secrets, the top of the flagpole and self-imposed challenges [8][16][20].
- **Keep trust in the rules.** Wonder changes a lot but keeps basics reliable (solid pipes, safe tops), which matters for players still learning [9].

**What a 2D tile-based library needs for this:** a health model choice (ring-style "lose your coins, not your life" for kid mode); an assist mode that removes pit deaths (bounce back to the last safe ground) and slows auto-scroll; an invulnerable helper character; a recorded or bot-generated "show me" playthrough per level, which the existing bot interface (`pilot`) could provide; a per-level difficulty rating; a guarantee that all assist options keep the level finishable and leave secrets optional.

---

## Numbers

| Item | Value | Source |
|---|---|---|
| SMB1 timer unit | 0.4 s per unit | [24] |
| SMB1 level time limit | 400 units (about 160 s), 300 on athletic stages and castles (about 120 s) | [24] |
| SMB3 / Super Mario World timer unit | 0.68 s per unit | [24] |
| NSMB time limits | 300 / 400 / 500 units = 225 / 300 / 375 s; final castle 800 units = 600 s | [24] |
| Hurry-up warning | at 100 time units | [24] |
| 3D World one-idea cycle | about 5 minutes per level | [1][2] |
| Sonic act time limit | 10 minutes per act (Genesis games) | [27] |
| Yasuhara short-distance goal | about 30 s each; three goal scales per level | [19] |
| Rhythm group length (Smith et al.) | 5, 10, 15 or 20 s; density low, medium or high | [23] |
| SMB teaching rule | use one element three times (basic, developed, combined) | [5] |
| Mario checkpoints | usually one midway flag; some courses none; Mario Maker max one in main area plus one in a sub-area | [25] |
| Sonic 1 one-way obstacles | 16 (Starlight Act 1), 21 (Starlight Act 3); 6 path choices in Starlight Act 3 | [20] |
| Sonic 1 hidden items | 4 in Green Hill Act 3, which also has the most checkpoints | [20] |
| Rings | 1+ ring = survive a hit; 100 = extra life; 50 at the end of an act opens the bonus stage (Sonic 1) | [17] |
| Wonder collectibles | usually three big flower coins and at least one Wonder Seed per course | [13] |
| Wonder badges | over 20, picked from more than 50 prototypes | [10] |
| Wonder idea pool | over 2,000 idea notes | [9] |

Coin and ring density per screen was not found in any source I could read. As a starting point *(inference)*: coins and rings should mainly mark routes and arcs, not fill space, and the rhythm-generator paper treats coin group size, spacing and "coin over a gap" probability as tunable style parameters [23].

## Sources

1. MCV/Develop, "Game Maker's Toolkit explores how Asian philosophy influences 3D Mario games" (on Mark Brown's video). https://mcvuk.com/business-news/publishing/video-nintendos-level-design-secrets-in-four-steps/
2. Engadget, "This is why 'Mario' levels are brilliant" (2015). https://www.engadget.com/2015/03/17/super-mario-3d-world-design/
3. Kotaku, "What made Super Mario 3D World so great". https://kotaku.com/what-made-super-mario-3d-world-so-great-1691916400
4. Nintendo Life, "Super Mario 3D Land director shares level design inspirations" (Hayashida, 2012). https://www.nintendolife.com/news/2012/04/super_mario_3d_land_director_shares_level_design_inspirations
5. Nintendo, Iwata Asks: Super Mario Bros. 25th Anniversary, Vol. 3, "Giving Super Mario the Mario Essence". https://www.nintendo.com/en-gb/Iwata-Asks/Super-Mario-Bros-25th-Anniversary/Vol-3-The-Developers-1-/3-Giving-Super-Mario-the-Mario-Essence/3-Giving-Super-Mario-the-Mario-Essence-222146.html
6. Nintendo, Iwata Asks: New Super Mario Bros. Wii, Vol. 1, "Allowing Novices To See the Ending Too". https://nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-New-Super-Mario-Bros-Wii/Volume-1/5-Allowing-Novices-To-See-the-Ending-Too/5-Allowing-Novices-To-See-the-Ending-Too-210912.html
7. Nintendo, Iwata Asks: New Super Mario Bros. Wii, Vol. 3, "The Peer-Evaluated Super Guide". https://nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-New-Super-Mario-Bros-Wii/Volume-3/4-The-Peer-Evaluated-Super-Guide/4-The-Peer-Evaluated-Super-Guide-219590.html
8. Nintendo, Iwata Asks: New Super Mario Bros. Wii, Vol. 3, "Finding Your Own Way To Play". https://nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-New-Super-Mario-Bros-Wii/Volume-3/7-Finding-Your-Own-Way-To-Play/7-Finding-Your-Own-Way-To-Play-219744.html
9. Nintendo, Ask the Developer: Super Mario Bros. Wonder, part 1. https://www.nintendo.com/sg/interview/aqmx/index.html
10. Nintendo, Ask the Developer: Super Mario Bros. Wonder, part 3. https://www.nintendo.com/sg/interview/aqmx/03.html
11. Nintendo, Ask the Developer: Super Mario Bros. Wonder, part 4. https://www.nintendo.com/sg/interview/aqmx/04.html
12. Nintendo, Ask the Developer: Super Mario Bros. Wonder, part 2. https://www.nintendo.com/sg/interview/aqmx/02.html
13. Nintendo, "Super Mario Bros. Wonder: here's a few tips for secret seekers". https://nintendo.com/us/whatsnew/super-mario-bros-wonder-heres-a-few-tips-for-secret-seekers
14. Radek Koncewicz, "Super Mario Bros 3 Level Design Lessons, Part 1", Game Developer. https://www.gamedeveloper.com/design/super-mario-bros-3-level-design-lessons-part-1 (parts 2 and 3: https://gamedev.net/tutorials/game-design/game-design-and-theory/super-mario-bros-3-level-design-lessons-part-2-r4707)
15. Radek Koncewicz, "Super Mario Bros 3 Level Design Lessons, Part 3", Game Developer. https://www.gamedeveloper.com/design/super-mario-bros-3-level-design-lessons-part-3
16. Radek Koncewicz, "10 Ways in Which Sonic the Hedgehog Wasn't About Speed", Game Developer. https://www.gamedeveloper.com/design/10-ways-in-which-sonic-the-hedgehog-wasn-t-about-speed
17. Radek Koncewicz, "The Greatest Collectible of All Time" (Sonic's rings), Game Developer. https://gamedeveloper.com/design/the-greatest-collectible-of-all-time
18. Adrian Bauer, "Sonic 3 & Knuckles: Design Lessons in Transition, Travel and Pantomime", Game Developer. https://gamedeveloper.com/design/sonic-3-knuckles-design-lessons-in-transition-travel-and-pantomime
19. Game Developer (Gamasutra), "Game Design Psychology: The Full Hirokazu Yasuhara Interview". https://www.gamedeveloper.com/design/game-design-psychology-the-full-hirokazu-yasuhara-interview
20. "A Quick and Dirty Path Analysis of Sonic the Hedgehog" (Substack). https://griminpink.substack.com/p/a-quick-and-dirty-path-analysis-of
21. Sonic Retro, Sonic Physics Guide: Slope Collision. https://info.sonicretro.org/SPG:Slope_Collision (guide index: https://info.sonicretro.org/Sonic_Physics_Guide)
22. Sonic Retro, Sonic Physics Guide: Solid Terrain (collision layers and layer switchers). https://info.sonicretro.org/SPG:Solid_Terrain
23. G. Smith, M. Treanor, J. Whitehead, M. Mateas, "Rhythm-Based Level Generation for 2D Platformers" (FDG 2009). https://expressiveintelligence.github.io/papers/smith-fdg-09.pdf
24. Super Mario Wiki, "Time limit". https://www.mariowiki.com/Time_limit
25. Super Mario Wiki, "Checkpoint Flag". https://mariowiki.com/Checkpoint_Flag
26. Wikipedia, "Sonic Mania" (development: familiar first acts, new elements in second acts). https://en.wikipedia.org/wiki/Sonic_Mania
27. Sonic 3 time limit (ludo.guide) https://www.ludo.guide/guide/sonic-the-hedgehog-3/time and Sonic Retro, "Sky Chase Zone" https://info.sonicretro.org/Sky_Chase (confirmed by search results; content from search summaries)
28. Super Mario Wiki, "ON/OFF Switch". https://www.mariowiki.com/ON/OFF_Switch (confirmed by search results)
29. S. Dahlskog, J. Togelius, "Patterns as Objectives for Level Generation" (2013): levels as sequences of one-tile-wide vertical slices (micro-patterns) searched for larger patterns such as enemy groups, gaps and stairs. https://www.academia.edu/3854455/Patterns_as_Objectives_for_Level_Generation (confirmed by search results; full text not read)
30. Nintendo, Iwata Asks: New Super Mario Bros. Wii, Vol. 1 (World 1-1 made last). https://iwataasks.nintendo.com/interviews/wii/nsmb/1/4/ (confirmed by search results; page would not load for me)
31. Nintendo, Iwata Asks: New Super Mario Bros. Wii (Super Guide after three failed tries). https://iwataasks.nintendo.com/interviews/wii/nsmb/0/8 (confirmed by search results)
32. Super Mario Wiki, "Secret exit". https://mariowiki.com/Secret_exit (confirmed by search results)
