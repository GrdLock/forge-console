/**
 * Session 21: the root side of an update. Only a signed, newer bundle for this system is
 * installed, from root's own copy, and nothing starts it until an adult restarts.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  type InstallOptions,
  type Rauc,
  STAGED,
  runInstall,
  runRestart,
  settleInstall,
} from "./update-install.ts";
import { INSTALL_UNIT, RESTART_UNIT, createRecordControl, readRecord } from "./update-record.ts";
import { releaseVersion, systemCompatible } from "./update-system.ts";

const temps: string[] = [];
afterEach(async () => {
  for (const d of temps.splice(0)) await rm(d, { recursive: true, force: true });
});

async function setup(manifest: Partial<{ compatible: string; version: string }> = {}) {
  const root = await mkdtemp(join(tmpdir(), "forge-root-update-"));
  temps.push(root);
  const dir = join(root, "update");
  const adult = join(root, "updates");
  await mkdir(adult, { recursive: true });
  const bundle = join(adult, "bundle.raucb");
  await writeFile(bundle, "the bundle");
  const calls: string[] = [];
  const rauc: Rauc = {
    async info(file) {
      calls.push(`info ${await readFile(file, "utf8")}`);
      return {
        compatible: "forge-x86-64",
        version: "0.9.1",
        description: "Faster.",
        ...manifest,
      };
    },
    async install(file, progress) {
      expect(file).toBe(join(dir, STAGED));
      calls.push("install");
      progress(40);
    },
    async activate() {
      calls.push("activate");
    },
  };
  const options: InstallOptions = {
    dir,
    bundle,
    version: "0.9.0",
    compatible: "forge-x86-64",
    boot: "one",
    rauc,
    freeBytes: async () => 2 ** 32,
  };
  return { root, dir, adult, bundle, calls, rauc, options };
}

describe("installing as root", () => {
  it("installs its own copy of a signed, newer bundle and leaves it inactive", async () => {
    const t = await setup();
    const record = await runInstall(t.options);
    expect(record).toMatchObject({ phase: "installed", to: "0.9.1", notes: "Faster." });
    expect(t.calls).toEqual(["info the bundle", "install"]);
    expect(await readdir(t.dir)).toEqual(["record.json"]);
    expect(await readdir(t.adult)).toEqual([]);
  });

  it("installs nothing that RAUC won't vouch for", async () => {
    const t = await setup();
    t.rauc.info = async () => {
      throw new Error("signature verification failed");
    };
    expect(await runInstall(t.options)).toMatchObject({ phase: "refused", reason: "unsigned" });
    expect(t.calls).toEqual([]);
    expect(await readdir(t.dir)).toEqual(["record.json"]);
  });

  it.each([
    [{ version: "0.9.0" }, "older"],
    [{ version: "0.8.7" }, "older"],
    [{ version: "1.0.0-rc1" }, "older"],
    [{ compatible: "forge-qemu-aarch64" }, "wrong-device"],
  ])("refuses %o", async (manifest, reason) => {
    const t = await setup(manifest);
    expect(await runInstall(t.options)).toMatchObject({ phase: "refused", reason });
    expect(t.calls).not.toContain("install");
  });

  it("refuses when there is no room, a missing file and a folder that is a link", async () => {
    const t = await setup();
    expect(await runInstall({ ...t.options, freeBytes: async () => 5 })).toMatchObject({
      reason: "no-room",
    });
    await rm(t.bundle);
    expect(await runInstall(t.options)).toMatchObject({ reason: "failed" });
    const linked = join(t.root, "linked");
    await writeFile(t.bundle, "x");
    const made = await symlink(t.adult, linked, "junction").then(
      () => true,
      () => false,
    );
    if (made)
      expect(
        await runInstall({ ...t.options, bundle: join(linked, "bundle.raucb") }),
      ).toMatchObject({ reason: "failed" });
    expect(t.calls).toEqual([]);
  });

  it("claims nothing when the install breaks or is cut off", async () => {
    const t = await setup();
    t.rauc.install = async () => {
      throw new Error("write error");
    };
    expect(await runInstall(t.options)).toMatchObject({ phase: "refused", reason: "failed" });
    await writeFile(
      join(t.dir, "record.json"),
      JSON.stringify({ id: "x", phase: "installing", from: "0.9.0", boot: "one" }),
    );
    await writeFile(join(t.dir, STAGED), "half");
    await settleInstall(t.dir);
    expect(await readRecord(t.dir)).toMatchObject({ phase: "refused", reason: "failed" });
    expect(await readdir(t.dir)).toEqual(["record.json"]);
  });

  it("makes the new slot the one to start only on Restart", async () => {
    const t = await setup();
    let reboots = 0;
    const restart = () =>
      runRestart({ dir: t.dir, boot: "one", rauc: t.rauc, reboot: async () => void reboots++ });
    await restart();
    expect([t.calls, reboots]).toEqual([[], 0]);
    await runInstall(t.options);
    expect(t.calls).not.toContain("activate");
    await restart();
    expect(t.calls.at(-1)).toBe("activate");
    expect(reboots).toBe(1);
    expect(await readRecord(t.dir)).toMatchObject({ phase: "restarting" });
  });
});

describe("the guard's side", () => {
  it("starts only the two fixed units, and restarts only into something installed", async () => {
    const t = await setup();
    const started: string[] = [];
    const control = createRecordControl({
      dir: t.dir,
      version: async () => "0.9.0",
      boot: async () => "one",
      start: async (unit) => void started.push(unit),
    });
    await expect(control.restart()).rejects.toThrow(/nothing to restart/);
    await control.install();
    await expect(control.install()).rejects.toThrow(/already/);
    expect(await control.status()).toMatchObject({ phase: "installing" });
    const asked = (await readRecord(t.dir))!.id;
    expect((await runInstall(t.options)).id).toBe(asked);
    await control.restart();
    expect(started).toEqual([INSTALL_UNIT, RESTART_UNIT]);
  });

  it("says it failed when the unit can't be started", async () => {
    const t = await setup();
    const control = createRecordControl({
      dir: t.dir,
      version: async () => "0.9.0",
      boot: async () => "one",
      start: async () => {
        throw new Error("no systemd");
      },
    });
    await control.install();
    expect(await control.status()).toMatchObject({ phase: "refused", reason: "failed" });
  });

  it("reads the version and compatible from the image's own files", async () => {
    const t = await setup();
    const file = join(t.root, "release");
    await writeFile(file, "NAME=Forge\nVERSION=0.9.0\ncompatible=forge-x86-64\n");
    expect(await releaseVersion(file)).toBe("0.9.0");
    expect(await systemCompatible(file)).toBe("forge-x86-64");
  });
});
