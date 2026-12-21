/**
 * Which models run well on this PC, and which one to recommend (docs/plans/session-19.md, 7). A
 * model needs its weights, the KV cache for a game build's context (32,768 tokens) and a little
 * for the runtime. It "fits" when that is within the card's memory less what Windows keeps;
 * "spills" when the rest would have to run from RAM; on a PC with no usable card it runs on the
 * processor. The rules and every sentence the screen shows are data (`recommend.json`), the
 * models are data (`catalog.json`), and the choice stays the user's.
 */
import catalogData from "./catalog.json" with { type: "json" };
import rules from "./recommend.json" with { type: "json" };
import { GB, type Gpu, type Specs } from "../specs/specs.ts";

export interface CatalogModel {
  readonly tag: string;
  readonly label: string;
  readonly params: string;
  /** Download size in bytes; null until the registry or Ollama says. */
  readonly size: number | null;
  /** Bytes for the whole model when its architecture isn't known yet. */
  readonly needHint?: number;
  /** KV cache: bytes per token of context, plus a fixed part (sliding windows, linear state). */
  readonly kv: { readonly perToken: number; readonly fixed: number } | null;
  readonly maxContext?: number;
  readonly vision: boolean;
  readonly tools: boolean;
  readonly thinking: boolean;
  readonly rank: number;
  readonly measuredMinutes?: number;
}

export const CATALOG: readonly CatalogModel[] = catalogData.models as CatalogModel[];
export const RULES = rules;

export type FitKind = "fits" | "spills" | "cpu" | "too-big";

export interface ModelFit {
  readonly model: CatalogModel;
  readonly kind: FitKind;
  /** Bytes the model needs loaded with a build's context. */
  readonly need: number;
  readonly lowDisk: boolean;
  readonly reasons: readonly string[];
}

export interface Advice {
  /** The card the advice is about (the one with the most memory). */
  readonly gpu?: Gpu;
  /** Bytes a model may use on the card. */
  readonly usable: number;
  readonly tier: { readonly id: string; readonly expect: string };
  readonly about: readonly string[];
  readonly fits: readonly ModelFit[];
  readonly recommended: string;
  readonly why: readonly string[];
}

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? `{${k}}`));
const gb = (bytes: number): string => {
  const v = bytes / GB;
  return v >= 10 ? v.toFixed(0) : v.toFixed(1);
};

/** KV cache bytes for `context` tokens. */
export const kvBytes = (m: CatalogModel, context: number): number =>
  m.kv ? m.kv.fixed + m.kv.perToken * Math.min(context, m.maxContext ?? context) : 0;

/** What a model needs loaded: weights, the KV cache for a build's context, the runtime. */
export function needOf(m: CatalogModel, context = rules.context): number {
  if (m.size === null || m.kv === null) return m.needHint ?? Number.POSITIVE_INFINITY;
  return m.size + kvBytes(m, context) + rules.runtimeGb * GB;
}

/**
 * The KV cache per token from Ollama's `/api/show` model_info, for a model just downloaded.
 * Handles full attention, sliding windows (Gemma) and hybrid linear layers (Qwen 3.5).
 */
export function kvFromModelInfo(info: Record<string, unknown>): CatalogModel["kv"] {
  const arch = typeof info["general.architecture"] === "string" ? info["general.architecture"] : "";
  const get = (k: string) => info[`${arch}.${k}`];
  const layers = Number(get("block_count"));
  if (!arch || !Number.isInteger(layers) || layers <= 0) return null;
  const heads = get("attention.head_count_kv");
  const headsAt = (i: number) =>
    Array.isArray(heads) ? Number(heads[i] ?? 0) : Number(heads ?? get("attention.head_count"));
  const k = Number(get("attention.key_length"));
  const v = Number(get("attention.value_length") ?? k);
  const kSwa = Number(get("attention.key_length_swa") ?? k);
  const vSwa = Number(get("attention.value_length_swa") ?? kSwa);
  const window = Number(get("attention.sliding_window") ?? 0);
  const pattern = get("attention.sliding_window_pattern");
  const interval = Number(get("full_attention_interval") ?? 0);
  if (![k, v].every((n) => Number.isFinite(n) && n > 0)) return null;
  let perToken = 0;
  let fixed = 0;
  for (let i = 0; i < layers; i++) {
    if (interval > 1 && (i + 1) % interval !== 0) continue; // a linear-attention layer
    const sliding = Array.isArray(pattern) && pattern[i] === true && window > 0;
    if (sliding) fixed += headsAt(i) * (kSwa + vSwa) * window * 2;
    else perToken += headsAt(i) * (k + v) * 2;
  }
  if (interval > 1) fixed += 50 * 1024 * 1024; // the linear layers' running state, roughly
  return { perToken, fixed };
}

