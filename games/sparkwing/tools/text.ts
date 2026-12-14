/**
 * Sparkwing Squadron's words (text.json), its story panels (story.json) and the world file. Every word
 * the game shows is a key here; callsigns too, so the high-score table never holds typed text.
 */

export const STAGES = ["harbour", "canyon", "marsh", "frost", "gears", "tower"] as const;
export const BONUS = "starlight";

export const CALLSIGNS = [
  "kestrel",
  "ranger",
  "swift",
  "comet",
  "falcon",
  "badger",
  "lark",
  "tempest",
  "rook",
  "lancer",
  "gannet",
  "piper",
];

export const TEXT: Record<string, string> = {
  "game.title": "Sparkwing Squadron",
  "game.description":
    "Fly Halcyra's last fighter squadron up the Tidewater Coast, break the Iron Armada's blockade and light the six lighthouses again.",
  // the title and menus
  "ui.continue-game": "Continue",
  "ui.new-game": "New campaign",
  "ui.stage-select": "Sortie select",
  "ui.high-scores": "High scores",
  "ui.hangar": "Hangar",
  "ui.leave": "Leave the game",
  "ui.title-hint": "{btn:up} {btn:down} choose   {btn:a} take off",
  "ui.confirm-new": "Start a new campaign? Your saved one will be replaced.",
  "ui.yes": "Yes",
  "ui.no": "No",
  "ui.menu-hint": "{btn:up} {btn:down} choose   {btn:a} pick   {btn:back} back",
  "ui.next": "{btn:a} next",
  "ui.skip": "{btn:back} skip",
  "ui.back": "Back",
  "ui.back-hint": "{btn:back} back",
  // the stage intro and play
  "ui.stage-n": "Sortie {0}",
  "ui.controls":
    "{btn:a} fire   {btn:b} strike   {btn:x} roll   {btn:l} steady   {btn:start} pause",
  "ui.score": "Score",
  "ui.best": "Best",
  "ui.chain": "Chain",
  "ui.mult": "x{0}",
  "ui.number": "{0}",
  "ui.lives": "Planes",
  "ui.bombs": "Strikes",
  "ui.power": "Guns {0}",
  "ui.feather": "Gold wings",
  "ui.helper-tag": "Helper on",
  "ui.warning": "Heavy contact ahead!",
  // pause and keep going
  "ui.paused": "Paused",
  "ui.keep-flying": "Keep flying",
  "ui.helper-on": "Helper mode: on",
  "ui.helper-off": "Helper mode: off",
  "ui.restart-cp": "Back to the last checkpoint",
  "ui.back-title": "Back to the title",
  "ui.pause-hint": "{btn:a} pick   {btn:back} keep flying",
  "ui.keep-going": "Fly again?",
  "ui.keep-going-sub": "A fresh plane from the last checkpoint. Your score stays.",
  "ui.helper-offer": "Try helper mode?",
  "ui.helper-offer-sub":
    "More armour plates and slower fire. You can turn it off in the pause menu.",
  // results and scores
  "ui.results": "Mission report",
  "ui.r-score": "Score",
  "ui.r-beaten": "Targets down (%)",
  "ui.r-chain": "Longest chain",
  "ui.r-feather": "Gold wings",
  "ui.r-nohit": "Not a scratch",
  "ui.r-continues": "Fresh planes",
  "ui.rank-s": "S",
  "ui.rank-a": "A",
  "ui.rank-b": "B",
  "ui.rank-c": "C",
  "ui.new-best": "New best!",
  "ui.results-hint": "{btn:a} carry on",
  "ui.new-high": "A new high score!",
  "ui.callsign-hint":
    "{btn:left} {btn:right} {btn:up} {btn:down} choose a callsign   {btn:a} that's me",
  "ui.select-title": "Sortie select",
  "ui.select-hint": "{btn:left} {btn:right} choose   {btn:a} fly   {btn:back} back",
  "ui.best-score": "Best {0}",
  "ui.locked": "Not yet",
  "ui.scores-title": "High scores",
  "ui.scores-empty": "No scores yet. Get flying!",
  "ui.hangar-title": "Hangar",
  "ui.hangar-hint": "{btn:left} {btn:right} choose   {btn:a} paint   {btn:back} back",
  "ui.unlock-rank": "Earn an A on {0}",
  "ui.unlock-bonus": "Finish the Moonlight Run",
  "ui.the-end": "The End",
  // stages
  "stage.harbour": "Gull Point",
  "stage.harbour-goal": "Break up the Hake flights over the harbour, and catch the convoy.",
  "stage.harbour-radio":
    "Morning, Wren. Hakes in Vs off the point. Down a whole flight for a bonus, and mind the flak barges.",
  "stage.canyon": "Kessel Fjord",
  "stage.canyon-goal": "Run the narrows low and fast, past the cliff guns.",
  "stage.canyon-radio":
    "The fjord walls are close. Keep off the rock, and watch the casemates open.",
  "stage.marsh": "Saltreed Delta",
  "stage.marsh-goal": "Find the armoured barges in the rain and the reeds.",
  "stage.marsh-radio":
    "Those barges carry armour plate. Only a squadron strike cracks it, and you have a few.",
  "stage.frost": "Rimefast Shelf",
  "stage.frost-goal": "Cross the glacier and the pack ice to the open sea.",
  "stage.frost-radio":
    "The floes drift apart, so fly round them. And look for shadows: bombs fall from high up.",
  "stage.gears": "Ashmoor Docks",
  "stage.gears-goal": "Slip past the searchlights over the night docks.",
  "stage.gears-radio":
    "Roll through a searchlight with {btn:x}. A turning plane slips right out of the beam!",
  "stage.tower": "Corvane's Anchorage",
  "stage.tower-goal": "Break into the Armada's harbour and bring down the flagship.",
  "stage.tower-radio":
    "Everything you've flown, all at once. The whole coast is listening, Wren. Bring the last light home.",
  "stage.starlight": "Moonlight Run",
  "stage.starlight-goal": "Keep your chain going all the way up the moonlit coast.",
  "stage.starlight-radio":
    "Their ace wants a rematch in the Black Kestrel. Long chains pay best. Good hunting.",
  // bosses
  "boss.tugtug": "The escort carrier Saltjaw",
  "boss.rattlerock": "The rail gun Thunderbore",
  "boss.bogwallow": "The Bastion",
  "boss.hailbeard": "The icebreaker Hailstrand",
  "boss.whirligig": "The flak tower Watchfire",
  "boss.magpie": "The dreadnought Ironcrown",
  "boss.spare": "The Black Kestrel",
  // the hangar's paint schemes
  "col.sunset": "Sea grey",
  "col.mint": "Olive drab",
  "col.sky": "Natural metal",
  "col.berry": "Desert",
  "col.plum": "Night",
  "col.lemon": "Squadron gold",
  "col.snow": "Bare metal",
  "col.gold": "Polished silver",
  // callsigns
  ...Object.fromEntries(CALLSIGNS.map((c) => [`cs.${c}`, c[0]!.toUpperCase() + c.slice(1)])),
  // the story
  "st.intro1": "Halcyra is an island country, and its Tidewater Coast was kept by six lighthouses.",
  "st.intro2":
    "Then the Iron Armada came. Admiral Corvane seized the harbours and put every light out.",
  "st.intro3":
    "Wren, the Sparkwing Squadron is all we have left. Six sorties up the coast. Let's light them again.",
  "st.after-harbour": "Gull Point is clear. Its lighthouse comes back on over the morning sea.",
  "st.after-canyon": "The fjord is open, and the light on Kessel Head shines down the water.",
  "st.after-marsh": "The Bastion is quiet. The delta light glows through the rain.",
  "st.after-frost": "The pack ice is behind you, and the Rimefast light burns cold and bright.",
  "st.after-gears": "The docks go dark at last, and the harbour light takes their place.",
  "st.end1": "The Ironcrown strikes its colours. Its crews row ashore, and nobody stops them.",
  "st.end2": "Corvane on the radio: the Armada is going home. The blockade is broken.",
  "st.end3": "That night every light on the Tidewater Coast is burning again.",
  // the credits
  "cr.title": "Sparkwing Squadron",
  "cr.made": "A Forge reference game",
  "cr.zuzu": "Flight Lieutenant Wren Ashby, the pilot",
  "cr.nana": "Squadron Leader Isa Morrow, on the radio",
  "cr.gristle": "Admiral Corvane, who went home",
  "cr.bolts": "Dutch and Penny, on your wings, and Chief Hollis Brand",
  "cr.art": "Every picture painted by the game's own scripts",
  "cr.sound": "Sounds and music made by a script",
  "cr.thanks": "Thanks for flying with the squadron!",
};

