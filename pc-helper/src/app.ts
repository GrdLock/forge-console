/**
 * The helper's core, with no Electron in it (session 19): starts Ollama or reuses it, serves the
 * chosen model through the HTTPS server, answers broadcasts, runs pairing, and answers the
 * window's requests. Electron's main process wires it to a window, a tray, safeStorage and the
 * power blocker; tests drive it directly.
 */
import os from "node:os";
import { type ServedModel, pairingWindow } from "@forge/home-link";
import {
  type OllamaApi,
  type Server as OllamaServer,
  derivedName,
  ensureServer,
  isCloudModel,
  ollamaApi,
  servedModel,
} from "./llm/ollama.ts";
import { CATALOG, advise } from "./models/fit.ts";
import type { Download, HelperAnswer, HelperRequest, HelperView } from "./protocol.ts";
import { type Responder, startResponder } from "./server/discovery.ts";
import { type HelperServer, type LogLine, startHelperServer } from "./server/server.ts";
import { createOffers } from "./server/offers.ts";
import type { Store } from "./server/store.ts";
import { type ReadOptions, readSpecs } from "./specs/specs.ts";

export interface HelperAppOptions {
  readonly store: Store;
  readonly api?: OllamaApi;
  readonly ensure?: typeof ensureServer;
  readonly host?: string;
  readonly port?: number;
  readonly udpPort?: number;
  readonly specs?: ReadOptions;
  readonly modelsFolder?: string;
  readonly onChange?: () => void;
  readonly onBusy?: (busy: boolean) => void;
  readonly installOllama?: () => Promise<void>;
  readonly allowFirewall?: () => Promise<void>;
  /** Tests only: fewer pairing rounds. */
  readonly rounds?: number;
  /** Tests only: how chats reach Ollama. */
  readonly fetchOllama?: typeof fetch;
  /**
   * How long the model stays loaded with no handheld asking anything (default 10 minutes); then
   * it is unloaded so the PC's graphics card is free for its owner. The next request loads it again.
   */
  readonly idleUnloadMs?: number;
}

/** The model is unloaded after this long with no request. */
export const IDLE_UNLOAD_MS = 10 * 60 * 1000;

export interface HelperApp {
  start(): Promise<void>;
  view(): HelperView;
  handle(request: HelperRequest): Promise<HelperAnswer>;
  stop(): Promise<void>;
  /** The HTTPS port (after start). */
  port(): number;
}