/** The card a model would run on: the one with the most memory. */
export const mainGpu = (specs: Specs): Gpu | undefined =>
  [...specs.gpus].sort((a, b) => b.memory - a.memory)[0];

export function usableBytes(specs: Specs): number {
  const gpu = mainGpu(specs);
  if (!gpu) return 0;
  if (gpu.unified) return Math.max(0, gpu.memory * rules.unifiedShare);
  // a card with under 3 GB is no help to a game build
  const usable = gpu.memory - rules.reserveGb * GB;
  return usable >= 2 * GB ? usable : 0;
}

export function fitModel(m: CatalogModel, specs: Specs, usable = usableBytes(specs)): ModelFit {
  const need = needOf(m);
  const ramForModel = Math.max(0, specs.ram - rules.ramKeepGb * GB);
  const kind: FitKind =
    usable > 0
      ? need <= usable
        ? "fits"
        : need <= usable + ramForModel
          ? "spills"
          : "too-big"
      : need <= ramForModel
        ? "cpu"
        : "too-big";
  const drive = specs.modelsDrive;
  const lowDisk =
    m.size !== null && drive !== undefined && drive.free - m.size < rules.diskKeepGb * GB;
  const values = { model: m.label, need: Number.isFinite(need) ? gb(need) : "?" };
  const reasons = [
    fill(
      {
        fits: rules.text.fits,
        spills: rules.text.spills,
        cpu: rules.text.cpu,
        "too-big": rules.text.tooBig,
      }[kind],
      values,
    ),
    ...(m.measuredMinutes ? [fill(rules.text.measured, { minutes: m.measuredMinutes })] : []),
    ...(lowDisk && drive
      ? [fill(rules.text.disk, { keep: rules.diskKeepGb, drive: drive.path })]
      : []),
  ];
  return { model: m, kind, need, lowDisk, reasons };
}

/** The advice for this PC: every model's fit, and the one to recommend, explained. */
export function advise(specs: Specs, catalog: readonly CatalogModel[] = CATALOG): Advice {
  const gpu = mainGpu(specs);
  const usable = usableBytes(specs);
  const tier =
    rules.tiers.find((t) => usable <= t.upToGb * GB) ?? rules.tiers[rules.tiers.length - 1]!;
  const about: string[] = [];
  if (gpu && usable > 0) {
    about.push(
      fill(gpu.unified ? rules.text.unified : rules.text.gpu, {
        gpu: gpu.name,
        memory: gb(gpu.memory),
        reserve: rules.reserveGb,
        usable: gb(usable),
      }),
    );
    if (gpu.used !== undefined && gpu.used > rules.reserveGb * GB)
      about.push(fill(rules.text.busy, { used: gb(gpu.used) }));
  } else {
    about.push(fill(rules.text.noGpu, { cpu: specs.cpu.name, ram: gb(specs.ram) }));
  }
  const fits = [...catalog].sort((a, b) => b.rank - a.rank).map((m) => fitModel(m, specs, usable));
  const good = (k: FitKind) => fits.filter((f) => f.kind === k && !f.lowDisk);
  // on a processor speed matters most: the lightest model that runs
  const best = good("fits")[0] ?? good("cpu").sort((a, b) => a.need - b.need)[0];
  const smallest = [...fits].sort((a, b) => a.need - b.need)[0]!;
  const chosen = best ?? smallest;
  const why = [
    ...about,
    ...chosen.reasons,
    best ? fill(rules.text.pick, { model: chosen.model.label }) : rules.text.nothing,
  ];
  return { ...(gpu ? { gpu } : {}), usable, tier, about, fits, recommended: chosen.model.tag, why };
}
