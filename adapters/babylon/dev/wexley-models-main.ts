/**
 * Dev only: a viewer for Wexley's script-built models (games/wexley/assets/*.glb), lit as the hall
 * will be: near dark, a torch from the camera, a warm case light from below, ACES, grain and fog.
 * A script (games/wexley/tools/sheets.ts) drives `window.wexley.sheet(...)` and saves the contact
 * sheet it returns. Not part of any game page.
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DynamicTexture,
  Engine,
  HemisphericLight,
  ImageProcessingConfiguration,
  LoadAssetContainerAsync,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  SpotLight,
  Vector3,
  type AssetContainer,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF/index.js";

const W = 640,
  H = 480;
const canvas = document.createElement("canvas");
canvas.width = W;
canvas.height = H;
document.body.append(canvas);
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, adaptToDeviceRatio: false });
engine.setSize(W, H);
const scene = new Scene(engine);
scene.clearColor = new Color4(0.012, 0.013, 0.016, 1);
scene.fogMode = Scene.FOGMODE_EXP2;
scene.fogDensity = 0.07;
scene.fogColor = new Color3(0.012, 0.013, 0.016);
scene.ambientColor = new Color3(0, 0, 0);

const cam = new ArcRotateCamera("cam", Math.PI / 2, 1.35, 3, new Vector3(0, 1, 0), scene);
cam.minZ = 0.05;
cam.fov = 0.9;

const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
hemi.diffuse = new Color3(0.55, 0.62, 0.75);
hemi.groundColor = new Color3(0.08, 0.07, 0.06);
const torch = new SpotLight("torch", Vector3.Zero(), new Vector3(0, 0, 1), 0.75, 6, scene);
torch.diffuse = new Color3(1, 0.93, 0.8);
torch.specular = new Color3(0.6, 0.55, 0.5);
torch.range = 14;
const caseLight = new PointLight("case", new Vector3(0, 0.1, 1), scene);
caseLight.diffuse = new Color3(1, 0.7, 0.42);
caseLight.range = 5;
const rim = new PointLight("rim", new Vector3(-1.5, 2.4, -2), scene);
rim.diffuse = new Color3(0.45, 0.55, 0.75);
rim.range = 6;

// a worn parquet floor and a dark papered wall, painted once
const paint = (name: string, draw: (c: CanvasRenderingContext2D, s: number) => void) => {
  const t = new DynamicTexture(name, 512, scene, true);
  draw(t.getContext() as unknown as CanvasRenderingContext2D, 512);
  t.update();
  return t;
};
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const floorTex = paint("parquet", (c, s) => {
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 4; x++) {
      const v = 60 + rnd() * 40;
      c.fillStyle = `rgb(${v * 0.9},${v * 0.6},${v * 0.38})`;
      const off = (y % 2) * 64;
      c.fillRect(x * 128 + off - 128, y * 32, 126, 30);
      c.fillRect(x * 128 + off, y * 32, 126, 30);
    }
  for (let i = 0; i < 4000; i++) {
    c.fillStyle = `rgba(0,0,0,${rnd() * 0.15})`;
    c.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 3, 1);
  }
});
floorTex.uScale = floorTex.vScale = 4;
const wallTex = paint("paper", (c, s) => {
  c.fillStyle = "#2b2a24";
  c.fillRect(0, 0, s, s);
  c.strokeStyle = "rgba(120,110,80,.25)";
  c.lineWidth = 3;
  for (let y = 0; y < s; y += 64)
    for (let x = 0; x < s; x += 64) {
      c.beginPath();
      c.ellipse(x + 32, y + 32, 14, 24, 0, 0, Math.PI * 2);
      c.stroke();
    }
  for (let i = 0; i < 30; i++) {
    const g = c.createRadialGradient(rnd() * s, rnd() * s, 0, rnd() * s, rnd() * s, 120);
    g.addColorStop(0, "rgba(10,8,4,.35)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  }
});
wallTex.uScale = 3;
wallTex.vScale = 1.5;
const floor = MeshBuilder.CreateGround("floor", { width: 14, height: 14 }, scene);
const fm = new PBRMaterial("floorM", scene);
fm.albedoTexture = floorTex;
fm.metallic = 0;
fm.roughness = 0.55;
floor.material = fm;
const wall = MeshBuilder.CreatePlane("wall", { width: 14, height: 5 }, scene);
wall.position.set(0, 2.5, -2.5);
wall.rotation.y = Math.PI;
const wm = new PBRMaterial("wallM", scene);
wm.albedoTexture = wallTex;
wm.metallic = 0;
wm.roughness = 0.95;
wall.material = wm;

const pipe = new DefaultRenderingPipeline("pipe", true, scene, [cam]);
pipe.imageProcessingEnabled = true;
pipe.imageProcessing.toneMappingEnabled = true;
pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
pipe.imageProcessing.contrast = 1.25;
pipe.imageProcessing.exposure = 1.1;
pipe.imageProcessing.vignetteEnabled = true;
pipe.imageProcessing.vignetteWeight = 2.2;
pipe.grainEnabled = true;
pipe.grain.intensity = 7;
pipe.grain.animated = false;
pipe.bloomEnabled = true;
pipe.bloomThreshold = 0.92;
pipe.bloomWeight = 0.3;
pipe.fxaaEnabled = true;

const cache = new Map<string, AssetContainer>();
let shown: AssetContainer | null = null;

async function load(url: string): Promise<AssetContainer> {
  const hit = cache.get(url);
  if (hit) return hit;
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const c = await LoadAssetContainerAsync(bytes, scene, { pluginExtension: ".glb" });
  cache.set(url, c);
  return c;
}

export interface View {
  url: string;
  label: string;
  clip?: string;
  t?: number;
  /** Camera: angle round (degrees, 0 = in front), height angle (degrees from up), distance, target y. */
  cam?: [number, number, number, number];
  light?: "torch" | "case" | "study";
  /** Turn the model (degrees). */
  turn?: number;
  fog?: number;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function show(v: View): Promise<void> {
  const c = await load(v.url);
  if (shown !== c) {
    shown?.removeAllFromScene();
    c.addAllToScene();
    shown = c;
  }
  const root = c.meshes[0]!;
  root.rotationQuaternion = null;
  root.rotation.y = ((v.turn ?? 0) * Math.PI) / 180 + Math.PI; // glTF's +Z front faces the camera
  for (const g of c.animationGroups) g.stop();
  const g = c.animationGroups.find((a) => a.name === (v.clip ?? "idle"));
  if (g) {
    g.start(false, 1, g.from, g.to);
    g.goToFrame(g.from + (v.t ?? 0) * 60);
    g.pause();
  }
  const [az, el, dist, ty] = v.cam ?? [0, 80, 3.2, 1];
  cam.alpha = Math.PI / 2 + (az * Math.PI) / 180;
  cam.beta = (el * Math.PI) / 180;
  cam.radius = dist;
  cam.target.set(0, ty, 0);
  scene.fogDensity = v.fog ?? 0.07;
  await frame();
  const camPos = cam.position.clone();
  const light = v.light ?? "torch";
  torch.position.copyFrom(camPos.add(new Vector3(0.15, -0.1, 0)));
  torch.direction = cam.target.subtract(torch.position).normalize();
  // physical units: the PBR materials of glTF models fall off with the square of distance
  const d2 = dist * dist;
  torch.intensity = (light === "case" ? 0.6 : light === "study" ? 2.2 : 5) * d2;
  caseLight.intensity = light === "case" ? 5 : light === "study" ? 1.5 : 0.2;
  caseLight.position.set(0.3, 0.35, 1.3);
  rim.intensity = light === "study" ? 18 : 8;
  hemi.intensity = light === "study" ? 0.5 : 0.12;
  for (let k = 0; k < 4; k++) await frame();
}

/** Renders each view into a grid and returns the sheet as a PNG data URL. */
async function sheet(title: string, views: View[], cols = 4): Promise<string> {
  const rows = Math.ceil(views.length / cols);
  const out = document.createElement("canvas");
  out.width = cols * W;
  out.height = rows * H + 40;
  const o = out.getContext("2d")!;
  o.fillStyle = "#000";
  o.fillRect(0, 0, out.width, out.height);
  o.fillStyle = "#ccc";
  o.font = "22px serif";
  o.fillText(title, 12, 28);
  for (let k = 0; k < views.length; k++) {
    await show(views[k]!);
    const x = (k % cols) * W,
      y = 40 + Math.floor(k / cols) * H;
    o.drawImage(canvas, x, y);
    o.fillStyle = "rgba(0,0,0,.55)";
    o.fillRect(x, y + H - 26, W, 26);
    o.fillStyle = "#bbb";
    o.font = "15px monospace";
    o.fillText(views[k]!.label, x + 8, y + H - 8);
  }
  return out.toDataURL("image/png");
}

engine.runRenderLoop(() => scene.render());
(window as unknown as { wexley: unknown }).wexley = { sheet, show, ready: true };
