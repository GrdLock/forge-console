import { describe, expect, it } from "vitest";
import {
  GB,
  type Specs,
  parseCores,
  parseNvidiaSmi,
  parseRegistry,
  readSpecs,
} from "../specs/specs.ts";
import { CATALOG, advise, fitModel, kvFromModelInfo, needOf } from "./fit.ts";

const machine = (over: Partial<Specs> & { vram?: number; unified?: boolean }): Specs => {
  const { vram, unified, ...rest } = over;
  return {
    gpus:
      vram === undefined
        ? []
        : [
            {
              name: unified ? "Apple M4 Pro" : "Test GPU",
              vendor: unified ? "apple" : "nvidia",
              memory: vram * GB,
              ...(unified ? { unified: true } : {}),
              source: "system",
            },
          ],
    ram: 32 * GB,
    ramFree: 20 * GB,
    cpu: { name: "Test CPU", cores: 8, threads: 16 },
    drives: [],
    modelsDrive: { path: "D:\\", free: 500 * GB, total: 1000 * GB },
    platform: "win32",
    ...rest,
  };
};

describe("reading the PC", () => {
  it("reads nvidia-smi and the registry, never the 4 GB AdapterRAM", async () => {
    const calls: string[] = [];
    const specs = await readSpecs({
      platform: "win32",
      run: async (file, args) => {
        calls.push(`${file} ${args.join(" ")}`);
        if (file === "nvidia-smi") return "NVIDIA GeForce RTX 3080, 10240, 2764\n";
        if (file === "reg" && args.includes("HardwareInformation.qwMemorySize"))
          return "\nHKEY_LOCAL_MACHINE\\SYSTEM\\X\\0000\n    HardwareInformation.qwMemorySize    REG_QWORD    0x280000000\n";
        if (file === "reg")
          return "\nHKEY_LOCAL_MACHINE\\SYSTEM\\X\\0000\n    DriverDesc    REG_SZ    NVIDIA GeForce RTX 3080\n";
        if (file === "powershell") return "8\r\n";
        return "";
      },
      memory: { total: 32 * GB, free: 20 * GB },
      cpus: Array.from({ length: 16 }, () => ({ model: "AMD Ryzen 7 3700X 8-Core Processor" })),
      drives: ["C:\\"],
      statDrive: async (path) => ({ path, free: 22 * GB, total: 931 * GB }),
      modelsFolder: "C:\\models",
    });
    expect(specs.gpus).toEqual([
      {
        name: "NVIDIA GeForce RTX 3080",
        vendor: "nvidia",
        memory: 10 * GB,
        used: 2764 * 1024 * 1024,
        source: "nvidia-smi",
      },
    ]);
    expect(specs.cpu).toEqual({
      name: "AMD Ryzen 7 3700X 8-Core Processor",
      cores: 8,
      threads: 16,
    });
    expect(specs.modelsDrive?.free).toBe(22 * GB);
    expect(calls.join("\n")).not.toMatch(/AdapterRAM|Win32_VideoController/);
  });

  it("finds an AMD card by the registry", () => {
    const gpus = parseRegistry(
      "HKEY_LOCAL_MACHINE\\A\\0001\n    HardwareInformation.qwMemorySize    REG_QWORD    0x400000000\n",
      "HKEY_LOCAL_MACHINE\\A\\0001\n    DriverDesc    REG_SZ    AMD Radeon RX 7800 XT\n",
    );
    expect(gpus).toEqual([
      { name: "AMD Radeon RX 7800 XT", vendor: "amd", memory: 16 * GB, source: "registry" },
    ]);
    expect(parseNvidiaSmi("")).toEqual([]);
    expect(parseNvidiaSmi("garbage")).toEqual([]);
    expect(parseCores("8\r\n8\r\n")).toBe(16);
  });
});