/** Name plates on the radio lines are the radio set; the planes and ships tell the rest. */
export const STORY = {
  sequences: {
    intro: [
      {
        text: "st.intro1",
        stage: "harbour",
        row: 150,
        sprites: [
          { look: "ww-light-on", x: 6, y: 6, lift: 1 },
          { look: "ww-light-on", x: 12, y: 4, lift: 1 },
          { look: "ww-light-on", x: 18, y: 6, lift: 1 },
        ],
      },
      {
        text: "st.intro2",
        speaker: "ww-radio",
        stage: "harbour",
        row: 120,
        sprites: [
          { look: "ww-dreadnought", x: 12, y: 6, scale: 1.4 },
          { look: "ww-destroyer", x: 6, y: 9 },
          { look: "ww-destroyer", x: 18, y: 9 },
          { look: "ww-light", x: 4, y: 3 },
          { look: "ww-light", x: 20, y: 3 },
        ],
      },
      {
        text: "st.intro3",
        speaker: "ww-radio",
        stage: "harbour",
        row: 180,
        sprites: [
          { look: "ww-swift", x: 12, y: 10, lift: 3, scale: 1.3 },
          { look: "ww-wingmate", x: 9, y: 12, lift: 3 },
          { look: "ww-wingmate", x: 15, y: 12, lift: 3 },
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
          { look: "ww-dreadnought", x: 12, y: 7, scale: 1.4 },
          { look: "ww-boat", x: 7, y: 10 },
          { look: "ww-boat", x: 17, y: 11 },
          { look: "ww-swift", x: 12, y: 13, lift: 3 },
        ],
      },
      {
        text: "st.end2",
        speaker: "ww-radio",
        stage: "tower",
        row: 10,
        sprites: [
          { look: "ww-swift", x: 12, y: 10, lift: 3, scale: 1.3 },
          { look: "ww-wingmate", x: 9, y: 12, lift: 3 },
          { look: "ww-wingmate", x: 15, y: 12, lift: 3 },
        ],
      },
      {
        text: "st.end3",
        stage: "starlight",
        row: 150,
        sprites: [
          { look: "ww-light-on", x: 3, y: 7, lift: 1 },
          { look: "ww-light-on", x: 7, y: 5, lift: 1 },
          { look: "ww-light-on", x: 10.5, y: 4, lift: 1 },
          { look: "ww-light-on", x: 13.5, y: 4, lift: 1 },
          { look: "ww-light-on", x: 17, y: 5, lift: 1 },
          { look: "ww-light-on", x: 21, y: 7, lift: 1 },
          { look: "ww-swift", x: 12, y: 12, lift: 3 },
          { look: "ww-wingmate", x: 9, y: 14, lift: 3 },
          { look: "ww-wingmate", x: 15, y: 14, lift: 3 },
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
      { look: "ww-light-on", x: 12, y: 6, lift: 1, scale: 1.4 },
      { look: "ww-swift", x: 12, y: 11, lift: 3 },
    ],
  };
}

export const WORLD = {
  title: "game.title",
  stages: [...STAGES],
  bonus: BONUS,
  titleScene: { stage: "harbour", row: 170 },
  callsigns: CALLSIGNS.map((c) => `cs.${c}`),
  // the sorties on the map (screen pixels, between the side panels): up the coast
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
