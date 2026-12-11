/**
 * Checks on the OS image tree (os/) that don't need a build: the things that must stay true for
 * the image to be safe. The image itself is built and booted by os/scripts/ (see docs/os-image.md),
 * not by CI.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const os = path.resolve("os");
const board = path.join(os, "board", "forge");
const units = path.join(board, "rootfs-overlay", "etc", "systemd", "system");
const read = (...parts: string[]): string => readFileSync(path.join(...parts), "utf8");

/** `Key=value` lines of a systemd unit, every value given for a key, in order. */
function unitValues(text: string, key: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.startsWith(`${key}=`))
    .map((line) => line.slice(key.length + 1).trim());
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

describe("Electron in the image", () => {
  const installed = (
    JSON.parse(read("device", "node_modules", "electron", "package.json")) as { version: string }
  ).version;

  it("is the version the app is built and tested with", () => {
    const mk = read(os, "package", "forge-electron", "forge-electron.mk");
    expect(/^FORGE_ELECTRON_VERSION = (.+)$/m.exec(mk)?.[1]).toBe(installed);
  });

  it("is pinned by sha256 for both targets", () => {
    const hash = read(os, "package", "forge-electron", "forge-electron.hash");
    for (const arch of ["arm64", "x64"]) {
      expect(hash).toMatch(
        new RegExp(`^sha256 {2}[0-9a-f]{64} {2}electron-v${installed}-linux-${arch}\\.zip$`, "m"),
      );
    }
  });

  it("comes without the setuid sandbox helper", () => {
    expect(read(os, "package", "forge-electron", "forge-electron.mk")).toContain(
      "--exclude='/chrome-sandbox'",
    );
  });
});

describe("Buildroot", () => {
  it("is pinned by version and sha256", () => {
    const pin = read(os, "buildroot.version");
    expect(pin).toMatch(/^BUILDROOT_VERSION=\d{4}\.\d{2}(\.\d+)?$/m);
    expect(pin).toMatch(/^BUILDROOT_SHA256=[0-9a-f]{64}$/m);
  });
});

describe("the shell service", () => {
  const unit = read(units, "forge-shell.service");

  it("runs as the forge user, never root", () => {
    expect(unitValues(unit, "User")).toEqual(["forge"]);
    expect(unitValues(unit, "Group")).toEqual(["forge"]);
  });

  it("cannot gain privileges", () => {
    expect(unitValues(unit, "NoNewPrivileges")).toEqual(["yes"]);
    expect(unitValues(unit, "CapabilityBoundingSet")).toEqual([""]);
    expect(unitValues(unit, "AmbientCapabilities")).toEqual([""]);
    expect(unitValues(unit, "RestrictSUIDSGID")).toEqual(["yes"]);
  });

  it("can write only to its own data", () => {
    expect(unitValues(unit, "ProtectSystem")).toEqual(["strict"]);
    expect(unitValues(unit, "ReadWritePaths")).toEqual(["/data/forge"]);
    expect(unitValues(unit, "UMask")).toEqual(["0077"]);
  });

  it("does not turn off Chromium's sandbox", () => {
    const everything =
      unit +
      read(board, "post-build.sh") +
      read(board, "rootfs-overlay", "etc", "forge", "shell.env");
    expect(everything).not.toMatch(
      /--no-sandbox|--disable-setuid-sandbox|ELECTRON_DISABLE_SANDBOX/,
    );
  });

  it("belongs to a user that cannot log in and is in no admin group", () => {
    const line = read(board, "users.table")
      .split(/\r?\n/)
      .find((l) => l.startsWith("forge "));
    // name uid group gid password home shell groups comment
    const [name, uid, group, , password, , shell, groups] = (line ?? "").split(/\s+/);
    expect([name, group]).toEqual(["forge", "forge"]);
    expect(Number(uid)).toBeGreaterThanOrEqual(1000);
    expect(password).toBe("*");
    expect(shell).toBe("/bin/false");
    expect((groups ?? "").split(",").sort()).toEqual(["audio", "input", "seat", "video"]);
  });

  it("keeps its data folders private", () => {
    const prepare = read(board, "rootfs-overlay", "usr", "libexec", "forge", "prepare-data");
    expect(prepare).toMatch(/install -d -m 0700 -o forge -g forge \/data\/forge /);
  });
});

describe("updates", () => {
  it("accepts only signed verity bundles", () => {
    const conf = read(board, "rauc", "system.conf.in");
    expect(unitValues(conf, "bundle-formats")).toEqual(["verity"]);
    expect(conf).toMatch(/^\[keyring\]\r?\npath=\/etc\/rauc\/keyring\.pem$/m);
  });

  it("marks a system good only once the shell is up", () => {
    expect(unitValues(read(units, "forge-mark-good.path"), "PathExists")).toEqual([
      "/run/forge/ready",
    ]);
    expect(unitValues(read(units, "forge-mark-good.service"), "ExecStart")).toEqual([
      "/usr/bin/rauc status mark-good",
    ]);
    // Nothing else may mark it good, or a broken update would stick.
    const others = filesUnder(path.join(board, "rootfs-overlay"))
      .filter((file) => !file.endsWith("forge-mark-good.service"))
      .filter((file) => /rauc\b.*\bmark-(good|active)/.test(readFileSync(file, "utf8")));
    expect(others).toEqual([]);
  });

  it("restarts when the shell never comes up", () => {
    const shell = read(units, "forge-shell.service");
    expect(unitValues(shell, "OnFailure")).toEqual(["forge-boot-failed.service"]);
    // Without this systemd calls OnFailure on the first crash, not when the tries run out.
    expect(unitValues(shell, "RestartMode")).toEqual(["direct"]);
    expect(read(units, "forge-boot-watchdog.timer")).toContain("OnBootSec=@BOOT_TIMEOUT@");
    expect(read(board, "rootfs-overlay", "usr", "libexec", "forge", "boot-failed")).toContain(
      "reboot",
    );
  });
});

