/**
 * The recovery screen (session 22). It shows why recovery started and what the system slots
 * hold, and offers Try again, Reinstall from the card, a new PIN with the recovery code, the last
 * start's log, Factory reset and Restart. Every decision is the root helper's; this page only
 * asks, and it keeps no PIN or code once a request has gone.
 *
 * Buttons: the D-pad or arrows move, A (Enter) chooses, B (Escape) goes back, digits type.
 */
import type {
  BundleView,
  JobRefusal,
  Proof,
  RecoveryResponse,
  RecoveryView,
} from "../src/recovery/protocol.ts";

interface Bridge {
  ask(request: Record<string, unknown>): Promise<RecoveryResponse>;
}
declare global {
  interface Window {
    forgeRecovery?: Bridge;
  }
}

const HOLD_MS = 3000;
const CODE_DIGITS = 16;

const app = document.getElementById("app")!;
const hints = document.getElementById("hints")!;
const version = document.getElementById("version")!;

let bridge: Bridge;
let view: RecoveryView | undefined;
let screen: Screen = { kind: "home" };
let message: { text: string; ok?: boolean } | undefined;
let entry = "";

type Need = "reinstall" | "reset" | "log";
type Screen =
  | { kind: "home" }
  | { kind: "bundles"; bundles: BundleView[]; card: boolean }
  | { kind: "reset-what" }
  | { kind: "pin"; need: Need; then: (proof: Proof) => Promise<void> }
  | { kind: "hold"; then: (proof: Proof) => Promise<void> }
  | { kind: "code"; next: "pin" | "reset" }
  | { kind: "new-pin"; code: string; first?: string }
  | { kind: "job" }
  | { kind: "logs"; logs: { name: string; lines: string[] }[] }
  | { kind: "bye"; text: string };

// --- talking to the helper ------------------------------------------------------------------

async function ask<T>(type: string, fields: Record<string, unknown> = {}): Promise<T | undefined> {
  const r = await bridge.ask({ type, ...fields });
  if (r.ok) return r.data as T;
  message = { text: r.message };
  return undefined;
}

async function refresh(): Promise<void> {
  const next = await ask<RecoveryView>("state");
  if (next) view = next;
}

// --- drawing --------------------------------------------------------------------------------

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const WHY: Record<RecoveryView["why"], string> = {
  failed: "Your console couldn't start its system, so it opened recovery.",
  buttons: "You held Select, L and R while it started.",
  reset: "Erasing this console, as an adult asked in Settings.",
};

const REFUSAL: Record<JobRefusal, string> = {
  unsigned: "That file isn't a signed Forge update.",
  "wrong-device": "That update is for a different console.",
  older: "That update is older than this console's factory version.",
  "no-room": "There isn't room for that update.",
  battery: "Plug in first: the battery is under half.",
  missing: "That file isn't on the card any more.",
  failed: "That didn't work. Nothing was changed.",
};

/** A slot's line: its version when RAUC knows it (a slot written at the factory has none). */
function slotWord(s: RecoveryView["slots"][number]): string {
  if (s.status === "bad") return s.version ? `${s.version} (didn't start)` : "didn't start";
  return s.version ?? (s.status === "good" ? "installed" : "unknown");
}

function slotsCard(v: RecoveryView): string {
  const rows = v.slots
    .map(
      (s) =>
        `<div class="row"><span>System ${s.name}</span><span class="${s.status === "bad" ? "bad" : ""}">${esc(slotWord(s))}</span></div>`,
    )
    .join("");
  const data =
    v.data === "ok" ? `<span class="good">OK</span>` : `<span class="bad">can't be read</span>`;
  return `<div class="card">${rows}<div class="row"><span>Games and settings</span>${data}</div></div>`;
}

function messageHtml(): string {
  return message ? `<div class="message${message.ok ? " ok" : ""}">${esc(message.text)}</div>` : "";
}

function item(id: string, title: string, sub: string, cls = ""): string {
  return `<button data-go="${id}" class="${cls}"><b>${esc(title)}</b><small>${esc(sub)}</small></button>`;
}

