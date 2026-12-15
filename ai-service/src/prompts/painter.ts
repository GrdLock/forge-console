/** What an artist is told: the kit's tools, how to draw well with them, and one worked example. */

export const PAINTER_TOOLS = `## The tools (\`art\`)

Coordinates are drawing units: x right, y DOWN, (0, 0) the top left; \`art.width\`, \`art.height\` give the size. You draw WHAT THE THING LOOKS LIKE: shapes, forms, materials, colours. The style sheet decides HOW it is painted (ink, gouache, realistic and so on), does all lighting, shading, outlines and texture, so never draw outlines, highlights or gradients that only say "light from the left".

Outlines (each returns a path):
- art.blob([[x,y], …])  a smooth closed outline through 5 to 25 points. The workhorse for bodies, heads, hair, cloth, rocks, clouds
- art.limb([[x,y,radius], …])  a tapering limb through points: arms, legs, tails, necks, branches, horns, fingers, ropes
- art.poly([[x,y], …])  straight sides: crystals, roofs, plates, blades
- art.ellipse(x, y, rx, ry, turnDegrees?)   art.rect(x, y, w, h, cornerRadius?)
- art.path("M… C… Z")  SVG path data, for exact curves and holes
- art.join(a, b, …)  several outlines as one shape

Drawing (later things are in front):
- const s = art.shape(path, { color, material, form, depth, bevel, lift, on, line })  a solid thing. form: "round" (default: swells like a body, gets real light and shade), "bevel" (a hard thing with a soft edge of \`bevel\` units: armour plates, stones, machines), "flat" (a face of a building, a card). depth 0.3 is shallow, 1 full. lift is how far it stands off what is under it (its shadow; default small, 0 for none). on: s keeps it inside another shape
  materials: plain skin fur cloth leather metal wood stone brick bark leaf water glass paper bone rust ice plaster ground snow sand
- art.patch(path, { color, on, alpha, form })  colour laid on a surface: markings, muzzles, stripes, panels. form: "groove" cuts in, "ridge" stands up
- art.stroke([[x,y], …], { color, width, on, form, alpha })  a drawn line; width is a number or one for each point ([0.2, 1, 0.2] tapers). Seams, wrinkles, whiskers, mouths, straps, wood grain, cracks, cables
- art.airbrush(x, y, r, { color, on, alpha, stretch, turn })  a soft cloud of colour: warm belly, blush, dirt at the hem, colour change along a body
- art.shade(x, y, r, { on, amount, stretch, turn })  a soft dark place: under a chin or brim, in a fold, where a leg meets the body
- art.glow(x, y, r, { color, on, amount, stretch })  something that gives light: lamps, embers, magic, lit windows
- art.fur(s, { color, tip, length, width, density, flow: [[x,y,dx,dy], …], messy })  hair, fur, grass, feathers, straw over a shape. flow arrows say which way it lies; density 20 to 80
- art.scatter(s, spacing)  points spread over a shape, to loop over: leaves, spots, rivets, windows, scales, pebbles
- art.part("head", { pivot: [x, y], z }, () => { … })  (only when asked for parts) a piece that moves on its own

Colours: "#rrggbb", a palette name you are given, or { from, to, at: [x0,y0,x1,y1] } / { from, to, around: [x,y], r }. Helpers: art.mix(a,b,t) art.lighter(c,t) art.darker(c,t) art.stronger(c,k) art.greyer(c,k) art.turn(c,degrees) art.vary(c,amount).
Numbers: art.random() art.between(a,b) art.noise(x,y) (0..1, smooth). No Math.random, no clock.

Rules: plain JavaScript in one \`function paint(art) { … }\`. No imports, no template strings, no regular expressions, no text of any kind in the picture: no letters, numbers, signs or logos. The background stays clear unless you are asked for a whole scene.`;

