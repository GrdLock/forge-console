/**
 * `pnpm import:e2e`: getting games onto the device, end to end (session 20). It starts the real
 * simulator (muted) with a made-up microSD card and an empty ROM folder, and a real Forge Home
 * server on loopback, and drives the launcher's "Add games" screen: the handheld pairs, the AI
 * service fetches over the pinned channel, and the shell files what arrives. Then it checks that
 * none of it is in kid mode. 1280 x 720 pictures land in `.forge/shots/import/`.
 *
 * Not part of `pnpm check` (it opens a window). No AI account is used.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { tinyBundle } from "../game-lib/src/testing-bundle.ts";
import { pairingWindow } from "../home-link/src/index.ts";
import { createOffers } from "../pc-helper/src/server/offers.ts";
import { startHelperServer } from "../pc-helper/src/server/server.ts";
import { fileStore } from "../pc-helper/src/server/store.ts";
import { gameBoy, gba, genesis, makeZip, nes, snes } from "../shell/src/import/testing.ts";

const root = resolve(import.meta.dirname, "..");
const sim = join(root, "simulator");
const out = join(root, ".forge", "shots", "import");
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "forge-import-e2e-"));
const card = join(work, "card");
const roms = join(work, "roms");
const pc = join(work, "pc");

const write = (base: string, path: string, bytes: Buffer | string) => {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), bytes);
};

write(card, "Cave Runner.nes", nes(1));
write(card, "Pocket Garden.gb", gameBoy());
write(card, "Star Courier.pce", Buffer.alloc(256 * 1024, 9));
write(card, "Too Big.nes", nes(2, 5 * 1024 * 1024));
write(card, "Broken Dump.gba", "not a game".repeat(500));
write(
  card,
  "Night Race/Night Race.cue",
  'FILE "Night Race.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n',
);
write(card, "Night Race/Night Race.bin", Buffer.alloc(2 * 1024 * 1024, 1));
write(
  card,
  "Weekend Pack.zip",
  makeZip([
    { name: "Moss Knight.sfc", body: snes() },
    { name: "Tin Comet.md", body: genesis() },
  ]),
);
write(card, "Tiny Game.forge.json", JSON.stringify(await tinyBundle()));

// what an adult put on the PC
const big = Buffer.alloc(24 * 1024 * 1024, 3);
Buffer.from([0x80, 0x37, 0x12, 0x40]).copy(big);
write(pc, "Harbour Rally.z64", big);
write(pc, "Lantern Keep.gba", gba());
write(pc, "Cave Runner.nes", nes(1));

// Forge Home's server, with slow pieces so the progress screen can be seen
const store = fileStore(join(work, "helper.json"));
const pairing = pairingWindow({
  helperId: store.get().id,
  helperName: () => store.get().name,
  fingerprint: store.get().fingerprint,
});
const offers = createOffers(store);
await offers.add(
  ["Harbour Rally.z64", "Lantern Keep.gba", "Cave Runner.nes"].map((f) => join(pc, f)),
);
const helper = await startHelperServer({
  store,
  window: pairing,
  offers: {
    ...offers,
    piece: async (id, offset, length) => {
      await new Promise((r) => setTimeout(r, 250));
      return offers.piece(id, offset, length);
    },
  },
  served: () => null,
  state: () => "no-model",
  host: "127.0.0.1",
  port: 0,
});

execFileSync("node", [join(sim, "scripts", "run.ts")], {
  env: { ...process.env, FORGE_BUILD_ONLY: "1" },
  stdio: "inherit",
});
const exe = createRequire(join(sim, "package.json"))("electron") as string;
const PORT = 9356;
const env: NodeJS.ProcessEnv = {
  ...process.env,
  FORGE_ROOT: root,
  FORGE_SIM_DATA: join(work, "data"),
  FORGE_CARD: card,
  FORGE_ROMS: roms,
};
delete env.FORGE_FAKE_AI; // the real AI service carries the files; nothing here asks it to make anything
const child = spawn(
  exe,
  ["--mute-audio", `--remote-debugging-port=${PORT}`, join(sim, "electron", "main.ts")],
  { env, stdio: process.env.FORGE_E2E_LOG ? "inherit" : "ignore" },
);

const results: boolean[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${JSON.stringify(detail)}`}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One page over the debugging port, spoken to directly: Playwright's attach doesn't follow this
 * Electron's windows from their first blank page to their real one.
 */