function homeHtml(v: RecoveryView): string {
  const items: string[] = [];
  if (v.data === "ok") {
    items.push(item("try", "Try again", "Start the system again. Nothing is changed.", "primary"));
    items.push(
      item(
        "reinstall",
        "Reinstall from the card",
        "Put the system back from an update file on a microSD card.",
      ),
    );
    if (v.pin === "set" && v.code === "set")
      items.push(item("forgot", "Forgot the PIN", "Use the recovery code to set a new one."));
    items.push(item("log", "Last start's log", "What happened when it didn't start."));
  } else {
    items.push(item("try", "Try again", "Start the system again. Nothing is changed."));
  }
  items.push(item("reset", "Factory reset", "Erase everything and start over.", "danger"));
  items.push(item("restart", "Restart", "Leave recovery."));
  const damaged =
    v.data === "damaged"
      ? `<div class="message">Your games and settings can't be read, even after a repair. A factory reset makes the console usable again; everything on it is lost.</div>`
      : "";
  return `<div class="col side"><p class="why">${esc(WHY[v.why])}</p>${slotsCard(v)}${damaged}${v.lowBattery ? `<div class="message">The battery is under half. Plug in to reinstall or reset.</div>` : ""}</div>
    <div class="col grow menu">${items.join("")}${messageHtml()}</div>`;
}

function keypadHtml(): string {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"];
  return `<div class="keypad" data-cols="3">${keys
    .map((k) => `<button data-key="${k}">${k === "del" ? "⌫" : k === "ok" ? "OK" : k}</button>`)
    .join("")}</div>`;
}

function pinHtml(title: string, sub: string, locked: number): string {
  const lock =
    locked > 0 ? `<div class="message">Too many wrong tries. Wait ${locked} s.</div>` : "";
  return `<div class="col side"><h2>${esc(title)}</h2><p class="muted">${esc(sub)}</p><div class="dots">${"●".repeat(entry.length) || "&nbsp;"}</div>${lock}${messageHtml()}</div>
    <div class="col">${keypadHtml()}</div>`;
}

function codeShown(): string {
  const groups = entry.match(/.{1,4}/g) ?? [];
  return groups.join(" ") || "&nbsp;";
}