/** This PC's IPv4 addresses on its networks, for typing in by hand. */
export const lanAddresses = (
  nets: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces(),
): string[] =>
  Object.entries(nets)
    // virtual adapters (WSL, Hyper-V, VPNs) are not where a handheld can reach the PC
    .filter(
      ([name]) =>
        !/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|Tailscale|ZeroTier/i.test(name),
    )
    .flatMap(([, list]) => list ?? [])
    .filter((i) => i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254."))
    .map((i) => i.address);

export function createHelperApp(o: HelperAppOptions): HelperApp {
  const store = o.store;
  const api = o.api ?? ollamaApi();
  let ollama: OllamaServer | null = null;
  let ollamaChecked = false;
  let served: ServedModel | null = null;
  let preparing = false;
  let download: Download | undefined;
  let downloadAbort: AbortController | undefined;
  let installed: string[] = [];
  let server: HelperServer | null = null;
  let responder: Responder | null = null;
  let error: string | undefined;
  const recent: LogLine[] = [];
  const changed = () => o.onChange?.();
  let idle: ReturnType<typeof setTimeout> | undefined;
  const stopIdle = () => {
    if (idle) clearTimeout(idle);
    idle = undefined;
  };
  // after the last request, the model waits a while for the next, then gives the card back
  const startIdle = () => {
    stopIdle();
    idle = setTimeout(() => {
      idle = undefined;
      if (served && !server?.busy()) void api.unload(served.id).catch(() => undefined);
    }, o.idleUnloadMs ?? IDLE_UNLOAD_MS);
    idle.unref?.();
  };

  const offers = createOffers(store, changed);
  const window = pairingWindow({
    helperId: store.get().id,
    helperName: () => store.get().name,
    fingerprint: store.get().fingerprint,
    ...(o.rounds ? { rounds: o.rounds } : {}),
    onChange: changed,
  });

  const refreshInstalled = async () => {
    installed = ollama ? (await api.models().catch(() => [])).map((m) => m.name) : [];
  };

  /** Makes the chosen model ready to serve: downloaded, derived with a build's context. */
  const prepare = async (tag: string) => {
    if (!ollama || isCloudModel(tag)) return;
    preparing = true;
    served = null;
    error = undefined;
    changed();
    try {
      await refreshInstalled();
      if (!installed.includes(tag)) {
        downloadAbort = new AbortController();
        download = { tag, status: "starting", done: 0, total: 0 };
        changed();
        await api.pull(
          tag,
          (p) => {
            download = {
              tag,
              status: p.status,
              done: p.done ?? download?.done ?? 0,
              total: p.total ?? download?.total ?? 0,
            };
            changed();
          },
          downloadAbort.signal,
        );
        download = undefined;
        await refreshInstalled();
      }
      const id = await api.derive(tag);
      const info = await api.show(id);
      if (!info) throw new Error("Ollama doesn't know the model");
      served = servedModel(tag, id, info);
    } catch (e) {
      error = downloadAbort?.signal.aborted
        ? "Download stopped."
        : `Couldn't get the model ready: ${(e as Error).message}`;
      download = undefined;
    } finally {
      preparing = false;
      downloadAbort = undefined;
      changed();
    }
  };

  const state = (): HelperView["state"] => {
    if (!ollamaChecked) return "starting";
    if (!ollama) return "no-ollama";
    if (preparing) return "preparing";
    if (!served) return "no-model";
    return server?.busy() ? "busy" : "ready";
  };

  const view = (): HelperView => {
    const d = store.get();
    return {
      name: d.name,
      addresses: lanAddresses(),
      port: server?.port ?? 0,
      state: state(),
      ollama: {
        found: ollama !== null,
        ...(ollama ? { version: ollama.version, how: ollama.how } : {}),
      },
      model: { ...(d.model ? { chosen: d.model } : {}), ...(served ? { served } : {}), installed },
      ...(download ? { download } : {}),
      offers: offers.views(),
      pairing: { code: window.code(), secondsLeft: window.secondsLeft() },
      devices: d.devices.map((x) => ({ id: x.id, name: x.name, pairedAt: x.pairedAt })),
      activity: {
        busy: server?.busy() ?? false,
        queue: server?.queue() ?? 0,
        recent: recent.slice(-8),
      },
      gentle: d.gentle,
      ...(error ? { error } : {}),
    };
  };

  const startOllama = async () => {
    ollama = await (o.ensure ?? ensureServer)({ api });
    ollamaChecked = true;
    await refreshInstalled();
    changed();
    const chosen = store.get().model;
    if (chosen) void prepare(chosen);
  };

  return {
    port: () => server?.port ?? 0,
    view,
    async start() {
      server = await startHelperServer({
        store,
        offers,
        window,
        served: () => served,
        state: () => (ollama ? "no-model" : ollamaChecked ? "no-ollama" : "starting"),
        ...(o.host ? { host: o.host } : {}),
        ...(o.port !== undefined ? { port: o.port } : {}),
        onLog: (l) => {
          recent.push(l);
          if (recent.length > 50) recent.shift();
          changed();
        },
        onBusy: (b) => {
          if (b) stopIdle();
          else startIdle();
          o.onBusy?.(b);
          changed();
        },
        ...(o.fetchOllama ? { fetchOllama: o.fetchOllama } : {}),
        onPaired: () => changed(),
      });
      responder = await startResponder({
        id: () => store.get().id,
        name: () => store.get().name,
        tcpPort: () => server?.port ?? 0,
        ...(o.udpPort !== undefined ? { port: o.udpPort } : {}),
        ...(o.host ? { host: o.host } : {}),
      }).catch(() => null);
      await startOllama();
    },
    async handle(r): Promise<HelperAnswer> {
      switch (r.type) {
        case "view":
          return { ok: true, data: view() };
        case "specs": {
          const specs = await readSpecs({
            ...(o.modelsFolder ? { modelsFolder: o.modelsFolder } : {}),
            ...o.specs,
          });
          return { ok: true, data: { specs, advice: advise(specs) } };
        }
        case "model.choose": {
          const known = CATALOG.some((m) => m.tag === r.tag) || installed.includes(r.tag);
          if (!known || isCloudModel(r.tag))
            return { ok: false, message: "That model isn't offered." };
          if (!ollama) return { ok: false, message: "Ollama isn't running." };
          if (served) await api.unload(served.id);
          store.update((d) => ({ ...d, model: r.tag }));
          void prepare(r.tag);
          return { ok: true };
        }
        case "model.cancel":
          downloadAbort?.abort();
          return { ok: true };
        case "offer.add": {
          const out = await offers.add(r.paths);
          return { ok: true, data: out };
        }
        case "offer.choose":
          return { ok: false, message: "Choosing files isn't available here." };
        case "offer.remove":
          offers.remove(r.id);
          return { ok: true };
        case "pair.open":
          return { ok: true, data: window.open() };
        case "pair.close":
          window.close();
          return { ok: true };
        case "device.remove":
          store.update((d) => ({ ...d, devices: d.devices.filter((x) => x.id !== r.id) }));
          changed();
          return { ok: true };
        case "name.set": {
          const name = r.name
            .replace(/[^\w .'-]/g, "")
            .trim()
            .slice(0, 40);
          if (!name) return { ok: false, message: "Give the PC a name." };
          store.update((d) => ({ ...d, name }));
          changed();
          return { ok: true };
        }
        case "gentle.set":
          store.update((d) => ({ ...d, gentle: r.on }));
          changed();
          return { ok: true };
        case "ollama.install":
          if (!o.installOllama) return { ok: false, message: "Installing isn't available here." };
          try {
            await o.installOllama();
            await startOllama();
            return { ok: true };
          } catch (e) {
            return { ok: false, message: (e as Error).message };
          }
        case "firewall.allow":
          if (!o.allowFirewall) return { ok: false, message: "Not available here." };
          try {
            await o.allowFirewall();
            return { ok: true };
          } catch (e) {
            return { ok: false, message: (e as Error).message };
          }
      }
    },
    async stop() {
      stopIdle();
      downloadAbort?.abort();
      if (served) await api.unload(served.id);
      served = null;
      responder?.close();
      responder = null;
      await server?.close().catch(() => undefined);
      server = null;
      await ollama?.stop();
      ollama = null;
    },
  };
}

export { derivedName };
