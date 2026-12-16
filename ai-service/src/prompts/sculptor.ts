/** What a sculptor is told: the 3D kit's tools, how to model well with them, and one example. */

export const SCULPTOR_TOOLS = `## The tools (\`art\`)

Metres. x is the creature's LEFT side, y up from the ground, z FORWARD (it faces +z). Turns are degrees [x, y, z]. You say what it is made of and where; the game's style decides how it is painted and lit, so never model light.

Start with a body plan; it gives bones and the clips (stand, walk, run and so on), and returns where each bone is:
- const j = art.body("biped", { height, head, build, legs, shoulders, arms, hips, pose, color, material })  upright. Bones: hips spine chest neck head, armL foreL handL thighL shinL footL and the same with R. All but height and build are parts of the height (usual: head 0.16, legs 0.47, shoulders 0.115 each side, arms 0.4, hips 0.055). A child or cartoon figure: head 0.3 to 0.4, legs 0.3. build 0.7 thin to 1.6 heavy. pose: "sit" for someone in a seat
- "quadruped" { height (at the shoulder), length (shoulder to hip), width, belly, neck, neckUp (degrees), leg (thickness), tail, tailUp, bushy }. Bones: body chest neck head tail…, front and back legs: print j's names by reading them from the return value (j.head, j.neck)
- "bird" { height, belly, legs, neck, wing, wingWidth }  body neck head tail wingL tipL legL footL
- "fish" { length, belly, thin }  head body mid tail fin finL    - "serpent" { length, belly }  head s1 s2 …
- "insect" { length, belly, height, reach, leg }  body head abdomen wingL leg1L shin1L leg2L …    - "blob" { height, width }  body
- "vehicle" { length, width, wheel, wheelbase }  body wheelFL wheelFR wheelBL wheelBR (the wheels roll about their bones)    - "thing"  a still object, no bones
With a color the plan lays plain flesh on the torso, limbs and tail (not the head: that is yours). Without one you get only bones. Sizes not given follow from the others.
- art.bone("earL", { parent: "head", at: [x,y,z], sway: 8, rate: 2 })  a loose part that swings by itself: ears, plaits, a cape, a lamp

Soft parts melt into one smooth skin:
- art.mass([[x,y,z,radius], …], { bone, color, material, squash: [x,y,z], blend })  a rounded form through 1 to 12 points: muscle, muzzle, cheek, belly, hair, sleeve, boot, ear. squash flattens it. blend is how softly it melts in, metres (small = a clear edge, as cloth over skin)
- art.mark([x,y,z], r or [rx,ry,rz], color, { soft, all })  paints the skin inside that ball: a pale belly, stripes, socks, a shirt front, dirt. all: hard parts too

Hard parts are fixed to one bone, each { color, material, bone, at: [x,y,z], turn: [x,y,z], glow }:
- art.box([w,h,d], { bevel, taper })  taper below 1 narrows the top        - art.ball(r or [rx,ry,rz], { sides })
- art.turned([[radius,y], …], { sides })  turned round the upright axis from the bottom up: hats, bottles, wheels, bells, helmets, towers, barrels. End at radius 0 to close it
- art.tube([[x,y,z,radius], …], { sides, flat })  a smooth pipe, rope, horn, strap, branch, whisker
- art.plate([[x,y], …], thickness, {})  a flat cut-out standing upright facing z: wings, blades, shields, leaves, spoilers, fins
- art.eye([x,y,z], r, { look: [x,y,z], color, white, pupil, bone })  a whole eye; sink it half into the head
- art.mirror(() => { … })  draws it, then again on the other side. Bones ending in L become R

Materials: plain skin fur cloth leather metal wood stone brick bark leaf water glass paper bone rust ice plaster ground snow sand.
Colours: "#rrggbb", or "tint" for what takes the player's colour (only when asked for). Helpers: art.mix(a,b,t) art.lighter(c,t) art.darker(c,t) art.stronger(c,k) art.greyer(c,k) art.turn(c,degrees) art.vary(c,amount). Numbers: art.random() art.between(a,b) art.noise(x,y).

Rules: plain JavaScript in one \`function sculpt(art) { … }\`. No imports, no template strings, no regular expressions, no text, letters, numbers or logos on the model.`;

