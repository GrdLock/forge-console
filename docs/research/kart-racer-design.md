<!-- Written 2026-12-12 for session 12 from web research; see docs/plans/session-12.md for what Forge takes from it. -->
# What classic kart and arcade racers do to make racing fun

Research notes for an original 3D kart racer on the Forge game library, where the AI will later write tracks as data and kids play them on a handheld with a D-pad. Only design ideas are taken from the sources: no names, characters, tracks, art, music or exact numbers are copied. Where a point is my own inference rather than something a source says, it is marked *(inference)*.

Source quality is mixed. Developer interviews barely discuss track design rules, so much of this comes from fan wikis, reviews and community analysis. The numbers quoted from them are starting points to tune, not facts to copy.

---

## 1. Drifting and the mini-turbo: the skill at the heart of the genre

- **Drift to charge, release to boost.** In the best-known kart series, holding a drift builds a boost released when the drift ends, in tiers that grow with the drift's length [1][2][3]. Each kart has a hidden stat for how fast it charges and how long the boost lasts; community measurements put boosts at roughly 0.5 to 3 seconds [2].
- **Track geometry decides how much drifting pays.** Courses with many tight turns let a player charge boosts almost all the time; others have only one bend long enough for a full charge [2]. So the number and length of bends is a design lever *(inference)*.
- **Risk and reward inside the drift.** Holding a drift longer gives a bigger boost but a more predictable line [2]. A softer drift charges faster but can't hold the fastest line everywhere [4].
- **A different model works too.** Another well-loved series adds boost time to a hidden pool when the player releases at the right moment, and reviewers single out its drifting as the best part of it [5].

**For Forge:** drifting is the one skill a strong player keeps improving at, but a five-year-old must still be able to finish without it. Hold R (or L) while turning to drift; three charge levels shown by spark colour; release for a boost by level. Drift charge rate and boost length belong to the kart's stats. Tracks are measured for "drift bends" (bends long enough for a full charge), and a track built around drifting has at least four of them.

## 2. Catch-up: rubber banding and position-weighted items

- **Two levers.** Kart racers keep races close with rival pace that eases up when far ahead and pushes when behind, and with item boxes whose odds depend on the racer's place: those further back get stronger items [6][7][8].
- **Players notice when it's too strong.** Rubber banding that scales rival speed with the player's lead is widely called unfair, and makes strategy feel pointless [7][9][10]. The half players never credit is the rival that slows when ahead [8].
- **Tuning is never published.** Nobody shows their tables [8]; one player's own test in another game measured a 15% speed difference [10].

**For Forge:** both levers, both gentle and capped, and stronger in the easiest class than in the hardest. Rival pace changes by at most a few percent and never lets a rival pass the player at a speed its kart can't reach; each class has a fixed band. Item odds are by place. No hidden "the rival always catches you" at the finish: the bot measures rival spread and lead changes, so it is visible if a track feels rigged *(inference)*.

## 3. Shortcuts and split routes

- **A shortcut needs a risk.** The SuperTuxKart track guide says an alternate road should only be shorter if it carries a risk (falling into water, a narrow gap), and suggests hiding small rewards for careful players [11]. It also warns that a track of only tricky sections is tiring and unapproachable for beginners [12].
- **Kinds of shortcut.** Open ones (labelled with arrows, easy to find), hidden ones for observant drivers, risky ones, and skill ones that need a boost or a jump [13]. A well-known kart series' guides show the riskiest shortcut skipping the most track [14].
- **Splits as a choice, not just a cut.** A classic arcade racer forks the road before each checkpoint; one branch is harder than the other, and each leads to a different-looking place [15][16]. Players choose by how confident they feel, and even switch by what traffic they see [17]. Forks that lead back to the same place keep it manageable [16].

**For Forge:** a track's `branches` are data: a fork leaves the main road and rejoins it before the next checkpoint gate. Each branch is one of `shortcut` (shorter, with a stated risk: narrow, no wall, off-road, a hazard, or needs a boost), `split` (about the same length, a different challenge or view) or `secret` (hidden but hinted: an acorn trail leading in, a gap in a fence). The bot drives every branch and reports its time against the main road, and a shortcut that is faster with no risk is a finding. Lessons from Lumi's first playtest apply: a branch entrance must look like a way in, never like a wall or something broken.

## 4. Tracks that change during a race

- **Lap by lap.** One kart racer changes some tracks between laps: a first lap mostly on land and a second mostly on water, bridges gone on the last lap, paths and shortcuts that move, so a track is harder to learn by heart [18][19][20].

