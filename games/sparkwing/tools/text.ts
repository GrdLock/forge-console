/**
 * Sparkwing's words (text.json), its story panels (story.json) and the world file. Every word
 * the game shows is a key here; callsigns too, so the high-score table never holds typed text.
 */

export const STAGES = ["harbour", "canyon", "marsh", "frost", "gears", "tower"] as const;
export const BONUS = "starlight";

export const CALLSIGNS = [
  "ace",
  "breeze",
  "comet",
  "dash",
  "echo",
  "flicker",
  "gusty",
  "hopper",
  "jet",
  "kestrel",
  "loop",
  "mango",
];

export const TEXT: Record<string, string> = {
  "game.title": "Sparkwing and the Six Sky Chimes",
  "game.description":
    "Fly Zuzu's little Sparkwing over six islands and bring home the Sky Chimes that Tinker Gristle wound away.",
  // the title and menus
  "ui.continue-game": "Continue",
  "ui.new-game": "New game",
  "ui.stage-select": "Stage select",
  "ui.high-scores": "High scores",
  "ui.hangar": "Hangar",
  "ui.leave": "Leave the game",
  "ui.title-hint": "{btn:up} {btn:down} choose   {btn:a} fly",
  "ui.confirm-new": "Start a new flight? Your saved flight will be replaced.",
  "ui.yes": "Yes",
  "ui.no": "No",
  "ui.menu-hint": "{btn:up} {btn:down} choose   {btn:a} pick   {btn:back} back",
  "ui.next": "{btn:a} next",
  "ui.skip": "{btn:back} skip",
  "ui.back": "Back",
  "ui.back-hint": "{btn:back} back",
  // the stage intro and play
  "ui.stage-n": "Stage {0}",
  "ui.controls": "{btn:a} shoot   {btn:b} bomb   {btn:x} roll   {btn:l} focus   {btn:start} pause",
  "ui.score": "Score",
  "ui.best": "Best",
  "ui.chain": "Chain",
  "ui.mult": "x{0}",
  "ui.number": "{0}",
  "ui.lives": "Lives",
  "ui.bombs": "Bombs",
  "ui.power": "Power {0}",
  "ui.feather": "Feather",
  "ui.helper-tag": "Helper on",
  "ui.warning": "Here it comes!",
  // pause and keep going
  "ui.paused": "Paused",
  "ui.keep-flying": "Keep flying",
  "ui.helper-on": "Helper mode: on",
  "ui.helper-off": "Helper mode: off",
  "ui.restart-cp": "Back to the last flag",
  "ui.back-title": "Back to the title",
  "ui.pause-hint": "{btn:a} pick   {btn:back} keep flying",
  "ui.keep-going": "Keep going?",
  "ui.keep-going-sub": "Fly again from the last flag. Your score stays.",
  "ui.helper-offer": "Try helper mode?",
  "ui.helper-offer-sub":
    "More shield pips and slower bullets. You can turn it off in the pause menu.",
  // results and scores
  "ui.results": "Chime found!",
  "ui.r-score": "Score",
  "ui.r-beaten": "Wind-ups popped (%)",
  "ui.r-chain": "Longest chain",
  "ui.r-feather": "Golden feather",
  "ui.r-nohit": "Not a scratch",
  "ui.r-continues": "Tries again",
  "ui.rank-s": "S",
  "ui.rank-a": "A",
  "ui.rank-b": "B",
  "ui.rank-c": "C",
  "ui.new-best": "New best!",
  "ui.results-hint": "{btn:a} on we go",
  "ui.new-high": "A new high score!",
  "ui.callsign-hint":
    "{btn:left} {btn:right} {btn:up} {btn:down} choose a name   {btn:a} that's me",
  "ui.select-title": "Stage select",
  "ui.select-hint": "{btn:left} {btn:right} choose   {btn:a} fly   {btn:back} back",
  "ui.best-score": "Best {0}",
  "ui.locked": "Not yet",
  "ui.scores-title": "High scores",
  "ui.scores-empty": "No scores yet. Go fly!",
  "ui.hangar-title": "Hangar",
  "ui.hangar-hint": "{btn:left} {btn:right} choose   {btn:a} paint   {btn:back} back",
  "ui.unlock-rank": "Earn an A on {0}",
  "ui.unlock-bonus": "Finish the Starlight Run",
  "ui.the-end": "The End",
  // stages
  "stage.harbour": "Harbour Isles",
  "stage.harbour-goal": "Chase the paper gliders out over the harbour.",
  "stage.harbour-radio": "Stay close to the gliders, Zuzu. Pop a whole flock for a bonus!",
  "stage.canyon": "Redrock Canyon",
  "stage.canyon-goal": "Follow the dry river through the canyon walls.",
  "stage.canyon-radio": "Mind the walls! The canyon pushes you, but it can't stop you.",
  "stage.marsh": "Mistmere Marsh",
  "stage.marsh-goal": "Find the frog tanks hiding in the mist.",
  "stage.marsh-radio": "Those frogs wear shells. Only a bomb cracks them, and I packed you plenty.",
  "stage.frost": "Frostpeak Floes",
  "stage.frost-goal": "Cross the glacier and the floes to the far sea.",
  "stage.frost-radio": "The floes drift apart. Fly round them, and look up for icicles!",
  "stage.gears": "Gearworks Town",
  "stage.gears-goal": "Slip past the searchlights over Gristle's roofs.",
  "stage.gears-radio": "Roll through a searchlight with {btn:x}. It can't see you spinning!",
  "stage.tower": "Gristle's Sky Tower",
  "stage.tower-goal": "Climb the junk tower and bring the last chime home.",
  "stage.tower-radio": "Everything you've learned, all at once. I know you can do it.",
  "stage.starlight": "Starlight Run",
  "stage.starlight-goal": "Keep your chain going under the stars.",
  "stage.starlight-radio": "A friendly race with Gristle's spare engine. Long chains pay best!",
  // bosses
  "boss.tugtug": "Tugtug the tug-crab",
  "boss.rattlerock": "Rattlerock",
  "boss.bogwallow": "Bogwallow",
  "boss.hailbeard": "Hailbeard",
  "boss.whirligig": "The Whirligig",
  "boss.magpie": "The Magpie Engine",
  "boss.spare": "The spare engine",
  // the hangar's colours
  "col.sunset": "Sunset",
  "col.mint": "Mint",
  "col.sky": "Sky",
  "col.berry": "Berry",
  "col.plum": "Plum",
  "col.lemon": "Lemon",
  "col.snow": "Snow",
  "col.gold": "Golden",
  // callsigns
  ...Object.fromEntries(CALLSIGNS.map((c) => [`cs.${c}`, c[0]!.toUpperCase() + c.slice(1)])),
  // the story
  "st.intro1":
    "The islands of Breezeholm keep their weather with six Sky Chimes. Every season, the chimes ring it in.",
  "st.intro2":
    "But this morning the chimes are gone, and a trail of clockwork critters flies off over the sea.",
  "st.intro3":
    "Zuzu, the island post's newest pilot, climbs into the Sparkwing. Nana Tock waves her off.",
  "st.after-harbour": "The first chime rings out over the harbour, and the morning fog lifts.",
  "st.after-canyon": "The second chime sings down the canyon, and the dry river runs again.",
  "st.after-marsh": "The third chime glows in the marsh, and the lanterns twinkle back.",
  "st.after-frost": "The fourth chime chimes, and summer comes back to the peaks.",
  "st.after-gears": "The fifth chime clangs, and the factory smoke drifts away at last.",
  "st.end1":
    "At the top of the tower, Tinker Gristle hugs the last chime. He only wanted to hear them up close.",
  "st.end2": "Nobody ever asked him to the festival. So Zuzu does.",
  "st.end3": "That evening all six chimes ring together, and Gristle plays them in the band.",
  // the credits
  "cr.title": "Sparkwing and the Six Sky Chimes",
  "cr.made": "A Forge reference game",
  "cr.zuzu": "Zuzu, a fennec fox and a pilot",
  "cr.nana": "Nana Tock, who built the Sparkwing with her",
  "cr.gristle": "Tinker Gristle, a lonely magpie",
  "cr.bolts": "The Bolts, who float away under umbrellas",
  "cr.art": "Every picture drawn by the game itself",
  "cr.sound": "Sounds and tunes made by a script",
  "cr.thanks": "Thanks for flying!",
};