async function attach(match: string) {
  let url: string | undefined;
  for (let i = 0; i < 90 && !url; i++) {
    const list = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      .then((r) => r.json() as Promise<{ url: string; webSocketDebuggerUrl: string }[]>)
      .catch(() => []);
    url = list.find((p) => p.url.includes(match))?.webSocketDebuggerUrl;
    if (!url) await sleep(1000);
  }
  if (!url) throw new Error(`no ${match} page`);
  const socket = new WebSocket(url);
  await new Promise((r, e) => {
    socket.onopen = r;
    socket.onerror = e;
  });
  let id = 0;
  const waiting = new Map<number, (m: { result?: unknown; error?: unknown }) => void>();
  socket.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as { id?: number; result?: unknown; error?: unknown };
    if (m.id !== undefined) waiting.get(m.id)?.(m);
  };
  const send = <T>(method: string, params: object = {}) =>
    new Promise<T>((done, fail) => {
      const n = ++id;
      waiting.set(n, (m) =>
        m.error ? fail(new Error(JSON.stringify(m.error))) : done(m.result as T),
      );
      socket.send(JSON.stringify({ id: n, method, params }));
    });
  const run = async <T>(expression: string): Promise<T> => {
    const r = await send<{ result: { value: T }; exceptionDetails?: { text: string } }>(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
    );
    if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.text}`);
    return r.result.value;
  };
  const until = async (expression: string, ms = 60000) => {
    const t0 = Date.now();
    while (!(await run<boolean>(`!!(${expression})`).catch(() => false))) {
      if (Date.now() - t0 > ms)
        throw new Error(
          `timed out waiting for ${expression}; the page shows: ${await run<string>("document.body.innerText.slice(0, 600)")}`,
        );
      await sleep(200);
    }
  };
  /** A key, as the page hears one: the view needn't have the window's focus. */
  const press = (key: string) =>
    run(
      `void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true }))`,
    );
  return { send, run, until, press, close: () => socket.close() };
}

let page: Awaited<ReturnType<typeof attach>> | undefined;
let frame: Awaited<ReturnType<typeof attach>> | undefined;
try {
  page = await attach("/shell/ui/");
  frame = await attach("/simulator/frame/");
  const launcher = page;
  await launcher.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });

  type Res = { ok: boolean; code?: string; data?: Record<string, unknown> };
  const ipc = (request: object) =>
    launcher.run<Res>(`window.forge.ipc(${JSON.stringify(request)})`);
  const romList = async () =>
    ((await ipc({ type: "retro.list" })).data?.roms ?? []) as { id: string; approved?: boolean }[];
  const shot = async (name: string) => {
    await sleep(700);
    const { data } = await launcher.send<{ data: string }>("Page.captureScreenshot", {
      clip: { x: 0, y: 0, width: 1280, height: 720, scale: 1 },
    });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
  };
  /** The control with these words, among those the selector finds. */
  const the = (selector: string, text = "") =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)}))`;
  const appears = (selector: string, text = "") => launcher.until(the(selector, text));
  const click = async (selector: string, text = "") => {
    await appears(selector, text);
    await launcher.run(`(() => { const e = ${the(selector, text)}; e.focus(); e.click(); })()`);
  };
  const start = () => launcher.press("m");
  const count = (selector: string, text: string) =>
    launcher.run<number>(
      `[...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.textContent.includes(${JSON.stringify(text)})).length`,
    );
  const addGames = async () => {
    await start(); // the menu
    await click("main button", "Add games");
  };
  const booted = () =>
    launcher.until("!document.getElementById('boot') && document.querySelector('#app main')");
  const sdCard = (on: boolean) =>
    frame!.run(
      `(() => { const c = document.getElementById("card"); if (c.checked !== ${on}) c.click(); })()`,
    );

  await booted();
  check("a PIN can be set", (await ipc({ type: "pin.set", pin: "1234" })).ok);

  // ---- from the card -----------------------------------------------------------------------
  await addGames();
  await appears(".imsource", "Card in");
  await shot("1-source");
  await click("main button", "microSD card");
  await appears(".imlist");
  await shot("2-card-list");
  await click(".imitem", "Star Courier");
  await appears(".imchoose");
  await shot("3-console-chooser");
  await click(".imchoose button[data-key='im-c-pce']");
  await launcher.until(`!document.querySelector(".imchoose")`);
  await start(); // Start adds what is picked
  await appears(".imresult");
  await shot("4-card-result");
  const fromCard = (await romList()).map((r) => r.id).sort();
  check("the card's games are filed by console", fromCard.length === 6, fromCard);
  check(
    "no ROM arrives approved",
    (await romList()).every((r) => !r.approved),
    await romList(),
  );
  const games = (await ipc({ type: "games.list" })).data?.games as {
    imported?: boolean;
    approved: boolean;
  }[];
  check(
    "the Forge game arrives marked and unapproved",
    games.filter((g) => g.imported && !g.approved).length === 1,
    games,
  );

  // ---- the card is pulled ------------------------------------------------------------------
  await sdCard(false);
  await click("main button", "Add more");
  await appears(".imsource", "No card");
  await shot("5-no-card");
  const gone = await ipc({ type: "import.scan", source: "card" });
  check("without a card there is nothing to look at", !gone.ok, gone);
  await sdCard(true);

  // ---- from the home PC --------------------------------------------------------------------
  const paired = await ipc({
    type: "home.pair",
    address: "127.0.0.1",
    port: helper.port,
    code: pairing.open(),
  });
  check("the handheld pairs with the helper", paired.ok, paired);
  await click("header button", "Back"); // to the menu
  await click("main button", "Add games");
  await appears(".imsource", "Ready");
  await click(".imsource", "Home PC");
  await appears(".imlist");
  await shot("6-pc-list");
  await start();
  await appears(".improgress");
  await sleep(2500);
  await shot("7-progress");
  await appears(".imresult");
  await shot("8-pc-result");
  const all = (await romList()).map((r) => r.id);
  check(
    "the PC's files arrive whole",
    all.includes("n64/Harbour Rally.z64") && all.includes("gba/Lantern Keep.gba"),
    all,
  );
  check(
    "the same file isn't added twice",
    all.filter((i) => i.startsWith("nes/")).length === 1,
    all,
  );
  check(
    "Forge Home hears how each went",
    offers.views().every((v) => v.state === "received"),
    offers.views(),
  );

  // ---- kid mode ----------------------------------------------------------------------------
  await ipc({ type: "approvals.set", kind: "roms", id: "nes/Cave Runner.nes", approved: false });
  check("kid mode can be entered", (await ipc({ type: "mode.enterKid" })).ok);
  for (const type of ["import.sources", "import.scan", "import.start", "import.status"]) {
    const r = await ipc({ type, source: "card", picks: [] });
    check(`kid: ${type} is refused`, !r.ok && r.code === "forbidden", r);
  }
  check("kid: no imported ROM is listed", (await romList()).length === 0, await romList());
  const kidGames = (await ipc({ type: "games.list" })).data?.games as unknown[];
  check("kid: no imported game is listed", kidGames.length === 0, kidGames);
  await launcher.send("Page.reload");
  await sleep(1500);
  await booted();
  await start();
  await appears(".grid .tile", "Retro games");
  check("kid: the menu has no way to add games", (await count("main button", "Add games")) === 0);
  await shot("9-kid-menu");
  await click("main button", "Retro games");
  await appears("header h1", "Retro games");
  await shot("10-kid-retro-empty");
} finally {
  page?.close();
  frame?.close();
  child.kill();
  await helper.close();
  await sleep(1000);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
const failed = results.filter((r) => !r).length;
console.log(`${results.length - failed} of ${results.length} checks passed; pictures in ${out}`);
process.exit(failed ? 1 : 0);
