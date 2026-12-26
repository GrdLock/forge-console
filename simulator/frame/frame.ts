/**
 * The device frame: where the 1280x720 screen sits, the on-screen buttons, the keyboard and
 * gamepad mapping, and the sliders for the fake battery, heat and Wi-Fi. It talks to the
 * simulator's main process through the preload's `forgeFrame`.
 */
import { DEVICE_BUTTONS, type DeviceButton } from "@forge/platform";
import { createInputMerger, keyToButton, readPad } from "@forge/shell/host";

interface Frame {
  screenRect(r: { x: number; y: number; width: number; height: number }): void;
  input(e: unknown): void;
  setBattery(percent: number, charging: boolean): void;
  setTemperature(c: number): void;
  setWifi(on: boolean): void;
  setCard(inserted: boolean): void;
  status(): Promise<Status>;
  onStatus(fn: (s: Status) => void): void;
}
interface Status {
  battery: { percent: number; charging: boolean };
  thermal: { celsius: number; fanPercent: number };
  wifi: { connected: boolean };
}
const frame = (window as unknown as { forgeFrame: Frame }).forgeFrame;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Where the launcher or game view must sit: exactly over #screen's inside.
const screen = $("screen");
const reportRect = () => {
  const r = screen.getBoundingClientRect();
  const border = 6;
  frame.screenRect({
    x: r.left + border,
    y: r.top + border,
    width: r.width - border * 2,
    height: r.height - border * 2,
  });
};
new ResizeObserver(reportRect).observe(screen);
addEventListener("resize", reportRect);
reportRect();

// Buttons, keyboard and pad all go through one merger, so a button held twice is pressed once.
const merger = createInputMerger((e) => frame.input(e));
const held = { screen: new Set<DeviceButton>(), keyboard: new Set<DeviceButton>() };
const show = () => {
  for (const b of document.querySelectorAll<HTMLElement>("[data-b]")) {
    const name = b.dataset.b as DeviceButton;
    b.classList.toggle("on", merger.held().has(name));
  }
};
for (const el of document.querySelectorAll<HTMLButtonElement>("[data-b]")) {
  const name = el.dataset.b as DeviceButton;
  if (!(DEVICE_BUTTONS as readonly string[]).includes(name)) continue;
  const set = (on: boolean) => {
    if (on) held.screen.add(name);
    else held.screen.delete(name);
    merger.set("screen", held.screen);
    show();
  };
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    set(true);
  });
  el.addEventListener("pointerup", () => set(false));
  el.addEventListener("pointercancel", () => set(false));
}
addEventListener("keydown", (e) => {
  const b = keyToButton(e.code);
  if (!b || e.repeat) return;
  e.preventDefault();
  held.keyboard.add(b);
  merger.set("keyboard", held.keyboard);
  show();
});
addEventListener("keyup", (e) => {
  const b = keyToButton(e.code);
  if (!b) return;
  held.keyboard.delete(b);
  merger.set("keyboard", held.keyboard);
  show();
});
addEventListener("blur", () => {
  held.keyboard.clear();
  held.screen.clear();
  merger.releaseAll();
  show();
});
const poll = () => {
  const pad = navigator.getGamepads?.().find((p) => p);
  if (pad) {
    const r = readPad(pad);
    merger.set("pad", r.buttons, r.stick);
    show();
  }
  requestAnimationFrame(poll);
};
requestAnimationFrame(poll);

// Fake hardware.
const battery = $<HTMLInputElement>("battery");
const charging = $<HTMLInputElement>("charging");
const heat = $<HTMLInputElement>("heat");
const wifi = $<HTMLInputElement>("wifi");
battery.addEventListener("input", () => frame.setBattery(Number(battery.value), charging.checked));
charging.addEventListener("change", () =>
  frame.setBattery(Number(battery.value), charging.checked),
);
heat.addEventListener("input", () => frame.setTemperature(Number(heat.value)));
wifi.addEventListener("change", () => frame.setWifi(wifi.checked));
const card = $<HTMLInputElement>("card");
card.addEventListener("change", () => frame.setCard(card.checked));
const render = (s: Status) => {
  $("batteryV").textContent = `${s.battery.percent}%`;
  $("heatV").textContent = `${s.thermal.celsius}°C`;
  $("fan").textContent = `Fan ${s.thermal.fanPercent}%`;
};
render(await frame.status());
frame.onStatus(render);
battery.dispatchEvent(new Event("input"));
heat.dispatchEvent(new Event("input"));