describe("secrets", () => {
  it("has no key or certificate in the tree", () => {
    const suspicious = filesUnder(os).filter(
      (file) =>
        /\.(pem|key|crt|p12)$/.test(file) || /PRIVATE KEY-----/.test(readFileSync(file, "latin1")),
    );
    expect(suspicious).toEqual([]);
  });

  it("makes the dev key outside the repo", () => {
    expect(read(os, "scripts", "lib.sh")).toMatch(/^KEYS_DIR="\$FORGE_OS_HOME\/keys"$/m);
    expect(read(os, "scripts", "lib.sh")).toContain("must be on the Linux disk");
  });
});

// post-build.sh is a POSIX shell script that makes symlinks: run it for real where that works.
describe.skipIf(process.platform === "win32")("image variants (post-build.sh)", () => {
  const work = mkdtempSync(path.join(tmpdir(), "forge-os-test-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  function build(variant: string, extra: Record<string, string> = {}): string {
    const target = path.join(work, `${variant}-${Object.keys(extra).join("")}`);
    cpSync(path.join(board, "rootfs-overlay"), target, { recursive: true });
    mkdirSync(path.join(target, "etc"), { recursive: true });
    writeFileSync(path.join(target, "etc", "shadow"), "root::19000:0:99999:7:::\nforge:*:::::::\n");
    // What the CUPS package (a library Electron needs) would have put there.
    for (const file of [
      "usr/lib/systemd/system/cups.service",
      "usr/lib/systemd/system/cups.socket",
      "usr/lib/systemd/system/cups-lpd.socket",
      "usr/sbin/cupsd",
    ]) {
      mkdirSync(path.join(target, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(target, file), "");
    }
    const keys = path.join(work, "keys");
    mkdirSync(keys, { recursive: true });
    writeFileSync(path.join(keys, "cert.pem"), "not a real certificate\n");
    const config = path.join(work, "br2.config");
    writeFileSync(config, "BR2_x86_64=y\n");
    execFileSync("sh", [path.join(board, "post-build.sh"), target], {
      env: {
        PATH: process.env.PATH ?? "",
        BR2_CONFIG: config,
        FORGE_VERSION: "1.2.3",
        FORGE_VARIANT: variant,
        FORGE_KEYS: keys,
        ...extra,
      },
    });
    return target;
  }

  const system = (target: string, ...parts: string[]): string =>
    path.join(target, "etc", "systemd", "system", ...parts);
  const linkTarget = (file: string): string | null =>
    existsSync(file) || lstatSync(file, { throwIfNoEntry: false }) ? readlinkSync(file) : null;

  it("release: no console, no login", () => {
    const target = build("release");
    for (const unit of ["getty@.service", "serial-getty@.service", "console-getty.service"]) {
      expect(linkTarget(system(target, unit))).toBe("/dev/null");
    }
    expect(
      linkTarget(
        path.join(target, "etc", "systemd", "system-generators", "systemd-getty-generator"),
      ),
    ).toBe("/dev/null");
    expect(existsSync(system(target, "serial-getty@.service.d"))).toBe(false);
    const wants = system(target, "getty.target.wants");
    expect(existsSync(wants) ? readdirSync(wants) : []).toEqual([]);
    expect(readFileSync(path.join(target, "etc", "shadow"), "utf8")).toMatch(/^root:\*:/m);
    expect(read(target, "etc", "forge-release")).toContain("VARIANT=release");
  });

  it("dev: a root console on the serial port only", () => {
    const target = build("dev");
    for (const unit of ["getty@.service", "console-getty.service"]) {
      expect(linkTarget(system(target, unit))).toBe("/dev/null");
    }
    expect(read(system(target, "serial-getty@.service.d", "autologin.conf"))).toContain(
      "--autologin root",
    );
    expect(readdirSync(system(target, "getty.target.wants"))).toEqual([
      "serial-getty@ttyS0.service",
    ]);
  });

  it("starts the shell and the health check in both", () => {
    for (const variant of ["dev", "release"]) {
      const target = build(variant);
      const wanted = readdirSync(system(target, "multi-user.target.wants")).sort();
      expect(wanted).toEqual([
        "forge-data.service",
        "forge-mark-good.path",
        "forge-shell.service",
        "seatd.service",
      ]);
      expect(readdirSync(system(target, "timers.target.wants"))).toEqual([
        "forge-boot-watchdog.timer",
      ]);
      expect(read(system(target, "forge-boot-watchdog.timer"))).toContain("OnBootSec=180s");
      expect(existsSync(path.join(target, "etc", "forge", "broken"))).toBe(false);
    }
  });

  it("leaves no print server or network listener from CUPS", () => {
    for (const variant of ["dev", "release"]) {
      const target = build(variant);
      const left = filesUnder(path.join(target, "usr")).filter((file) => /cups/.test(file));
      expect(left).toEqual([]);
    }
  });

  it("only a --broken test build carries the broken flag", () => {
    const target = build("dev", { FORGE_BROKEN: "1" });
    expect(existsSync(path.join(target, "etc", "forge", "broken"))).toBe(true);
  });

  it("refuses an unknown variant", () => {
    expect(() => build("debug")).toThrow();
  });
});