function render(): void {
  const v = view;
  version.textContent = v ? `Recovery ${v.recoveryVersion}` : "";
  let html = "";
  let hint = "Ⓐ Choose   Ⓑ Back";
  if (!v) {
    html = `<div class="col grow"><p class="why">Starting recovery…</p>${messageHtml()}</div>`;
    hint = "";
  } else
    switch (screen.kind) {
      case "home":
        html = homeHtml(v);
        hint = "Ⓐ Choose";
        break;
      case "bundles": {
        const list = screen.bundles.length
          ? screen.bundles
              .map(
                (b) =>
                  `<button data-bundle="${esc(b.name)}"><b>${esc(b.name)}</b><small>${(b.size / 1048576).toFixed(0)} MB</small></button>`,
              )
              .join("")
          : `<p class="muted">${screen.card ? "No update files (.raucb) in the card's top folder." : "No microSD card. Put one in with an update file from Forge Home or the Forge site."}</p>`;
        html = `<div class="col grow menu"><h2>Reinstall from the card</h2><p class="muted">Recovery takes only a signed Forge update for this console, at its factory version (${esc(v.recoveryVersion)}) or newer. Your games and settings stay.</p>${list}${messageHtml()}</div>`;
        break;
      }
      case "reset-what":
        html = `<div class="col grow"><h2>Factory reset</h2><p>This erases, and nothing can bring back:</p>
          <ul class="gone"><li>every game made or added, and their saves</li><li>the children, their time and their approved games</li><li>the PIN, the recovery code, the settings and the AI accounts</li><li>the Home PC pairing, drawings and history</li></ul>
          <p class="muted">The system stays. The console starts again at first setup.</p>
          <div class="col menu">${item("reset-go", "Erase everything", v.pin === "set" && v.data === "ok" ? "Asks for the PIN or the recovery code." : "Asks you to hold A.", "danger")}${messageHtml()}</div></div>`;
        break;
      case "pin": {
        const titles: Record<Need, string> = {
          reinstall: "Enter the PIN to reinstall",
          reset: "Enter the PIN to erase",
          log: "Enter the PIN to see the log",
        };
        html = pinHtml(
          titles[screen.need],
          "The adult PIN. Wrong tries count as they do anywhere else.",
          v.pinLockedSeconds,
        );
        if (screen.need === "reset" && v.code === "set")
          html += `<div class="col grow menu"><button data-go="reset-code"><b>Use the recovery code</b><small>If the PIN is forgotten.</small></button></div>`;
        break;
      }
      case "code":
        html = `<div class="col side"><h2>Recovery code</h2><p class="muted">The 16 digits shown once in Settings when the code was made.</p><div class="code">${codeShown()}</div>${v.codeLockedSeconds > 0 ? `<div class="message">Too many wrong tries. Wait ${v.codeLockedSeconds} s.</div>` : ""}${messageHtml()}</div><div class="col">${keypadHtml()}</div>`;
        break;
      case "new-pin":
        html = pinHtml(
          screen.first === undefined ? "Choose a new PIN" : "Enter it again",
          "4 to 8 digits. Only the PIN changes.",
          0,
        );
        break;
      case "hold": {
        html = `<div class="col grow" style="align-items:center;justify-content:center;text-align:center"><h2>Hold A to erase</h2><p class="muted">Keep holding for 3 seconds. Let go to stop.</p><div class="hold" id="ring">A</div>${messageHtml()}</div>`;
        hint = "Hold Ⓐ   Ⓑ Back";
        break;
      }
      case "job": {
        const job = v.job;
        if (!job) break;
        const title = job.kind === "reinstall" ? "Reinstalling" : "Erasing";
        if (job.phase === "running") {
          html = `<div class="col grow"><h2>${title}…</h2><p class="why">${esc(job.step)}</p><div class="bar"><span style="transform:scaleX(${job.progress / 100})"></span></div><p class="muted">Don't turn the console off.</p></div>`;
          hint = "";
        } else if (job.phase === "done") {
          const done =
            job.kind === "reinstall"
              ? `System ${esc(job.version ?? "")} is in. Restart to use it.`
              : "Erased. The console restarts at first setup.";
          html = `<div class="col grow menu"><h2>Done</h2><div class="message ok">${done}</div>${job.kind === "reinstall" ? item("restart", "Restart", "Start the new system.", "primary") : ""}</div>`;
        } else {
          html = `<div class="col grow menu"><h2>${title} stopped</h2><div class="message">${esc(REFUSAL[job.refusal ?? "failed"])}</div>${item("home", "Back", "To recovery's menu.")}</div>`;
        }
        break;
      }
      case "logs": {
        const text = screen.logs.length
          ? screen.logs.map((l) => `— ${l.name}\n${l.lines.join("\n")}`).join("\n\n")
          : "No failed start was saved.";
        html = `<div class="col grow"><h2>Last start's log</h2><p class="muted">Keys and codes are taken out before a log is saved.</p><div class="log" tabindex="0">${esc(text)}</div></div>`;
        break;
      }
      case "bye":
        html = `<div class="col grow"><p class="why">${esc(screen.text)}</p></div>`;
        hint = "";
        break;
    }
  app.innerHTML = html;
  // The font has no circled letters: draw each button as a round key, as the launcher does.
  hints.innerHTML = esc(hint).replace(
    /[ⒶⒷ]/g,
    (c) => `<span class="k">${c === "Ⓐ" ? "A" : "B"}</span>`,
  );
  const first = app.querySelector<HTMLElement>("button:not(:disabled), .log");
  first?.focus();
}

// --- actions --------------------------------------------------------------------------------

function go(next: Screen): void {
  screen = next;
  entry = "";
  render();
}

/** What the helper needs for this: the PIN, or holding A where there is nothing to check. */
function needProof(need: Need, then: (proof: Proof) => Promise<void>): void {
  const v = view!;
  if (v.data === "damaged" || v.pin !== "set") {
    if (need === "reset") return go({ kind: "hold", then });
    void then({});
    return;
  }
  go({ kind: "pin", need, then });
}

