/** Every word Wexley Hall shows, by key. Hints name buttons only through `{btn:…}`. */
export const TEXT: Record<string, string> = {
  "game.title": "The Keeper of Wexley Hall",
  "game.description":
    "A museum of curiosities is closing, and its exhibits move at night. Keep the hall until dawn: watch, listen and keep the doors.",
  "ui.subtitle": "Seven nights before the auction. Keep the hall until dawn.",
  "ui.menu.begin": "Begin the first night",
  "ui.menu.continue": "Continue: night {0}",
  "ui.menu.night": "Choose a night:  < {0} >",
  "ui.menu.helper.on": "Helper mode: on",
  "ui.menu.helper.off": "Helper mode: off",
  "ui.menu.leave": "Leave",
  "ui.menu.resume": "Keep going",
  "ui.menu.retry": "Start from the last checkpoint",
  "ui.menu.quit": "Back to the title",
  "ui.choose": "{btn:up} {btn:down} Choose    {btn:a} Select",
  "ui.gentle": "Gentle setting",
  "ui.next": "{btn:a} Next    {btn:back} Skip",
  "ui.continue": "{btn:a} Continue",
  "ui.paused": "Journal",
  "ui.journal.tasks": "Tonight's duties",
  "ui.sneaking": "Sneaking",
  "ui.keys":
    "{btn:a} Use    {btn:b} Torch    {btn:l} {btn:r} Step aside    {btn:y} Run    {btn:x} Sneak    {btn:start} Journal",
  "ui.close": "{btn:a} Put it down",
  "ui.card.night": "Night {0}",
  "ui.card.controls":
    "{btn:up} {btn:down} Walk    {btn:left} {btn:right} Turn    {btn:l} {btn:r} Step aside    {btn:y} Run (hold)    {btn:x} Sneak    {btn:a} Use    {btn:b} Torch    {btn:start} Journal and map",
  "ui.card.go": "{btn:a} Clock in",
  "ui.found": "It found you.",
  "ui.found.retry": "{btn:a} Try again from the last checkpoint",
  "ui.found.quit": "{btn:back} Back to the title",
  "ui.dawn": "Six o'clock",
  "ui.dawn.stats": "Read {0}    Hid {1} times    Kept out {2} times",
  "ui.hour.0": "12 AM",
  "ui.hour.1": "1 AM",
  "ui.hour.2": "2 AM",
  "ui.hour.3": "3 AM",
  "ui.hour.4": "4 AM",
  "ui.hour.5": "5 AM",
  "ui.hour.6": "6 AM",
  "ui.battery": "Torch {0}%",
  "ui.torch-on": "{btn:b} Torch on",
  "ui.torch-off": "{btn:b} Torch off",
  "ui.no-torch": "No torch yet.",
  "ui.power": "Power {0}%",
  "ui.power.out": "The lodge's power has gone.",
  "ui.go-lodge": "Go back to the lodge and sit at the desk.",
  "ui.late": "It's late. Finish the work order, then back to the lodge.",
  "ui.finish-first": "The work order isn't finished.",
  "ui.locked": "Locked.",
  "ui.needs-key": "It needs a key.",
  "ui.door.open": "{btn:a} Open the door",
  "ui.door.shut": "{btn:a} Shut the door",
  "ui.hidden": "Hiding. Listen.    {btn:a} Come out",
  "ui.monitor.hint": "{btn:left} {btn:right} Camera    {btn:a} Leave the monitor",
  "ui.cam.rec": "REC",
  "ui.lodge.desk": "{btn:left} Left door    {btn:right} Right door    {btn:up} Cameras",
  "ui.lodge.left": "{btn:a} Shutter    {btn:right} Desk",
  "ui.lodge.right": "{btn:a} Shutter    {btn:left} Desk",
  "ui.lodge.hatch": "{btn:a} Hatch    {btn:up} Desk",
  "ui.lodge.monitor": "{btn:left} {btn:right} Camera    {btn:down} Desk",
  "ui.shutter.down": "Shutter down",
  "ui.shutter.up": "Shutter up",
  "ui.lamp.left": "Left door lamp",
  "ui.lamp.right": "Right door lamp",
  "ui.lamp.hatch": "Hatch lamp",
  "ui.digit": "{0}",
  "ui.switch.up": "UP",
  "ui.switch.down": "DOWN",
  "ui.caret": "^",
  "ui.wrong": "That isn't it.",
  "ui.panel.hint":
    "{btn:left} {btn:right} Choose    {btn:up} {btn:down} Change    {btn:a} Try it    {btn:back} Leave",
  "ui.panel.sequence": "{btn:left} {btn:right} Choose    {btn:a} Next in order    {btn:back} Leave",

  "room.west-gallery": "West Gallery",
  "room.wax-hall": "Wax Hall",
  "room.entrance": "Entrance Hall",
  "room.lodge": "Porter's Lodge",
  "room.west-corridor": "West Corridor",
  "room.east-corridor": "East Corridor",
  "room.fuse-room": "Fuse Room",
  "room.store": "Store",
  "cam.entrance": "CAM 1  ENTRANCE HALL",
  "cam.wax": "CAM 2  WAX HALL",
  "cam.gallery": "CAM 3  WEST GALLERY",
  "cam.corridor": "CAM 4  EAST CORRIDOR",

  "night.1.title": "The Inventory",
  "night.1.subtitle": "Wexley Hall, the first night",
  "night.1.adds": "The Wax Hall. Keep what you are afraid of in the light.",
  "dawn.1":
    "Grey light at the high windows. The vans come in six days. In the logbook, under Marsh's last line, you write: \"All quiet. Three wax figures tagged.\" You don't write that one of them was facing the other way.",

  "task.order": "Read the work order on the lodge desk.",
  "task.torch": "Take the torch from its hook.",
  "task.cameras": "Check the cameras at the lodge monitor.",
  "task.tag": "Tag the figures in the Wax Hall, in catalogue order.",
  "task.locker": "Open the supply locker in the store.",
  "task.fuses": "Mend the fuses in the fuse room.",
  "hint.order": "The desk is in the lodge, where you are sitting.",
  "hint.torch": "By the lodge's west shutter, on a hook.",
  "hint.cameras": "The monitor is on the lodge desk.",
  "hint.tag": "North of the Entrance Hall, through the arch. The cases are numbered.",
  "hint.locker":
    "The store is off the East Corridor. The long-case clock in the Entrance Hall knows the code.",
  "hint.fuses": "The fuse room is off the East Corridor. The chart on its wall shows the breakers.",

  "prompt.read": "{btn:a} Read the work order",
  "prompt.logbook": "{btn:a} Read Marsh's logbook",
  "prompt.torch": "{btn:a} Take the torch",
  "prompt.monitor": "{btn:a} Watch the cameras",
  "prompt.card": "{btn:a} Read the catalogue card",
  "prompt.tag": "{btn:a} Tag the figure",
  "prompt.clock": "{btn:a} Look at the clock",
  "prompt.locker": "{btn:a} Try the locker",
  "prompt.chart": "{btn:a} Read the fuse chart",
  "prompt.fusebox": "{btn:a} Open the fuse box",
  "prompt.portrait": "{btn:a} Look at the portrait",
  "prompt.front": "{btn:a} Try the front door",
  "prompt.desk": "{btn:a} Sit at the desk until dawn",
  "prompt.hide": "{btn:a} Hide",

  "panel.locker": "SUPPLY LOCKER",
  "panel.fuses": "FUSE BOX: MAIN",

  "sub.torch": "Heavy. The battery's half dead, probably.",
  "sub.cameras": "The figure in the Wax Hall. Was it facing the camera before?",
  "sub.wax-hall": "Something smells of candles.",
  "sub.tag": "Tagged.",
  "sub.blackout": "The lights. All of them.",
  "sub.locker": "A fuse, and fresh batteries.",
  "sub.fuses": "The lights come back. Mostly.",
  "sub.fusebox-early": "The fuses are fine. For now.",
  "sub.front": "Locked from outside until the morning.",

  "note.work-order":
    "HALLORAN & DEAN, AUCTIONEERS. Night keeper's duties, Wexley Hall. Keep the torch with you. Check the cameras. Tag the wax figures in catalogue order (cases 1, 2, 3). Keep the lodge from five o'clock: the shutters lock from inside. Do not leave before six.",
  "note.logbook":
    "Logbook, T. Marsh. Night 3: the lamplighter was in a different place on camera 2. Told the day man. He laughed. Night 4: don't turn your back on it. Keep it lit. When it's lit it can't",
  "note.clock":
    "The long-case clock has stopped at {0}{1}:{2}{3}. Someone has chalked the same four numbers on the store's locker door.",
  "note.fuses": "MAIN BREAKERS, left to right: {0} {1} {2} {3} {4}    (1 is up, 0 is down)",
  "note.portrait":
    "Cornelius Wexley, 1851 to 1931, founder. Painted with his hand on a little brass key. The eyes have been scratched out of the canvas.",
  "card.lamplighter":
    "THE LAMPLIGHTER. Wax, glass eyes, iron pole. Made in 1889 for Mr. Wexley. Mr. Wexley asked that the figure always be kept in good light, and that no keeper turn his back on it.",

  "threat.lamplighter": "The Lamplighter",
  "rule.lamplighter":
    "It moves only when nothing sees it. Keep it in your torch or on a camera, and back away facing it.",

  "story.intro.1":
    "Wexley Hall. A museum of curiosities on a foggy northern coast, founded in 1889 by Cornelius Wexley.",
  "story.intro.2":
    "After a hundred and thirty years it is closing. In seven days its collection goes to auction.",
  "story.intro.3":
    "The auction house needs a night keeper while it is packed. The last one, Tobias Marsh, left in the middle of a shift and never came back for his wages.",
  "story.intro.4": "You are Ada Rook. It is midnight, and this is your first night.",
  "story.ending.1":
    "Wexley Hall was sold that spring, piece by piece. Nothing was ever reported missing.",
  "story.ending.2":
    "The new keeper of a museum in another town says the clockwork curator in its glass case is the quietest thing in the building. They keep it in good light.",
  // ---- the new wings
  "room.maritime": "Maritime Wing",
  "room.chart-room": "Chart Room",
  "room.lower-gallery": "Lower Gallery",
  "room.landing": "Upper Landing",
  "room.natural-history": "Natural History",
  "room.specimen-store": "Specimen Store",
  "room.upper-corridor": "Upper Corridor",
  "room.theatre": "Puppet Theatre",
  "room.study": "Cornelius's Study",
  "room.archive": "Archive",
  "room.lantern-room": "Lantern Room",
  "room.boiler-room": "Boiler Room",
  "room.generator": "Generator Room",
  "room.cages": "Store Cages",
  "room.passage": "Service Passage",
  "room.workshop": "Workshop",
  "cam.maritime": "CAM 5  MARITIME WING",
  "cam.lower": "CAM 6  LOWER GALLERY",
  "cam.nh": "CAM 7  NATURAL HISTORY",
  "cam.theatre": "CAM 8  PUPPET THEATRE",
  "cam.generator": "CAM 9  GENERATOR",
  "cam.workshop": "CAM 10  WORKSHOP",

  // ---- shared
  "prompt.recording": "{btn:a} Play the wax cylinder",
  "prompt.keypad": "{btn:a} Try the keypad",
  "prompt.leave": "{btn:a} Leave Wexley Hall",

  // ---- night 2: The Sounding Room
  "night.2.title": "The Sounding Room",
  "night.2.subtitle": "Wexley Hall, the second night",
  "night.2.adds": "The Maritime Wing. Something down there can hear you breathe.",
  "note.order-2":
    "HALLORAN & DEAN. Night 2. The Maritime Wing is open to you tonight (key on the hook). The tide gates under the lower gallery leak: close them in the order on the harbour chart, or the pumps can't keep up. The pump handle is locked in the chart room. Keep it quiet in there. The day men say the water carries sound.",
  "note.logbook-2":
    "Logbook, T. Marsh. Night 6: the diving suit isn't in the lower gallery. Water on the stairs, in boot prints. It doesn't care about the torch. It came straight for me when I ran. Walked, after that. Walked everywhere.",
  "task.gates": "Close the tide gates in the Maritime Wing, in the harbour chart's order.",
  "task.bellcode": "Open the chart-room keypad for the pump handle.",
  "task.pump": "Start the pump in the flooded Lower Gallery.",
  "hint.gates":
    "The Maritime Wing is off the East Corridor. The order is on the harbour chart in the chart room; the gate panel is on the hall's east wall.",
  "hint.bellcode":
    "The ship's log on the Maritime Wing's notice board counts the bells. The keypad is in the chart room.",
  "hint.pump":
    "Through the arch at the south of the Maritime Wing, or the store's back door. The water is loud: wade slowly, or ring the bell to draw it off.",
  "prompt.harbour-chart": "{btn:a} Read the harbour chart",
  "prompt.gate-panel": "{btn:a} Work the tide gates",
  "prompt.bell-log": "{btn:a} Read the ship's log",
  "prompt.pump": "{btn:a} Pull the pump handle",
  "prompt.bell": "{btn:a} Ring the ship's bell",
  "note.harbour-chart":
    "WEXLEY HARBOUR, 1891. In pencil along the margin, in a careful hand: tide gates to be shut {0}, {1}, {2}, {3}.",
  "note.bell-log":
    "From the log of the Margaret Ann: watches struck {0}, {1}, {2}, {3} bells the night she was lost. Mr. Wexley kept it as his chart-room code.",
  "panel.gates": "TIDE GATES",
  "panel.bellcode": "CHART ROOM",
  "part.gate-north": "Gate 1, North",
  "part.gate-east": "Gate 2, East",
  "part.gate-south": "Gate 3, South",
  "part.gate-west": "Gate 4, West",
  "sub.maritime": "Salt. And something dripping, a long way down.",
  "sub.gates": "The gates groan shut. Below, the water slaps the walls.",
  "sub.flood": "The lights go. Down in the Lower Gallery, something heavy steps into the water.",
  "sub.bellcode": "The pump handle. Cold, and wet.",
  "sub.lower-gallery": "Knee-deep. Every step is loud.",
  "sub.pump": "The pump coughs and starts. The water begins to fall.",
  "sub.pump-early": "The pump needs its handle.",
  "sub.bell": "The bell rings out over the wing. Everything that hears it turns.",
  "card.diver":
    "THE DIVER. Brass, canvas and lead, from the salvage of the Margaret Ann. Its glass is fogged from inside. Mr. Wexley asked that visitors speak softly in this wing.",
  "threat.diver": "The Diver",
  "rule.diver":
    "It is blind and hears everything: running, water, doors. Walk, sneak through the water, and ring the bell to draw it away.",
  "note.recording-1":
    'A wax cylinder, Cornelius Wexley\'s voice, 1929: "I have built a keeper for the hall. When I am gone it will keep the collection together. Every piece, in its place. Always."',
  "dawn.2":
    "The pump runs until the vans' first light. There are wet boot prints from the Lower Gallery to the lodge's right shutter, and they stop there. You mop them before the day man comes.",

  // ---- night 3: Specimens
  "night.3.title": "Specimens",
  "night.3.subtitle": "Wexley Hall, the third night",
  "night.3.adds": "Natural History, upstairs. Your torch is the most dangerous thing in it.",
  "note.order-3":
    "HALLORAN & DEAN. Night 3. Natural History is open tonight (the grand stair). The specimen cases are dark: reset their breakers by the wiring card, then find the stair key in the specimen drawers for the movers. Mind the moth's jar. It is very old, and very large.",
  "note.logbook-3":
    "Logbook, T. Marsh. Night 9: the moth's jar is cracked. I swear it wasn't. Night 10: it went for the torch. Not me. The torch. Light off and it flew right past.",
  "task.cases": "Reset the specimen-case lights in Natural History.",
  "task.drawers": "Open the specimen drawers in the store for the stair key.",
  "hint.cases":
    "Up the grand stair from the Entrance Hall. The wiring card is on the plaque by the east door; the board is on the west wall.",
  "hint.drawers":
    "The specimen store is through the small door at the west end of Natural History. The index card is on the drawers.",
  "prompt.wiring-card": "{btn:a} Read the wiring card",
  "prompt.case-board": "{btn:a} Open the case board",
  "prompt.index-card": "{btn:a} Read the index card",
  "prompt.drawer-lock": "{btn:a} Try the drawer lock",
  "note.wiring-card":
    "CASE LIGHTING, breakers left to right: {0} {1} {2} {3} {4}    (1 is up, 0 is down)",
  "note.index-card":
    "Specimen index: Lepidoptera, the great moth. Drawer {0}{1}{2}{3}. A note under it: keep its case light on, and your own off.",
  "panel.cases": "CASE LIGHTING",
  "panel.drawers": "SPECIMEN DRAWERS",
  "sub.natural-history": "Glass eyes in every case. Hundreds of them.",
  "sub.jar": "Glass breaks somewhere in the dark. Then wings, slow and enormous.",
  "sub.drawers": "The stair key, in a drawer of pinned beetles.",
  "card.moth":
    "THE GREAT MOTH. Wingspan eight feet. Collected 1902, source not recorded. Mr. Wexley asked that it be displayed in low light, and that keepers carry no lamp past its case.",
  "threat.moth": "The Moth",
  "rule.moth":
    "It sees nothing but light. With your torch off it can't find you; with it on, it comes from across the room.",
  "note.recording-2":
    "A wax cylinder, Cornelius Wexley, 1930: \"The keeper asks me what 'always' means. I told it: as long as there is a Wexley Hall. I should have chosen my words with more care.\"",
  "dawn.3":
    "At six there are grey wing-scales on the lodge's window, in the shape of a hand pressed flat. Halloran rings to say the movers come in three days. You say everything is fine.",

  // ---- night 4: The Last Performance
  "night.4.title": "The Last Performance",
  "night.4.subtitle": "Wexley Hall, the fourth night",
  "night.4.adds": "The Puppet Theatre. They are small, and they come through the walls.",
  "note.order-4":
    "HALLORAN & DEAN. Night 4. The theatre and the archive are open. Set the stage lights by the lantern slide so the photographer can work tomorrow, then open the archive safe for Mr. Wexley's papers. The combination is in his ledger, in the study.",
  "note.logbook-4":
    "Logbook, T. Marsh. Night 13: three of them. Little ones. Heard them in the ducts all night. Got into a cupboard and they walked straight past, giggling. Don't let them see you go in.",
  "task.board": "Set the theatre's lighting board by the lantern slide.",
  "task.safe": "Open the archive safe.",
  "task.released": "Get out of the archive.",
  "hint.board":
    "The upper corridor runs east from the landing. The slide is in the Lantern Room; the board is on the theatre's west wall.",
  "hint.safe":
    "The ledger is on Cornelius's desk in the study. The safe is in the archive's corner.",
  "hint.released": "The archive's release lever is at its south end.",
  "prompt.slide": "{btn:a} Look at the lantern slide",
  "prompt.lighting-board": "{btn:a} Work the lighting board",
  "prompt.study-ledger": "{btn:a} Read the ledger",
  "prompt.safe": "{btn:a} Try the safe",
  "prompt.release": "{btn:a} Pull the release",
  "note.slide":
    "A painted glass slide of the stage, lit for the last performance: lamps {0} {1} {2} {3} {4} {5}    (1 on, 0 off)",
  "note.study-ledger":
    "Cornelius's ledger, the last page: 'Archive, for the keeper's papers: {0}{1}{2}{3}{4}. Let no one sell them.'",
  "panel.board": "STAGE LIGHTING",
  "panel.safe": "ARCHIVE SAFE",
  "sub.theatre": "Strings hang from the flies. None of them hold anything.",
  "sub.board": "The stage lights come up. Somewhere in the walls, small hands clap.",
  "sub.lockdown": "The archive shutters slam down behind you. The lock is on a timer.",
  "sub.released": "The shutters lift. Get out.",
  "card.troupe":
    "THE TROUPE. Three marionettes, carved for the hall's theatre in 1897. Mr. Wexley asked that the theatre be locked at night, and that keepers never let them see where they hide.",
  "threat.troupe": "The Troupe",
  "rule.troupe":
    "They travel the ducts and are quick. Hide where they didn't see you go in and they'll lose you.",
  "note.recording-3":
    'A wax cylinder, Cornelius Wexley, 1930: "My son wants to sell the collection when I die. The keeper heard him. It has not let him into the hall since."',
  "dawn.4":
    "There are three small chairs at the lodge window when the sun comes up, set out neatly, facing in. You put them back in the theatre. They are heavier than they look.",

  // ---- night 5: Below Stairs
  "night.5.title": "Below Stairs",
  "night.5.subtitle": "Wexley Hall, the fifth night",
  "night.5.adds": "The cellars. The power is yours to keep now, and something keeps the time.",
  "note.order-5":
    "HALLORAN & DEAN. Night 5. Mains are off for the move. Start the cellar generator (the starting order is on its sticker), bring the boiler down to safe by its gauge note, and fetch the workshop key from store cage 7 for the valuers. They want to see the workshop. No one has opened it since 1931.",
  "note.logbook-5":
    "Logbook, T. Marsh. Night 18: the clocks all chime together now, every few minutes, and every time they do it knows where I am. Unless I'm hidden. The workshop door was open this morning. Last entry. I'm not coming back.",
  "task.generator": "Start the generator below stairs.",
  "task.boiler": "Bring the boiler down to safe.",
  "task.cage": "Open store cage 7 for the workshop key.",
  "hint.generator":
    "The service stair is at the end of the West Corridor. The sticker is on the generator room's north wall.",
  "hint.boiler": "The gauge note is by the boiler room's door; the valves are on its north wall.",
  "hint.cage": "The crate tally is on the cages' south wall. Cage 7's keypad is on the east wall.",
  "prompt.sticker": "{btn:a} Read the sticker",
  "prompt.generator": "{btn:a} Start the generator",
  "prompt.gauge-note": "{btn:a} Read the gauge note",
  "prompt.boiler": "{btn:a} Work the boiler valves",
  "prompt.tally": "{btn:a} Read the crate tally",
  "prompt.cage": "{btn:a} Try cage 7",
  "note.sticker": "STARTING ORDER (faded): {0}, {1}, {2}, {3}, {4}.",
  "note.gauge-note":
    "BOILER: to bring her down, valves {0} {1} {2} {3} {4} {5}    (1 open, 0 shut)",
  "note.tally":
    "CAGE 7, crates counted: {0} {1} {2} {3}. Workshop key inside, by order of the trustees.",
  "panel.generator": "GENERATOR",
  "panel.boiler": "BOILER VALVES",
  "panel.cage": "CAGE 7",
  "part.fuel": "1  Fuel tap",
  "part.choke": "2  Choke",
  "part.primer": "3  Primer",
  "part.crank": "4  Crank",
  "part.switch": "5  Run switch",
  "sub.below": "Coal dust, and a ticking that isn't a clock.",
  "sub.generator": "The generator catches. Somewhere behind a heavy door, a key starts to turn.",
  "sub.boiler": "The needle falls to safe.",
  "sub.cage": "A small brass key on a hook, labelled in Cornelius's hand: THE WARDEN.",
  "card.warden":
    "THE WARDEN. Clockwork, porcelain and glass, built by Cornelius Wexley in his workshop, 1929 to 1931. It keeps the hall. Mr. Wexley asked that it be wound by no one but himself.",
  "threat.warden": "The Warden",
  "rule.warden":
    "It is slow, it opens any door, and each time the clocks chime it knows where you are. Be hidden when they chime, and keep moving.",
  "note.recording-4":
    'A wax cylinder, Cornelius Wexley, 1931: "It will not let the collection go. If you are hearing this, keeper, it will not let you go either. Its key is the only way."',
  "dawn.5":
    "The generator runs until dawn. The workshop door stands open. Inside, on the bench, the Warden's winding chart, and beside it a note in a hand you know from the logbook: 'Bring the parts back to it. All four.'",

  // ---- night 6: Closing Time
  "night.6.title": "Closing Time",
  "night.6.subtitle": "Wexley Hall, the last night",
  "night.6.adds": "Everything is awake and every door is open. Take back what it keeps.",
  "note.order-6":
    "HALLORAN & DEAN. Night 6. The vans arrive at six. The valuers say the Warden can't be moved while it runs, and that it was built to be stopped with four parts taken from the other exhibits. Bring them to the workshop and wind it down. Then you may go home.",
  "note.logbook-6":
    "Under Marsh's last entry, in pencil, very neat, in no hand you know: 'Every piece in its place. Always.'",
  "task.lantern": "Take the Lamplighter's lantern from the Wax Hall.",
  "task.valve": "Take the Diver's valve from the Lower Gallery.",
  "task.pin": "Take the Moth's pin from Natural History.",
  "task.crossbar": "Take the Troupe's crossbar from the theatre stage.",
  "task.wound": "Wind the Warden down in the workshop.",
  "hint.lantern": "The lantern hangs in the Wax Hall, by the Lamplighter's place.",
  "hint.valve": "The valve lies in the water of the Lower Gallery.",
  "hint.pin": "The great brass pin is on the moth's plinth in Natural History.",
  "hint.crossbar": "The crossbar is on the theatre stage.",
  "hint.wound": "The winding gear is on the workshop's east wall. The chart is on the bench.",
  "prompt.take-lantern": "{btn:a} Take the lantern",
  "prompt.take-valve": "{btn:a} Take the valve",
  "prompt.take-pin": "{btn:a} Take the pin",
  "prompt.take-crossbar": "{btn:a} Take the crossbar",
  "prompt.winding-chart": "{btn:a} Read the winding chart",
  "prompt.winding-gear": "{btn:a} Wind the Warden down",
  "note.winding-chart":
    "TO STOP THE KEEPER: the seven ratchets, {0} {1} {2} {3} {4} {5} {6}    (1 set, 0 free)",
  "panel.wind": "WINDING GEAR",
  "sub.take-lantern": "The lantern. Behind you, wax creaks.",
  "sub.take-valve": "The valve. The water around you goes very still.",
  "sub.take-pin": "The pin. Above you, wings open.",
  "sub.take-crossbar": "The crossbar. In the walls, the giggling stops.",
  "sub.wound":
    "The ratchets catch, one by one. The ticking slows. The front door's locks fall open.",
  "sub.front-6": "Locked. It keeps the doors tonight.",
  "note.recording-5":
    'A wax cylinder, Cornelius Wexley, the last: "Keeper, I was wrong. A collection is not a promise. Let them go. Let them all go, and rest."',
  "dawn.6":
    "You walk out at six with the Warden's key in your pocket. The vans are coming up the drive. Behind you the hall is quiet, every exhibit in its place, and the clocks have stopped.",

  "credits.1": "The Keeper of Wexley Hall",
  "credits.2": "Made with Forge",
  "credits.3": "Every model, texture and sound made by script",
  "credits.4": "Thank you for keeping the hall",
};
