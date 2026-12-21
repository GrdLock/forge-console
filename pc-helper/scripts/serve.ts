/**
 * The helper without its window, for dev runs, the model shoot-out and the end-to-end run: serves
 * one model on loopback (no firewall rule needed), pairs this PC's own dev handheld with itself and
 * writes the pairing where `FORGE_HOME_PAIRING` can find it. Runs until stopped.
 *
 *   node pc-helper/scripts/serve.ts --model qwen3.5:9b [--pairing .forge/home-pairing.json]
 *
 * The data folder (`.forge/helper-cli/`, gitignored) keeps the TLS key unprotected: this is a dev
 * tool on the developer's own PC; the app keeps it with Electron's safeStorage.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pair } from "@forge/home-link";
import { createHelperApp } from "../src/app.ts";
import { fileStore } from "../src/server/store.ts";

const root = resolve(import.meta.dirname, "..", "..");
const { values } = parseArgs({
  options: {
    model: { type: "string", default: "qwen3.5:9b" },
    pairing: { type: "string", default: join(root, ".forge", "home-pairing.json") },
    port: { type: "string", default: "47640" },
  },
});

// the helper's own CPU work is gentle; Ollama's GPU work is Ollama's
try {
  os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
} catch {
  /* not allowed: carry on */
}

const store = fileStore(join(root, ".forge", "helper-cli", "helper.json"));
const app = createHelperApp({ store, host: "127.0.0.1", port: Number(values.port), udpPort: 0 });
await app.start();
const chose = await app.handle({ type: "model.choose", tag: values.model! });
if (!chose.ok) throw new Error(chose.message);
for (let i = 0; ; i++) {
  const v = app.view();
  if (v.model.served) break;
  if (v.error) throw new Error(v.error);
  if (i % 10 === 0) console.log(`helper: ${v.state}${v.download ? ` ${v.download.status}` : ""}`);
  await new Promise((r) => setTimeout(r, 1000));
}
const opened = await app.handle({ type: "pair.open" });
const code = opened.ok ? (opened.data as string) : "";
const pairing = await pair({ host: "127.0.0.1", port: app.port(), code, deviceName: "Dev run" });
mkdirSync(dirname(values.pairing!), { recursive: true });
writeFileSync(values.pairing!, JSON.stringify(pairing));
console.log(
  `helper: serving ${app.view().model.served?.base} as ${app.view().model.served?.id} on 127.0.0.1:${app.port()}`,
);
console.log(`helper: pairing written to ${values.pairing}`);

const stop = () => void app.stop().finally(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {
  const a = app.view().activity;
  if (a.busy) console.log(`helper: busy, ${a.queue} waiting`);
}, 30000);