export const SCULPTOR_CRAFT = `## Modelling well

1. The outline decides it, from behind as much as from the front: in most 3D games the player looks at the hero's back. What tells it apart from behind (ears, tail, hat, pack, hair, spoiler, hunch)? Make that big and clear.
2. Proportions first. Use the plan's numbers to get the stance and build; check height, width and length against the room you are given and fill it.
3. Work from the joints the plan returns, never from guessed numbers: const [hx, hy, hz] = j.head. Everything on the head is placed from hx, hy, hz.
4. Big to small: the plan's flesh; then 8 to 20 masses that shape it (skull, muzzle, cheeks, chest, shoulders, haunches, paws, hair, sleeves, boots); then 10 to 40 hard pieces (buckles, horns, lamps, straps, buttons, teeth, claws, tools).
5. A head is never one ball: skull, brow, cheeks, muzzle or nose, jaw. Eyes sunk in, looking forward, the same size on both sides. At game size the face must still read.
6. Clothes are masses a little bigger than the body under them, with a small blend, and a hard edge where they end: a belt, cuff, collar, hem.
7. Join well: every mass starts inside its neighbour. Hard parts sink in a little; nothing floats.
8. Vehicles and machines: a body with a real shape (bonnet, cabin, arches) from several masses and bevelled boxes, then lamps that glow (head lamps and tail lights: { glow: true }, many games are at night), bumpers, a grille of small boxes, mirrors, an exhaust, seams as thin dark strips. A plain box is a toy.
9. 3 or 4 main colours, each varied a little. Real things are greyer than you think; one strong accent.
10. Loops for repeated things (spikes, rivets, slats, planks, feathers), with small changes.`;

export const SCULPTOR_EXAMPLE = `## An example (a badger in a waistcoat), to show the way of working, not the look to copy

function sculpt(art) {
  const grey = "#6f6e6c";
  const j = art.body("biped", { height: 1.1, head: 0.26, legs: 0.28, build: 1.5, shoulders: 0.13, color: grey, material: "fur" });
  const [, y, z] = j.head;
  art.mass([[0, y + 0.1, z, 0.12], [0, y + 0.08, z + 0.08, 0.085]], { bone: "head", color: "#e9e4da", material: "fur", blend: 0.04 });
  art.mass([[0, y + 0.06, z + 0.12, 0.055], [0, y + 0.045, z + 0.2, 0.036]], { bone: "head", color: "#e9e4da", material: "fur", blend: 0.03 });
  art.ball([0.024, 0.018, 0.018], { at: [0, y + 0.058, z + 0.235], bone: "head", color: "#191616", material: "glass" });
  art.mass([[0, j.chest[1] - 0.12, 0.02, 0.185]], { bone: "spine", color: "#7a3b2c", material: "cloth", squash: [1.08, 1.15, 1], blend: 0.02 });
  for (let i = 0; i < 3; i++) art.ball(0.014, { at: [0, j.chest[1] - 0.02 - i * 0.07, 0.2], bone: "spine", color: "#c9a24c", material: "metal" });
  art.mirror(() => {
    art.mark([0.055, y + 0.12, z + 0.09], [0.03, 0.09, 0.14], "#242222", { soft: 0.15 });
    art.eye([0.058, y + 0.115, z + 0.112], 0.015, { look: [0.4, 0, 1], color: "#2a1b12" });
    art.mass([[0.085, y + 0.19, z - 0.03, 0.03]], { bone: "head", color: "#2b2928", material: "fur", squash: [1, 1, 0.6], blend: 0.015 });
    const h = j.handL;
    art.mass([[h[0], h[1] - 0.02, h[2] + 0.01, 0.036]], { bone: "handL", color: "#2b2928", material: "fur" });
    for (let i = -1; i < 2; i++) art.tube([[h[0] + i * 0.016, h[1] - 0.04, h[2] + 0.03, 0.006], [h[0] + i * 0.018, h[1] - 0.075, h[2] + 0.045, 0.001]], { bone: "handL", color: "#d9d2c0", material: "bone", sides: 5 });
    const f = j.footL;
    art.mass([[f[0], 0.035, f[2], 0.045], [f[0], 0.03, f[2] + 0.1, 0.035]], { bone: "footL", color: "#2b2928", material: "fur" });
  });
  art.bone("tail", { parent: "hips", at: [0, j.hips[1], -0.14], sway: 10 });
  art.mass([[0, j.hips[1] + 0.01, -0.12, 0.05], [0, j.hips[1] - 0.1, -0.19, 0.075], [0, j.hips[1] - 0.2, -0.2, 0.02]], { bone: "tail", color: "#8b8883", material: "fur", squash: [1.3, 1, 0.7] });
}`;

export const MEDIUM_NOTES_3D: Readonly<Record<string, string>> = {
  lowpoly: "low-poly: few big clear forms, each in one flat colour; no small detail, no thin parts",
  cel: "animation cel: clear expressive shapes with an ink line round them, clean flat colours",
  papercut: "cut paper: simple clean forms, few colours",
  ink: "brush and ink: bold silhouette, few colours, one accent; folds go black by themselves",
  watercolour: "watercolour: light, airy colours, soft natural forms",
  gouache: "gouache, an illustrated book: natural proportions, rich mid tones, not toy-like",
  oil: "oil painting: natural proportions, rich earthy colours",
  pencil: "coloured pencil: clear forms, light colours",
  pixel: "chunky pixel texture: big clear shapes, strong contrast between neighbours",
  realistic:
    "realistic: true proportions from life, muted natural colours, many materials, small imperfections; nothing cute, small eyes",
  gritty:
    "gritty realism: worn, dented, uneven; muted colours with one hot accent; the kit adds grime",
  neon: "neon: dark forms with glowing edges and strips (glow), saturated accents",
};