describe("the KV cache from Ollama's model info", () => {
  it("matches the catalog for the models read on 2026-12-21", () => {
    const qwen35 = {
      "general.architecture": "qwen35",
      "qwen35.block_count": 32,
      "qwen35.attention.head_count_kv": 4,
      "qwen35.attention.key_length": 256,
      "qwen35.attention.value_length": 256,
      "qwen35.full_attention_interval": 4,
    };
    const qwen3 = {
      "general.architecture": "qwen3",
      "qwen3.block_count": 36,
      "qwen3.attention.head_count_kv": 8,
      "qwen3.attention.key_length": 128,
      "qwen3.attention.value_length": 128,
    };
    const pattern = Array.from({ length: 48 }, (_, i) => (i + 1) % 6 !== 0);
    const gemma = {
      "general.architecture": "gemma4",
      "gemma4.block_count": 48,
      "gemma4.attention.head_count_kv": pattern.map((s) => (s ? 8 : 1)),
      "gemma4.attention.key_length": 512,
      "gemma4.attention.value_length": 512,
      "gemma4.attention.key_length_swa": 256,
      "gemma4.attention.sliding_window": 1024,
      "gemma4.attention.sliding_window_pattern": pattern,
    };
    const by = (tag: string) => CATALOG.find((m) => m.tag === tag)!.kv;
    expect(kvFromModelInfo(qwen35)).toEqual(by("qwen3.5:9b"));
    expect(kvFromModelInfo(qwen3)).toEqual(by("qwen3:8b"));
    expect(kvFromModelInfo(gemma)).toEqual(by("gemma4:12b"));
    expect(kvFromModelInfo({})).toBeNull();
  });
});

describe("recommending a model (made-up machines)", () => {
  it("no graphics card, 16 GB RAM: the small model on the processor, said plainly", () => {
    const a = advise(machine({ ram: 16 * GB }));
    expect(a.tier.id).toBe("cpu");
    expect(a.recommended).toBe("qwen3.5:4b");
    expect(a.why.join(" ")).toMatch(/didn't find a graphics card.*16 GB/);
    expect(a.fits.find((f) => f.model.tag === "qwen3.5:4b")?.kind).toBe("cpu");
    expect(a.fits.find((f) => f.model.tag === "qwen3.8:27b")?.kind).toBe("too-big");
  });

  it("8 GB card: only what fits at a build's context, never a model that spills", () => {
    const a = advise(machine({ vram: 8 }));
    expect(a.recommended).toBe("qwen3.5:4b");
    expect(a.fits.find((f) => f.model.tag === "qwen3.5:9b")?.kind).toBe("spills");
    expect(a.why.join(" ")).toMatch(/8\.0 GB.*about 6\.8 GB is free/);
  });

  it("10 GB card (this PC): Qwen 3.5 9B fits, Gemma 4 12B spills", () => {
    const a = advise(
      machine({
        vram: 10,
        gpus: [
          {
            name: "NVIDIA GeForce RTX 3080",
            vendor: "nvidia",
            memory: 10 * GB,
            used: 2.7 * GB,
            source: "nvidia-smi",
          },
        ],
      }),
    );
    expect(a.recommended).toBe("qwen3.5:9b");
    const gemma = a.fits.find((f) => f.model.tag === "gemma4:12b")!;
    expect(gemma.kind).toBe("spills");
    expect(gemma.reasons[0]).toMatch(/Gemma 4 12B needs about 8\.\d GB/);
    expect(a.why.join(" ")).toMatch(/RTX 3080 has 10 GB/);
    expect(a.why.join(" ")).toMatch(/using 2\.7 GB of the card right now/);
    expect(a.tier.id).toBe("mid");
  });

  it("24 GB card: the strongest that fits, not the one that would spill", () => {
    const a = advise(machine({ vram: 24 }));
    expect(a.recommended).toBe("gemma4:12b");
    expect(a.fits.find((f) => f.model.tag === "qwen3.8:27b")?.kind).toBe("spills");
    expect(a.tier.id).toBe("large");
  });

  it("Apple-style shared memory: a share of the RAM holds the model", () => {
    const a = advise(machine({ vram: 32, unified: true, ram: 32 * GB }));
    expect(a.why[0]).toMatch(/shares the computer's 32 GB/);
    expect(a.recommended).toBe("gemma4:12b");
  });

  it("never recommends a download that would nearly fill the drive", () => {
    const a = advise(
      machine({ vram: 10, modelsDrive: { path: "C:\\", free: 16 * GB, total: 900 * GB } }),
    );
    const q9 = a.fits.find((f) => f.model.tag === "qwen3.5:9b")!;
    expect(q9.lowDisk).toBe(true);
    expect(q9.reasons.join(" ")).toMatch(/less than 10 GB free on C:/);
    expect(a.recommended).toBe("qwen3.5:4b");
  });

  it("the need counts the build's context, and nothing offered is a cloud model", () => {
    const q8 = CATALOG.find((m) => m.tag === "qwen3:8b")!;
    expect(needOf(q8)).toBeGreaterThan(9.5 * GB); // 4.5 GB of KV cache at 32k
    for (const m of CATALOG) expect(m.tag).not.toMatch(/cloud/);
    expect(fitModel(q8, machine({ vram: 10 })).kind).toBe("spills");
  });
});