async function watchJob(): Promise<void> {
  go({ kind: "job" });
  while (view?.job?.phase === "running") {
    await new Promise((r) => setTimeout(r, 700));
    await refresh();
    if (screen.kind === "job") render();
  }
}

async function choose(id: string): Promise<void> {
  message = undefined;
  switch (id) {
    case "home":
      return go({ kind: "home" });
    case "try":
      if (await ask("try-again")) go({ kind: "bye", text: "Starting the system again…" });
      else render();
      return;
    case "restart":
      if (await ask("restart")) go({ kind: "bye", text: "Restarting…" });
      else render();
      return;
    case "reinstall": {
      const found = await ask<{ bundles: BundleView[]; card: boolean }>("bundles");
      return found ? go({ kind: "bundles", ...found }) : render();
    }
    case "forgot":
      return go({ kind: "code", next: "pin" });
    case "log":
      return needProof("log", async (proof) => {
        const r = await ask<{ logs: { name: string; lines: string[] }[] }>("log", { ...proof });
        await refresh();
        if (r) go({ kind: "logs", logs: r.logs });
        else render();
      });
    case "reset":
      return go({ kind: "reset-what" });
    case "reset-code":
      return go({ kind: "code", next: "reset" });
    case "reset-go":
      return needProof("reset", (proof) => reset(proof));
  }
}

async function reset(proof: Proof): Promise<void> {
  const next = await ask<RecoveryView>("reset", { ...proof });
  if (next) {
    view = next;
    return watchJob();
  }
  await refresh();
  render();
}

async function reinstall(name: string): Promise<void> {
  needProof("reinstall", async (proof) => {
    const next = await ask<RecoveryView>("reinstall", { name, ...proof });
    if (next) {
      view = next;
      return watchJob();
    }
    await refresh();
    render();
  });
}

/** OK on a keypad: what the typed digits are for. */
async function submit(): Promise<void> {
  const typed = entry;
  entry = "";
  message = undefined;
  if (screen.kind === "pin") {
    if (typed.length < 4) return void ((message = { text: "A PIN is 4 to 8 digits." }), render());
    return screen.then({ pin: typed });
  }
  if (screen.kind === "code") {
    if (typed.length !== CODE_DIGITS)
      return void ((message = { text: "The code is 16 digits." }), render());
    if (screen.next === "reset") return reset({ code: typed });
    return go({ kind: "new-pin", code: typed });
  }
  if (screen.kind === "new-pin") {
    if (typed.length < 4) return void ((message = { text: "A PIN is 4 to 8 digits." }), render());
    if (screen.first === undefined) {
      screen = { ...screen, first: typed };
      return render();
    }
    if (screen.first !== typed) {
      screen = { kind: "new-pin", code: screen.code };
      message = { text: "Those didn't match. Choose it again." };
      return render();
    }
    const next = await ask<RecoveryView>("pin.new", { code: screen.code, pin: typed });
    if (next) {
      view = next;
      message = { text: "The new PIN is set. Nothing else was changed.", ok: true };
      screen = { kind: "home" };
      return render();
    }
    await refresh();
    screen = { kind: "code", next: "pin" };
    return render();
  }
}

function type(key: string): void {
  const max = screen.kind === "code" ? CODE_DIGITS : 8;
  if (key === "del") entry = entry.slice(0, -1);
  else if (key === "ok") return void submit();
  else if (entry.length < max) entry += key;
  const shown = app.querySelector(".dots, .code");
  if (shown)
    shown.innerHTML = screen.kind === "code" ? codeShown() : "●".repeat(entry.length) || "&nbsp;";
}

function back(): void {
  message = undefined;
  if (screen.kind === "job" && view?.job?.phase === "running") return;
  if (screen.kind === "bye") return;
  if (screen.kind === "home") return;
  go({ kind: "home" });
}

// --- holding A ------------------------------------------------------------------------------

let holdStart: number | undefined;
let holdTimer: number | undefined;