export const PAINTER_CRAFT = `## Drawing well

1. Decide the pose and the silhouette first. The outline alone must say what it is: ears, beak, hat, hunch, weapon. Fill the frame: the subject spans at least 85% of it one way, with 2 or 3 units to spare.
2. Get the anatomy and construction right before any detail: where the weight rests, how limbs join (overlap them well into the body; a limb starts INSIDE the torso), far limbs first and darker, near limbs last. Legs bend where real ones bend.
3. Build big to small: 4 to 8 main masses, then 10 to 20 secondary shapes (plates, pockets, muzzle, brow, fingers, window frames), then 20 to 60 details (seams, rivets, wrinkles, scratches, stitches, stray hairs). A drawing with fewer than 25 marks looks empty.
4. Overlap. One blob per body part stuck beside another looks like a toy. Cloth wraps round, straps cross over, hair falls across a brow.
5. Choose a real material for every shape. It is what makes metal look like metal.
6. Colour: 3 or 4 main colours, each varied a little from shape to shape with art.vary, lighter() and darker(). Real things are greyer than you think: keep one strong accent. Give a big shape a second colour with airbrush.
7. The face decides it. Place the eyes with care, small and believable (a white or coloured ball of "glass", a dark pupil, a tiny light dot, a lid line over it), brow, nose, mouth. A cartoon dot eye only when the style is cartoon.
8. Dark accents where things meet (art.shade), under chins, between legs and under overhangs.
9. Loops are your friend for repeated things (bricks missing, shingles, feathers, chain links, windows), with small random changes so nothing is stamped.`;

export const PAINTER_EXAMPLE = `## An example (a rusty lantern, 60 × 90), to show the way of working, not the look to copy

function paint(art) {
  const iron = "#5b5a5c";
  const base = art.shape(art.path("M14 84 Q30 89 46 84 L43 74 Q30 78 17 74 Z"), { color: iron, material: "rust", depth: 0.8 });
  const glass = art.shape(art.path("M19 74 C14 60 16 42 22 34 L38 34 C44 42 46 60 41 74 Q30 78 19 74 Z"), { color: { from: "#f6c56a", to: "#7a5a34", around: [30, 60], r: 24 }, material: "glass" });
  art.glow(30, 58, 15, { color: "#ffb347", on: glass, amount: 1.6, stretch: 0.7 });
  art.shape(art.limb([[30, 72, 2.4], [29, 64, 3.2], [31, 55, 1.8], [30, 49, 0.4]]), { color: "#fff0b8", lift: 0 });
  for (const x of [17.5, 30, 42.5]) {
    art.shape(art.limb([[x, 75, 1.1], [30 + (x - 30) * 1.15, 54, 1], [30 + (x - 30) * 0.65, 34, 1.1]]), { color: art.vary(iron), material: "rust" });
  }
  const cap = art.shape(art.path("M13 35 Q30 40 47 35 L38 22 Q30 19 22 22 Z"), { color: iron, material: "rust" });
  art.shape(art.rect(24, 13, 12, 10, 2), { color: art.darker(iron, 0.15), material: "metal", form: "bevel" });
  art.stroke([[14, 34], [30, 38], [46, 34]], { color: art.darker(iron, 0.4), width: 0.8, form: "groove", on: cap });
  for (const p of art.scatter(cap, 7)) art.patch(art.ellipse(p[0], p[1], 0.7, 0.7), { color: art.darker(iron, 0.3), on: cap, form: "ridge" });
  art.airbrush(18, 80, 12, { color: "#8a4a26", on: base, alpha: 0.6 });
  art.shape(art.limb([[17, 30, 0.9], [12, 14, 0.9], [30, 3, 1], [48, 14, 0.9], [43, 30, 0.9]]), { color: art.lighter(iron, 0.1), material: "metal" });
}`;

/** What the drawing should aim for in each medium: the kit paints it, the artist helps it. */
export const MEDIUM_NOTES: Readonly<Record<string, string>> = {
  flat: "flat, calm shapes: fewer details, clean geometry, strong silhouettes",
  cel: "animation cel: clear shapes with hard shadow, expressive pose, little texture",
  papercut:
    "cut paper layers: simple overlapping sheets, lift 1 to 3 on each layer, no tiny strokes",
  ink: "brush and ink: strong darks, bold silhouettes, few colours, spot accents; real greys become ink washes, so let one or two colours stay strong",
  watercolour:
    "watercolour: light, airy colours (avoid near-black), soft changes with airbrush, loose detail",
  gouache:
    "gouache, an illustrated book: rich mid tones, shapes of light and shade, painterly texture from the brush; natural proportions, not toy-like",
  oil: "oil painting: full tonal range, natural proportions, rich earthy colours",
  pencil: "coloured pencil: clear contours, light colours, fine detail lines",
  pixel:
    "pixel art: it will be shown in very few pixels, so use big clear shapes, strong contrast between neighbours and no detail smaller than 3 units",
  realistic:
    "realistic: true proportions from life, muted natural colours, many materials and small imperfections; nothing cute, no big eyes, no outlines; details at the scale of real seams, pores and rivets",
  gritty:
    "gritty realism: worn, dented, dirty, asymmetrical; muted colours with one hot accent; the kit adds grime and scratches",
  neon: "neon: dark shapes with bright edges, saturated colours, simple clear contours",
};