export const STORY = {
  sequences: {
    intro: [
      {
        text: "st.intro1",
        stage: "harbour",
        row: 150,
        sprites: [
          { look: "chime", x: 6, y: 6, lift: 2 },
          { look: "chime", x: 12, y: 4, lift: 2 },
          { look: "chime", x: 18, y: 6, lift: 2 },
        ],
      },
      {
        text: "st.intro2",
        stage: "harbour",
        row: 120,
        sprites: [
          { look: "gristle", x: 12, y: 5, lift: 3, scale: 1.4 },
          { look: "glider", x: 8, y: 8, lift: 3 },
          { look: "glider", x: 16, y: 8, lift: 3 },
          { look: "tugpup", x: 12, y: 9, lift: 3 },
        ],
      },
      {
        text: "st.intro3",
        speaker: "nana",
        stage: "harbour",
        row: 180,
        sprites: [
          { look: "sparkwing", x: 12, y: 10, lift: 3, scale: 1.3 },
          { look: "puffin", x: 16, y: 13, state: "happy" },
          { look: "nana", x: 8, y: 13, state: "happy" },
        ],
      },
    ],
    "after-harbour": [after("harbour", "st.after-harbour", 60)],
    "after-canyon": [after("canyon", "st.after-canyon", 60)],
    "after-marsh": [after("marsh", "st.after-marsh", 60)],
    "after-frost": [after("frost", "st.after-frost", 60)],
    "after-gears": [after("gears", "st.after-gears", 60)],
    ending: [
      {
        text: "st.end1",
        stage: "tower",
        row: 10,
        sprites: [
          { look: "gristle", x: 12, y: 8, lift: 3, scale: 1.5 },
          { look: "chime", x: 14, y: 7, lift: 3 },
          { look: "sparkwing", x: 8, y: 12, lift: 3 },
        ],
      },
      {
        text: "st.end2",
        speaker: "zuzu",
        stage: "tower",
        row: 10,
        sprites: [
          { look: "gristle", x: 12, y: 8, lift: 3, scale: 1.5, state: "happy" },
          { look: "zuzu", x: 9, y: 11, lift: 2, scale: 1.3, state: "happy" },
        ],
      },
      {
        text: "st.end3",
        stage: "harbour",
        row: 150,
        sprites: [
          { look: "bunting", x: 12, y: 3, lift: 2 },
          { look: "chime", x: 4, y: 7, lift: 2 },
          { look: "chime", x: 7.5, y: 6, lift: 2 },
          { look: "chime", x: 11, y: 5.5, lift: 2 },
          { look: "chime", x: 14.5, y: 5.5, lift: 2 },
          { look: "chime", x: 18, y: 6, lift: 2 },
          { look: "chime", x: 21, y: 7, lift: 2 },
          { look: "gristle", x: 12, y: 10, lift: 2, state: "happy" },
          { look: "zuzu", x: 8, y: 12, state: "happy" },
          { look: "nana", x: 16, y: 12, state: "happy" },
          { look: "puffin", x: 19, y: 13, state: "happy" },
        ],
      },
    ],
  },
};

function after(stage: string, text: string, row: number) {
  return {
    text,
    stage,
    row,
    sprites: [
      { look: "chime", x: 12, y: 6, lift: 3, scale: 1.4, state: "happy" },
      { look: "sparkwing", x: 12, y: 11, lift: 3, state: "happy" },
    ],
  };
}

export const WORLD = {
  title: "game.title",
  stages: [...STAGES],
  bonus: BONUS,
  titleScene: { stage: "harbour", row: 170 },
  callsigns: CALLSIGNS.map((c) => `cs.${c}`),
  // the islands on the map (screen pixels, between the side panels): a loop round the sea
  map: {
    harbour: [300, 560],
    canyon: [460, 430],
    marsh: [330, 290],
    frost: [560, 190],
    gears: [800, 280],
    tower: [900, 450],
    starlight: [700, 520],
  },
  mapScene: { stage: "harbour", row: 100 },
  credits: [
    "cr.title",
    "cr.made",
    "cr.zuzu",
    "cr.nana",
    "cr.gristle",
    "cr.bolts",
    "cr.art",
    "cr.sound",
    "cr.thanks",
  ],
};
