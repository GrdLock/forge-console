/**
 * The Forge Home window's requests to its main process (session 19): one typed handler, like the
 * launcher's. The window has no Node and no network; everything goes through here.
 */
import type { PairedDevice, ServedModel } from "@forge/home-link";
import type { Advice } from "./models/fit.ts";
import type { OfferView } from "./server/offers.ts";
import type { LogLine } from "./server/server.ts";
import type { Specs } from "./specs/specs.ts";

export interface Download {
  readonly tag: string;
  readonly status: string;
  readonly done: number;
  readonly total: number;
  readonly error?: string;
}

export interface HelperView {
  readonly name: string;
  /** Where a handheld can reach this PC ("192.168.1.20"), for typing in by hand. */
  readonly addresses: readonly string[];
  readonly port: number;
  readonly state: "starting" | "no-ollama" | "no-model" | "preparing" | "ready" | "busy";
  readonly ollama: {
    readonly found: boolean;
    readonly version?: string;
    readonly how?: "reused" | "started";
  };
  /** The model chosen, the one being served, what is installed. */
  readonly model: {
    readonly chosen?: string;
    readonly served?: ServedModel;
    readonly installed: readonly string[];
  };
  readonly download?: Download;
  /** Files waiting for a handheld, and how each is going (session 20). */
  readonly offers: readonly OfferView[];
  readonly pairing: { readonly code: string | null; readonly secondsLeft: number };
  readonly devices: readonly Pick<PairedDevice, "id" | "name" | "pairedAt">[];
  readonly activity: {
    readonly busy: boolean;
    readonly queue: number;
    readonly recent: readonly LogLine[];
  };
  readonly gentle: boolean;
  readonly error?: string;
}

export type HelperRequest =
  | { readonly type: "view" }
  | { readonly type: "specs" }
  | { readonly type: "model.choose"; readonly tag: string }
  | { readonly type: "model.cancel" }
  /** Only the main process may send this: the window can't name paths of its own. */
  | { readonly type: "offer.add"; readonly paths: readonly string[] }
  /** Opens the file chooser (handled by the main process). */
  | { readonly type: "offer.choose" }
  | { readonly type: "offer.remove"; readonly id: string }
  | { readonly type: "pair.open" }
  | { readonly type: "pair.close" }
  | { readonly type: "device.remove"; readonly id: string }
  | { readonly type: "name.set"; readonly name: string }
  | { readonly type: "gentle.set"; readonly on: boolean }
  | { readonly type: "ollama.install" }
  | { readonly type: "firewall.allow" };

export interface SpecsView {
  readonly specs: Specs;
  readonly advice: Advice;
}

export type HelperAnswer =
  { readonly ok: true; readonly data?: unknown } | { readonly ok: false; readonly message: string };

/** What the preload exposes to the window. */
export interface HelperBridge {
  ask(request: HelperRequest): Promise<HelperAnswer>;
  onChange(listener: () => void): void;
  /** Offers files dropped on the window; the preload takes their paths, the page never does. */
  addDropped(files: readonly File[]): Promise<HelperAnswer>;
}