**For Forge:** a small, safe version: a track can list `changes` by lap (a branch opens or closes, a section's surface changes, say a tide floods the low beach road). It gives a track a set piece the whole race builds to *(inference)*. The pilot and the track check see every lap's layout.

## 5. Slipstream

- **Follow closely, get a boost.** Trailing another racer for a moment gives a short speed boost in most entries of the best-known series [21]. When players don't understand the rule, a drafting system can feel unfair to them [22].

**For Forge:** a slipstream behind any racer, shown by wind lines around the kart so a child can see it happening. It is how overtakes happen without items.

## 6. Helping the youngest players

- **Steering help and auto-gas.** One series keeps a kart from leaving the track or driving onto grass with an assist, and an option accelerates for the player [23][24]. It let a four-year-old with limited coordination join family races [25]. Assist modes like these are standard accessibility advice [26]. Some experienced players dislike them being on by default, and the switch is visible on the vehicle [24][27].

**For Forge:** a `helper` setting with two parts the adult or child turns on: auto-gas (no need to hold A) and steering help (gentle nudges back toward the road, and no falling off edges). Shown on the kart (a small flag) so nobody is confused about why it drives itself. Separate from the class (speed).

## 7. Championships, classes and structure

- **Cups of races with points.** A cup is a fixed set of races; points by place, most points wins [28][29]. The best-known series uses four races a cup and points from 15 for first down to 1 or 0, and earlier games used 10/8/6/4/3/2/1/0 for eight racers [28][30].
- **An adventure around it.** One kart racer has a hub island that links themed worlds, with trophies to collect, boss races against a rival for each world, and a harder second run after the end [31][32].

**For Forge:** cups of three races for 8 racers with points by place, speed classes that unlock in turn, a time-trial mode with medal times, and a rival who shows up in each cup's last race as a light "boss" (the session-11b rule: a finale that uses what was learned). The hub world is out of scope: a cup map like Lumi's world map does the job.

## 8. The racing line and the rivals' driving

- **Minimum-curvature line, then a speed profile.** The standard pipeline is: take the centre line, optimise for the least curvature inside the track's edges (a smoother line allows more cornering speed), then a forward-backward pass gives target speeds from braking and acceleration limits [33][34][35]. A game patent describes target speeds at waypoints that the AI follows within its physics, and the same profile shown as braking hints [36].
- **Several lines.** Games may keep more than one line per track for variety and overtaking [37]. Curvature-based target speeds can be approximated cheaply [38].

**For Forge:** the library computes one line per track (and per branch) when it loads, by iterative smoothing within the road's width, plus a speed profile per kart class. Rivals drive the line with a lane offset, a skill (how much of the profile they dare), a personality (careful, bold, shortcut taker, item lover) and seeded small mistakes in the easier classes. The bot's pilot is the same driver at full skill, as the dog-race spike showed works.

## 9. The chase camera

- **A spring, not a rod.** A spring-mounted camera lags when the kart accelerates and settles at constant speed; at top speed it can lag too much and is better re-centred [39]. Pulling back and widening the view as speed rises gives a sense of speed [40][41]. Limiting how fast the camera itself accelerates makes its lag a signal of acceleration [42]. In a turn the camera may swing to show the kart from a little to the side [39].

**For Forge:** the camera lives in the simulation (so screenshots and the bot see what the player sees): a damped spring behind and above the kart, looking at a point a little way ahead on the road so bends are seen coming, field of view that widens with speed and boost, a small swing in drifts, a dip on landing and a short shake on bumps. A tour of the track before the countdown, and a slow orbit at the finish.

## 10. What this means for Forge, in short

1. One skill to grow into (drifting), and none needed to finish.
2. Close races from gentle, capped catch-up and slipstreams, measured by the bot.
3. More than one way round from the second track on: risky shortcuts, equal splits and hinted secrets, each driven by the bot.
4. A signature idea per track, used four times (safe first), and a set piece per track: a big jump, a lap change, a moving bridge, a loop.
5. Helper settings for the youngest, visible on the kart.
6. Cups, classes, time trials and a friendly rival as structure.

---

## Sources

1. Super Mario Wiki, "Mini-Turbo". https://www.mariowiki.com/Mini_Turbo
2. Kotaku, "Everything you didn't know about drifting in Mario Kart". https://kotaku.com/everything-you-didn-t-know-about-drifting-in-mario-kart-1819196173
3. Nintendo Life, "Mario Kart 8 Deluxe drifting guide". https://www.nintendolife.com/guides/mario-kart-8-deluxe-drifting-guide-how-to-drift-slipstream-and-boost
4. Kotaku, "Mario Kart's competitive scene is trying to master soft drifting". https://kotaku.com/mario-karts-competitive-scene-is-trying-to-master-soft-1797715757
5. ResetEra, "Drifting in Crash Team Racing feels amazing" (player discussion). https://resetera.com/threads/drifting-in-crash-team-racing-feels-amazing.119465/
6. Medium, "Mario Kart Tour's rubber-banding is at odds with its monetisation". https://medium.com/game-design-post/mario-kart-tours-rubber-banding-is-at-odds-with-its-monetisation-1f5b43909348
7. CheatCC, "Why Mario Kart's rubber band AI feels rigged, not just hard". https://www.cheatcc.com/articles/why-mario-kart-s-rubber-band-ai-feels-rigged-not-just-hard/
8. Kotaku, "Either I'm paranoid or Mario Kart 8 Deluxe's AI is cheating". https://kotaku.com/either-im-paranoid-or-mario-kart-8-deluxes-ai-is-cheati-1795819005
9. Steam discussion, Star Wars: Galactic Racer (catch-up scaling with lead distance). https://steamcommunity.com/app/4078430/discussions/1/594069606514154693/
10. Steam discussion, Disney Speedstorm (a player's own speed test). https://steamcommunity.com/app/1537830/discussions/0/3833171785698500707
11. SuperTuxKart, "Making Tracks: Advanced Gameplay Design". https://www.supertuxkart.net/Making_Tracks:_Advanced_Gameplay_Design
12. SuperTuxKart, "Making Tracks: Gameplay Fundamentals". https://supertuxkart.net/Making_Tracks:_Gameplay_Fundamentals
13. Giant Bomb, "Shortcut" (concept page). https://giantbomb.com/wiki/Concepts/Shortcut
14. TheSixthAxis, "Crash Team Racing Nitro-Fueled shortcut guide". https://www.thesixthaxis.com/2019/06/21/crash-team-racing-nitro-fueled-shortcut-guide-tips-tricks-glitches/
15. Wikipedia, "OutRun". https://wikipedia.com/wiki/OutRun
16. StrategyWiki, "Out Run". https://strategywiki.org/wiki/Out_Run
17. Medium, "Looking back at OutRun". https://medium.com/@morgankitten/looking-back-at-outrun-aa8504c5da68
18. GameSpot, "Sonic & All-Stars Racing Transformed review". https://gamespot.com/reviews/sonic-and-all-stars-racing-transformed-review/1900-6400483/
19. GamesRadar, "Sonic & All-Stars Racing Transformed review". https://gamesradar.com/sonic-all-stars-racing-transformed-review
20. Sega Wiki, "Sonic & All-Stars Racing Transformed". https://sega.fandom.com/wiki/Sonic_%26_All-Stars_Racing_Transformed
21. Super Mario Wiki, "Slipstream". https://mariowiki.com/Slipstream
22. PC Invasion, review of *Slipstream* (drafting felt unfair to some characters). https://www.pcinvasion.com/?p=175619
23. Super Mario Wiki, "Smart Steering". https://www.mariowiki.com/Smart_Steering
24. Kotaku, "How Mario Kart World's smart steering and auto acceleration work". https://kotaku.com/mario-kart-world-smart-steering-auto-acceleration-work-1851784842
25. Kotaku, "Little girl finally gets to play Mario Kart 8 thanks to new feature". https://kotaku.com/little-girl-finally-gets-to-play-mario-kart-8-thanks-to-1794783080
26. Game Accessibility Guidelines, "Include assist modes such as auto-aim and assisted steering". https://gameaccessibilityguidelines.com/include-assist-modes-such-as-auto-aim-and-assisted-steering/
27. Nintendo Life, "Weirdness: you can play and win in Mario Kart 8 Deluxe without touching the controller". https://www.nintendolife.com/news/2017/04/weirdness_you_can_play_and_win_in_mario_kart_8_deluxe_without_touching_the_controller
28. Prima Games, Mario Kart 8 Deluxe eGuide, "Grand Prix and Time Trials". https://primagames.com/eguides/mario-kart-8-deluxe-eguide/the-drivethrough/grand-prix-and-time-trials
29. Super Mario Wiki, "Grand Prix". https://www.mariowiki.com/Grand_Prix
30. Super Mario Wiki, "Mario Kart Wii" (points for 12 racers, earlier 8-racer values). https://www.mariowiki.com/Mario_Kart_Wii
31. Wikipedia, "Diddy Kong Racing". https://en.wikipedia.org/wiki/Diddy_Kong_Racing
32. Super Mario Wiki, "Diddy Kong Racing". https://mariowiki.com/Diddy_Kong_Racing
33. ForzaETH race stack (arXiv 2403.11784): minimum-curvature line and forward-backward speed profile. https://arxiv.org/pdf/2403.11784
34. arXiv 2303.08235: the minimum-curvature path gives the highest cornering speeds for a given lateral limit. https://arxiv.org/pdf/2303.08235
35. US patent 7892078, "Racing line optimization" (cornering speed inversely related to curvature). https://patents.google.com/patent/US7892078
36. US patent 8371915, "Computing a target speed in a virtual racing environment". https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8371915
37. US patent 8393944, "Racing line optimization" (several lines per track). https://patents.justia.com/patent/8393944
38. arXiv 2307.03379 (EA): curvature-based target speeds for path following in games. https://arxiv.org/pdf/2307.03379
39. "Chase camera" (spring camera sample notes). https://jordonmd.blogspot.com/p/92-chase-camera.html
40. Unity discussions, "Smooth follow camera will always lag behind". https://discussions.unity.com/t/smooth-follow-camera-will-always-lag-behind/767100
41. iRacing support, camera tool (fixed and dynamic lens, field of view). https://support.iracing.com/support/solutions/articles/31000157467
42. US patent 10688392, "Reusable video game camera rig framework" (limiting camera acceleration). https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10688392

Several of these were read only as search summaries, not in full; the interviews searched for (Iwata Asks on Mario Kart Wii and Mario Kart 7) did not discuss track design rules in the parts found, so none are cited.