function holdDown(): void {
  if (screen.kind !== "hold" || holdStart !== undefined) return;
  holdStart = performance.now();
  const then = screen.then;
  const tick = () => {
    if (holdStart === undefined) return;
    const p = Math.min(1, (performance.now() - holdStart) / HOLD_MS);
    document.getElementById("ring")?.style.setProperty("--p", `${Math.round(p * 100)}%`);
    if (p >= 1) {
      holdStart = undefined;
      void then({ held: true });
      return;
    }
    holdTimer = window.setTimeout(tick, 50);
  };
  tick();
}

function holdUp(): void {
  holdStart = undefined;
  if (holdTimer !== undefined) clearTimeout(holdTimer);
  document.getElementById("ring")?.style.setProperty("--p", "0%");
}

// --- input ----------------------------------------------------------------------------------

function move(dx: number, dy: number): void {
  const all = [...app.querySelectorAll<HTMLElement>("button:not(:disabled)")];
  if (all.length === 0) return;
  const at = all.indexOf(document.activeElement as HTMLElement);
  const pad = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-cols]");
  const cols = pad ? Number(pad.dataset.cols) : 1;
  let next = at < 0 ? 0 : at + dx + dy * cols;
  if (!pad && dx !== 0) next = at + dx;
  next = Math.max(0, Math.min(all.length - 1, next));
  all[next]!.focus();
}

function press(): void {
  if (screen.kind === "hold") return holdDown();
  (document.activeElement as HTMLElement | null)?.click();
}

app.addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest("button");
  if (!button) return;
  if (button.dataset.go) void choose(button.dataset.go);
  else if (button.dataset.key) type(button.dataset.key);
  else if (button.dataset.bundle) void reinstall(button.dataset.bundle);
});

document.addEventListener("keydown", (e) => {
  const digits = screen.kind === "pin" || screen.kind === "code" || screen.kind === "new-pin";
  if (digits && /^[0-9]$/.test(e.key)) type(e.key);
  else if (digits && e.key === "Backspace") type("del");
  // a keyboard has its digits: Enter is OK there (the pad's A presses the keypad button in focus)
  else if (digits && e.key === "Enter") type("ok");
  else if (e.key === "ArrowUp") move(0, -1);
  else if (e.key === "ArrowDown") move(0, 1);
  else if (e.key === "ArrowLeft") move(-1, 0);
  else if (e.key === "ArrowRight") move(1, 0);
  else if (e.key === "Enter" || e.key === " ") {
    if (!e.repeat) press();
  } else if (e.key === "Escape" || e.key === "Backspace") back();
  else return;
  e.preventDefault();
});
document.addEventListener("keyup", (e) => {
  if (e.key === "Enter" || e.key === " ") holdUp();
});

// The pad: A south (0), B east (1), the D-pad (12 to 15), as the launcher maps it.
const was: boolean[] = [];
function pollPad(): void {
  const pad = navigator.getGamepads().find((p) => p !== null);
  if (pad) {
    const down = (i: number) => pad.buttons[i]?.pressed === true;
    const edge = (i: number, f: () => void) => {
      if (down(i) && !was[i]) f();
      was[i] = down(i);
    };
    edge(12, () => move(0, -1));
    edge(13, () => move(0, 1));
    edge(14, () => move(-1, 0));
    edge(15, () => move(1, 0));
    edge(1, back);
    if (down(0) && !was[0]) press();
    if (!down(0) && was[0]) holdUp();
    was[0] = down(0);
  }
  requestAnimationFrame(pollPad);
}

// --- start ----------------------------------------------------------------------------------

async function start(): Promise<void> {
  if (window.forgeRecovery) bridge = window.forgeRecovery;
  else if (import.meta.env.DEV) bridge = (await import("./stand-in.ts")).standIn(location.search);
  else throw new Error("no bridge");
  render();
  for (;;) {
    await refresh();
    if (view) break;
    render();
    await new Promise((r) => setTimeout(r, 1000));
  }
  message = undefined;
  if (view.job?.phase === "running") void watchJob();
  else render();
  requestAnimationFrame(pollPad);
}

void start();
