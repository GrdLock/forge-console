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
import { SYSTEMS } from "../emulator/src/index.ts";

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

/** The image's users: name -> the fields of its line in users.table. */
function users(): Map<
  string,
  { uid: number; group: string; password: string; shell: string; groups: string[] }
> {
  const out = new Map();
  for (const line of read(board, "users.table").split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    // name uid group gid password home shell groups comment
    const [name, uid, group, , password, , shell, groups] = line.split(/\s+/);
    out.set(name, {
      uid: Number(uid),
      group,
      password,
      shell,
      groups: groups === "-" ? [] : (groups ?? "").split(",").sort(),
    });
  }
  return out;
}

describe("the image's users", () => {
  it("are one per mode, one for the AI service and one for the recovery screen, and nothing else", () => {
    expect([...users().keys()].sort()).toEqual([
      "forge-adult",
      "forge-ai",
      "forge-kid",
      "forge-recovery",
    ]);
  });

  it("cannot log in and are in no admin group", () => {
    for (const [name, user] of users()) {
      expect(user.group, name).toBe(name);
      expect(user.uid, name).toBeGreaterThanOrEqual(1000);
      expect(user.password, name).toBe("*");
      expect(user.shell, name).toBe("/bin/false");
      for (const group of user.groups)
        expect(["audio", "input", "seat", "video", "forge-kid"], name).toContain(group);
    }
  });

  it("let the adult's user into the kid's files, and never the other way round", () => {
    const all = users();
    expect(all.get("forge-adult")?.groups).toEqual([
      "audio",
      "forge-kid",
      "input",
      "seat",
      "video",
    ]);
    expect(all.get("forge-kid")?.groups).toEqual(["audio", "input", "seat", "video"]);
    // The AI service needs no screen, sound or buttons, and nobody's files.
    expect(all.get("forge-ai")?.groups).toEqual([]);
    // The recovery screen needs a screen and buttons, and nobody's files.
    expect(all.get("forge-recovery")?.groups).toEqual(["audio", "input", "seat", "video"]);
  });
});

describe("the app sessions", () => {
  const unit = read(units, "forge-shell@.service");
  const dropIn = (mode: string) => read(units, `forge-shell@${mode}.service.d`, "paths.conf");

  it("run as the mode's own user, never root", () => {
    expect(unitValues(unit, "User")).toEqual(["forge-%i"]);
    expect(unitValues(unit, "Group")).toEqual(["forge-%i"]);
  });

  it("cannot gain privileges", () => {
    expect(unitValues(unit, "NoNewPrivileges")).toEqual(["yes"]);
    expect(unitValues(unit, "CapabilityBoundingSet")).toEqual([""]);
    expect(unitValues(unit, "AmbientCapabilities")).toEqual([""]);
    expect(unitValues(unit, "RestrictSUIDSGID")).toEqual(["yes"]);
  });

  it("have no network", () => {
    expect(unitValues(unit, "PrivateNetwork")).toEqual(["yes"]);
  });

  it("can write only to their own data", () => {
    expect(unitValues(unit, "ProtectSystem")).toEqual(["strict"]);
    expect(unitValues(unit, "ReadWritePaths")).toEqual(["/data/forge/%i"]);
    expect(unitValues(unit, "UMask")).toEqual(["0077"]);
  });

  it("leave /proc whole, or RetroArch's sandbox could not be made", () => {
    // bubblewrap mounts its own /proc; the kernel refuses when the session's is partly covered.
    const all = unit + dropIn("adult") + dropIn("kid");
    for (const key of [
      "ProtectKernelTunables",
      "ProtectKernelLogs",
      "ProtectHostname",
      "ProtectProc",
      "ProcSubset",
      "RestrictNamespaces",
    ])
      expect(unitValues(all, key), key).toEqual([]);
  });

  it("get a network namespace with a loopback and nothing else", () => {
    expect(read(board, "rootfs-overlay", "etc", "sysctl.d", "50-forge.conf")).toMatch(
      /^net\.core\.fb_tunnels_only_for_init_net = 1$/m,
    );
  });

  it("reach the guard and the AI service only through their own sockets", () => {
    const env = unitValues(unit, "Environment");
    expect(env).toContain("FORGE_GUARD_SOCKET=/run/forge-guard/%i.sock");
    expect(env).toContain("FORGE_AI_SOCKET=/run/forge-ai/%i.sock");
    expect(unitValues(unit, "Requires")[0]).toContain("forge-guard-%i.socket");
  });

  it("differ only in which folders they see, and the kid's sees less", () => {
    for (const mode of ["adult", "kid"]) {
      const keys = dropIn(mode)
        .split(/\r?\n/)
        .filter((line) => line.includes("=") && !line.startsWith("#"))
        .map((line) => line.split("=")[0]);
      // A drop-in could undo any line of the unit. These two keys can't make it weaker.
      for (const key of keys) expect(["ReadWritePaths", "InaccessiblePaths"], mode).toContain(key);
    }
    expect(unitValues(dropIn("kid"), "ReadWritePaths")).toEqual([]);
    const hidden = unitValues(dropIn("kid"), "InaccessiblePaths").join(" ");
    for (const folder of ["/data/forge/adult", "/data/forge/guard", "/data/forge/roms"])
      expect(hidden).toContain(folder);
    expect(unitValues(dropIn("adult"), "ReadWritePaths")).toEqual([
      "/data/forge/kid /data/forge/roms /data/forge/bios",
    ]);
    expect(read(board, "rootfs-overlay", "etc", "forge", "session-kid.env")).toMatch(
      /^FORGE_ROMS=\/data\/forge\/kid-roms$/m,
    );
  });

  it("do not turn off Chromium's sandbox", () => {
    const everything =
      unit +
      dropIn("adult") +
      dropIn("kid") +
      read(board, "post-build.sh") +
      read(board, "rootfs-overlay", "etc", "forge", "shell.env");
    expect(everything).not.toMatch(
      /--no-sandbox|--disable-setuid-sandbox|ELECTRON_DISABLE_SANDBOX/,
    );
  });
});

describe("the guard (root helper)", () => {
  const unit = read(units, "forge-guard.service");

  it("is root with two capabilities and nothing else", () => {
    expect(unitValues(unit, "User")).toEqual([]);
    expect(unitValues(unit, "CapabilityBoundingSet")).toEqual(["CAP_DAC_READ_SEARCH CAP_FOWNER"]);
    expect(unitValues(unit, "AmbientCapabilities")).toEqual([""]);
    expect(unitValues(unit, "NoNewPrivileges")).toEqual(["yes"]);
  });

  it("has no network and no devices", () => {
    expect(unitValues(unit, "PrivateNetwork")).toEqual(["yes"]);
    expect(unitValues(unit, "RestrictAddressFamilies")).toEqual(["AF_UNIX"]);
    expect(unitValues(unit, "PrivateDevices")).toEqual(["yes"]);
  });

  it("writes only its own folder and the two ROM folders, never a session's", () => {
    expect(unitValues(unit, "ProtectSystem")).toEqual(["strict"]);
    // One mount for its own folder and the two ROM folders (hard links can't cross mounts).
    expect(unitValues(unit, "ReadWritePaths")).toEqual(["/data/forge"]);
    expect(unitValues(unit, "ReadOnlyPaths")).toEqual(["/data/forge/adult /data/forge/kid"]);
    // Root without these could write anywhere on the data partition whatever the file modes.
    expect(unitValues(unit, "CapabilityBoundingSet")[0]).not.toMatch(
      /DAC_OVERRIDE|SYS_ADMIN|CHOWN/,
    );
    expect(unitValues(unit, "UMask")).toEqual(["0077"]);
  });

  it("is plain Node, not an Electron app", () => {
    expect(unitValues(unit, "ExecStart")).toEqual([
      "/opt/forge/electron/electron /opt/forge/app/guard.mjs",
    ]);
    expect(unitValues(unit, "Environment")).toContain("ELECTRON_RUN_AS_NODE=1");
  });
});

describe("the AI service", () => {
  const unit = read(units, "forge-ai.service");

  it("is its own user with no privileges and none of the data", () => {
    expect(unitValues(unit, "User")).toEqual(["forge-ai"]);
    expect(unitValues(unit, "CapabilityBoundingSet")).toEqual([""]);
    expect(unitValues(unit, "NoNewPrivileges")).toEqual(["yes"]);
    expect(unitValues(unit, "ProtectSystem")).toEqual(["strict"]);
    expect(unitValues(unit, "ReadWritePaths")).toEqual([]);
    expect(unitValues(unit, "InaccessiblePaths")).toEqual(["/data", "-/run/forge-card"]);
  });

  it("is the only Forge service that keeps the network", () => {
    const services = readdirSync(units).filter((f) => /^forge-.*\.service$/.test(f));
    const longRunning = services.filter((f) => !/Type=oneshot/.test(read(units, f)));
    expect(longRunning.sort()).toEqual([
      "forge-ai.service",
      "forge-guard.service",
      "forge-recovery-helper.service",
      "forge-recovery-screen.service",
      "forge-shell@.service",
    ]);
    // no network: a namespace of its own, or (the recovery helper, whose mounts must be the
    // system's) no IP sockets at all
    const networked = longRunning.filter((f) => {
      const text = read(units, f);
      if (unitValues(text, "PrivateNetwork")[0] === "yes") return false;
      return unitValues(text, "RestrictAddressFamilies")[0] !== "AF_UNIX AF_NETLINK";
    });
    expect(networked).toEqual(["forge-ai.service"]);
  });

  it("gets the keys from the guard on its own socket", () => {
    expect(unitValues(unit, "Environment")).toContain(
      "FORGE_GUARD_SOCKET=/run/forge-guard/ai.sock",
    );
  });

  // Session 19: the home PC is found by one UDP broadcast from an ephemeral port and reached over
  // an outgoing TLS connection. The device still accepts nothing, so the code the AI service is
  // built from never listens, never makes a server, and binds only port 0.
  it("listens on nothing, even to find a home PC", () => {
    const roots = ["ai-service/src", "home-link/src"].map((d) => path.resolve(d));
    const files = [...roots.flatMap(filesUnder), path.resolve("device", "helper", "ai.ts")].filter(
      (f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f) && !/[\\/]testing[\\/]/.test(f),
    );
    const found: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const [i, line] of text.split(/\r?\n/).entries()) {
        const where = `${path.relative(process.cwd(), f)}:${i + 1}`;
        if (/\.listen\(/.test(line)) found.push(`${where} listen`);
        if (/\b(?:net|http|https|tls|http2)\.createServer\(|createSecureServer\(/.test(line))
          found.push(`${where} server`);
        const bind = /\.bind\(\s*([^,)]*)/.exec(line);
        if (bind && /socket/i.test(line) && bind[1]?.trim() !== "0") found.push(`${where} bind`);
      }
    }
    expect(found).toEqual([]);
    // the discovery socket really is bound to port 0 (an ephemeral port, like a DNS lookup)
    expect(read("home-link", "src", "client.ts")).toMatch(/socket\.bind\(0,/);
  });
});

describe("the sockets", () => {
  const sockets = [
    {
      file: "forge-guard-adult.socket",
      path: "/run/forge-guard/adult.sock",
      user: "forge-adult",
      name: "adult",
      service: "forge-guard.service",
    },
    {
      file: "forge-guard-kid.socket",
      path: "/run/forge-guard/kid.sock",
      user: "forge-kid",
      name: "kid",
      service: "forge-guard.service",
    },
    {
      file: "forge-guard-ai.socket",
      path: "/run/forge-guard/ai.sock",
      user: "forge-ai",
      name: "ai",
      service: "forge-guard.service",
    },
    {
      file: "forge-ai-adult.socket",
      path: "/run/forge-ai/adult.sock",
      user: "forge-adult",
      name: "adult",
      service: "forge-ai.service",
    },
    {
      file: "forge-ai-kid.socket",
      path: "/run/forge-ai/kid.sock",
      user: "forge-kid",
      name: "kid",
      service: "forge-ai.service",
    },
    {
      file: "forge-recovery.socket",
      path: "/run/forge-recovery/ui.sock",
      user: "forge-recovery",
      name: "screen",
      service: "forge-recovery-helper.service",
    },
  ];

  it("are exactly these six", () => {
    expect(
      readdirSync(units)
        .filter((f) => f.endsWith(".socket"))
        .sort(),
    ).toEqual(sockets.map((s) => s.file).sort());
  });

  it.each(sockets)("$file belongs to $user alone and names its caller", (socket) => {
    const unit = read(units, socket.file);
    expect(unitValues(unit, "ListenStream")).toEqual([socket.path]);
    expect(unitValues(unit, "SocketUser")).toEqual([socket.user]);
    expect(unitValues(unit, "SocketGroup")).toEqual([socket.user]);
    expect(unitValues(unit, "SocketMode")).toEqual(["0600"]);
    expect(unitValues(unit, "FileDescriptorName")).toEqual([socket.name]);
    expect(unitValues(unit, "Service")).toEqual([socket.service]);
  });
});

describe("the data partition", () => {
  const prepare = read(board, "rootfs-overlay", "usr", "libexec", "forge", "prepare-data");
  const line = (folder: string) =>
    prepare
      .replace(/\\\r?\n\s*/g, "")
      .split(/\r?\n/)
      .find((l) => l.startsWith("install ") && l.split(/\s+/).includes(folder));

  it("keeps root's records to root", () => {
    expect(line("/data/forge/guard")).toMatch(/^install -d -m 0700 -o root -g root /);
  });

  it("keeps the adult's games and ROMs to the adult's user", () => {
    for (const folder of ["/data/forge/adult", "/data/forge/adult/store", "/data/forge/roms"])
      expect(line(folder), folder).toMatch(/^install -d -m 0700 -o forge-adult -g forge-adult /);
  });

  it("shares the kid's games with the adult's user through the kid's group only", () => {
    expect(line("/data/forge/kid")).toMatch(/^install -d -m 0750 -o forge-kid -g forge-kid /);
    expect(line("/data/forge/kid/store")).toMatch(/^install -d -m 2770 -o forge-kid -g forge-kid /);
  });

  it("lets the kid's user read the approved-ROM folder and only root write it", () => {
    expect(line("/data/forge/kid-roms")).toMatch(/^install -d -m 0750 -o root -g forge-kid /);
  });

  it("opens nothing to everyone but the way in and the BIOS folder", () => {
    const open = prepare
      .replace(/\\\r?\n\s*/g, "")
      .split(/\r?\n/)
      .filter((l) => l.startsWith("install ") && /-m 0?[0-7]*[1-7]\b/.test(l.split(" -o ")[0]!));
    expect(open.map((l) => l.split(/\s+/).slice(8).join(" "))).toEqual([
      "/data/forge",
      "/data/forge/bios",
    ]);
  });
});

describe("retro games in the image", () => {
  const packages = path.join(os, "package");
  const config = read(os, "configs", "forge_common.config");
  const cores = readdirSync(packages).filter((name) => name.startsWith("forge-libretro-"));

  it("builds RetroArch with no networking code", () => {
    const mk = read(packages, "forge-retroarch", "forge-retroarch.mk");
    expect(mk).toMatch(/^FORGE_RETROARCH_CONF_OPTS = --disable-networking$/m);
    expect(mk).not.toMatch(
      /--enable-(networking|netplay\w*|command|cheevos|discord|translate|ssl|online_updater|update_\w+)/,
    );
    // Only the program is installed: no global configuration that could say otherwise.
    expect(mk).toContain("$(@D)/retroarch $(TARGET_DIR)/usr/bin/retroarch");
  });

  it("pins RetroArch by version and sha256", () => {
    const mk = read(packages, "forge-retroarch", "forge-retroarch.mk");
    const version = /^FORGE_RETROARCH_VERSION = (\d+\.\d+\.\d+)$/m.exec(mk)?.[1];
    expect(version).toBeDefined();
    expect(read(packages, "forge-retroarch", "forge-retroarch.hash")).toMatch(
      new RegExp(`^sha256 {2}[0-9a-f]{64} {2}forge-retroarch-${version}\\.tar\\.gz$`, "m"),
    );
  });

  it("pins every emulator core by commit and sha256", () => {
    expect(cores.length).toBeGreaterThan(0);
    for (const name of cores) {
      const mk = read(packages, name, `${name}.mk`);
      const commit = /_VERSION = ([0-9a-f]{40})$/m.exec(mk)?.[1];
      expect(commit, name).toBeDefined();
      expect(read(packages, name, `${name}.hash`), name).toMatch(
        new RegExp(`^sha256 {2}[0-9a-f]{64} {2}${name}-${commit}\\.tar\\.gz$`, "m"),
      );
      expect(mk, name).toMatch(/_SITE = \$\(call github,libretro,/);
    }
  });

  it("installs only cores for systems Forge knows", () => {
    const known = SYSTEMS.map((system) => `${system.core}.so`);
    for (const name of cores) {
      const mk = read(packages, name, `${name}.mk`);
      const installed = /FORGE_LIBRETRO_INSTALL,(?:.*\/)?([a-z0-9_]+_libretro\.so)\)/.exec(mk)?.[1];
      expect(known, name).toContain(installed);
    }
  });

  it("has every package in the build and in the menu", () => {
    const menu = read(os, "Config.in");
    for (const name of ["forge-retroarch", ...cores]) {
      const symbol = `BR2_PACKAGE_${name.toUpperCase().replaceAll("-", "_")}`;
      expect(config, name).toMatch(new RegExp(`^${symbol}=y$`, "m"));
      expect(menu, name).toContain(`/package/${name}/Config.in`);
      expect(read(packages, name, "Config.in"), name).toContain(`config ${symbol}\n`);
    }
  });

  it("has the sandbox tool, as an ordinary program", () => {
    expect(config).toMatch(/^BR2_PACKAGE_BUBBLEWRAP=y$/m);
    expect(config).toMatch(/^BR2_ROOTFS_DEVICE_TABLE=".*board\/forge\/device-table\.txt"$/m);
    expect(read(board, "device-table.txt")).toMatch(/^\/usr\/bin\/bwrap\tf\t755\t0\t0\t/m);
  });

  it("gives no program more rights than the user who starts it", () => {
    // Every line of Forge's own table of file modes: no setuid, setgid or sticky bit.
    const lines = read(board, "device-table.txt")
      .split(/\r?\n/)
      .filter((line) => line.startsWith("/"));
    expect(lines.map((line) => line.split("\t")[0])).toEqual([
      "/bin/busybox",
      "/usr/libexec/dbus-daemon-launch-helper",
      "/usr/bin/bwrap",
    ]);
    for (const line of lines) expect(line.split("\t")[2], line).toMatch(/^7[05][05]$/);
  });
});

describe("updates", () => {
  it("accepts only signed verity bundles", () => {
    const conf = read(board, "rauc", "system.conf.in");
    expect(unitValues(conf, "bundle-formats")).toEqual(["verity"]);
    expect(conf).toMatch(/^\[keyring\]\r?\npath=\/etc\/rauc\/keyring\.pem$/m);
  });

  it("marks a system good only once the shell is up", () => {
    // Either session's app. Spelled out: a wildcard folder is not watched reliably.
    const watch = read(units, "forge-mark-good.path");
    expect(unitValues(watch, "PathExists")).toEqual([
      "/run/forge-adult/ready",
      "/run/forge-kid/ready",
    ]);
    expect(unitValues(watch, "PathExistsGlob")).toEqual([]);
    expect(unitValues(read(units, "forge-shell@.service"), "Environment")).toContain(
      "FORGE_READY_FILE=/run/forge-%i/ready",
    );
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
    const shell = read(units, "forge-shell@.service");
    expect(unitValues(shell, "OnFailure")).toEqual(["forge-boot-failed@%i.service"]);
    expect(unitValues(read(units, "forge-boot-failed@.service"), "ExecStart")).toEqual([
      "/usr/libexec/forge/boot-failed crashed %i",
    ]);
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
    writeFileSync(
      path.join(target, "etc", "shadow"),
      "root::19000:0:99999:7:::\nforge-adult:*:::::::\n",
    );
    // What the app package would have put there.
    mkdirSync(path.join(target, "opt", "forge", "app"), { recursive: true });
    for (const file of ["main.mjs", "guard.mjs", "ai.mjs", "guardctl.mjs"])
      writeFileSync(path.join(target, "opt", "forge", "app", file), "");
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

  /** A throwaway signing certificate, made here and never kept. */
  function signer(name: string, subject: string): string {
    const dir = path.join(work, name);
    mkdirSync(dir, { recursive: true });
    execFileSync(
      "sh",
      [
        "-c",
        `MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -subj "$1" -keyout key.pem -out cert.pem 2>/dev/null`,
        "sh",
        subject,
      ],
      { cwd: dir },
    );
    return dir;
  }

  it("release: trusts its release certificate alone, and nothing the dev key signed", () => {
    const dev = signer("dev-keys", "/O=Forge/CN=Forge development update signing");
    const release = signer("release-keys", "/O=Forge/CN=Forge release update signing");
    expect(() => build("release", { FORGE_KEYS: dev })).toThrow(/development certificate/);

    const target = build("release", { FORGE_KEYS: release });
    const keyring = path.join(target, "etc", "rauc", "keyring.pem");
    expect(read(keyring)).toBe(read(release, "cert.pem"));
    // what the development key signed does not verify against that keyring, as on the device
    writeFileSync(path.join(dev, "bundle"), "an update");
    const signed = (keys: string) => () =>
      execFileSync(
        "sh",
        [
          "-c",
          'openssl cms -sign -binary -in "$1/bundle" -signer "$2/cert.pem" -inkey "$2/key.pem" -outform DER -out "$1/sig" 2>/dev/null && openssl cms -verify -binary -inform DER -in "$1/sig" -content "$1/bundle" -CAfile "$3" -purpose any -out /dev/null 2>/dev/null',
          "sh",
          dev.replaceAll("\\", "/"),
          keys.replaceAll("\\", "/"),
          keyring.replaceAll("\\", "/"),
        ],
        { stdio: "pipe" },
      );
    expect(signed(release)).not.toThrow();
    expect(signed(dev)).toThrow();
  });

  it("writes an update but starts it only on Restart, and never an older one", () => {
    const conf = read(build("dev"), "etc", "rauc", "system.conf");
    for (const line of [
      "activate-installed=false",
      "min-bundle-version=1.2.3",
      "use-bundle-signing-time=true",
    ])
      expect(conf).toContain(`\n${line}\n`);
  });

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

  it("starts the guard and the health check in both, and no session by itself", () => {
    for (const variant of ["dev", "release"]) {
      const target = build(variant);
      const wanted = readdirSync(system(target, "multi-user.target.wants")).sort();
      // The guard starts the session of the current mode; nothing else may start one.
      expect(wanted).toEqual([
        "forge-data.service",
        "forge-guard.service",
        "forge-mark-good.path",
        "seatd.service",
      ]);
      expect(readdirSync(system(target, "sockets.target.wants")).sort()).toEqual([
        "forge-ai-adult.socket",
        "forge-ai-kid.socket",
        "forge-guard-adult.socket",
        "forge-guard-ai.socket",
        "forge-guard-kid.socket",
      ]);
      expect(readdirSync(system(target, "timers.target.wants"))).toEqual([
        "forge-boot-watchdog.timer",
      ]);
      expect(read(system(target, "forge-boot-watchdog.timer"))).toContain("OnBootSec=180s");
      expect(existsSync(path.join(target, "etc", "forge", "broken"))).toBe(false);
    }
  });

  it("carries the socket test tool only in a dev image", () => {
    const app = (target: string) => readdirSync(path.join(target, "opt", "forge", "app")).sort();
    expect(app(build("dev"))).toEqual(["ai.mjs", "guard.mjs", "guardctl.mjs", "main.mjs"]);
    expect(app(build("release"))).toEqual(["ai.mjs", "guard.mjs", "main.mjs"]);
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

describe("the game test hook stays out of release images (test 55)", () => {
  it("drops the test preload from a release variant's copy of the app", () => {
    const build = read(os, "scripts", "build.sh");
    expect(build).toMatch(
      /\[ "\$variant" = release \] && rm -f "\$SRC_DIR\/app\/game-test-preload\.cjs"/,
    );
  });
  it("lets the device build leave the preload out with --release", () => {
    const script = readFileSync(path.resolve("device", "scripts", "build.ts"), "utf8");
    expect(script).toMatch(/process\.argv\.includes\("--release"\)/);
    expect(script).toMatch(/release\s*\?\s*\{\}\s*:\s*\{ "game-test-preload"/);
  });
  it("is only ever picked by shell main through testHookAllowed", () => {
    for (const file of ["device/electron/main.ts", "simulator/electron/main.ts"]) {
      const text = readFileSync(path.resolve(file), "utf8");
      expect(text, file).toMatch(/testHookAllowed\(\{[^}]*mode: shell\.mode\(\)/s);
      expect(text, file).toMatch(/preload: testHook \? testPreload/);
    }
  });
});

describe("the microSD card (session 20)", () => {
  const overlay = path.join(board, "rootfs-overlay");
  const rules = read(overlay, "etc", "udev", "rules.d", "80-forge-card.rules")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"));
  const mount = read(overlay, "usr", "libexec", "forge", "card-mount");

  it("is mounted only for SD cards with FAT or exFAT on them, never the Forge boot partition", () => {
    expect(rules).toHaveLength(1);
    for (const part of [
      'ATTRS{type}=="SD"',
      'ENV{ID_FS_TYPE}=="vfat|exfat"',
      'ENV{ID_FS_LABEL}!="FORGEBOOT"',
      'ENV{SYSTEMD_WANTS}+="forge-card@%k.service"',
    ])
      expect(rules[0]).toContain(part);
    expect(mount).toMatch(/grep -q "\^\$disk" \/proc\/mounts && exit 0/);
  });

  it("is read-only, runs nothing, and is the adult's user's alone", () => {
    for (const option of ["ro", "noexec", "nosuid", "nodev", "dmask=0077", "fmask=0177"])
      expect(mount).toMatch(new RegExp(`[",]${option}[,"]`));
    expect(mount).toContain("uid=$(id -u forge-adult)");
    expect(mount).toContain('exec mount -t "$type"');
  });

  it("is out of the kid's session's sight, and the AI service's", () => {
    const kid = read(units, "forge-shell@kid.service.d", "paths.conf");
    expect(unitValues(kid, "InaccessiblePaths")[0]!.split(" ")).toContain("-/run/forge-card");
    expect(unitValues(read(units, "forge-ai.service"), "InaccessiblePaths")).toContain(
      "-/run/forge-card",
    );
  });

  it("has its drivers in the kernel", () => {
    const fragment = read(board, "linux.fragment");
    for (const option of ["MMC", "MMC_BLOCK", "MMC_SDHCI_PCI", "VFAT_FS", "EXFAT_FS"])
      expect(fragment).toMatch(new RegExp(`^CONFIG_${option}=y`, "m"));
  });
});

describe("updating in the image (session 21)", () => {
  const unit = (name: string) => read(units, name);

  it("installs and restarts from fixed units only the guard starts, with no network", () => {
    for (const [name, word] of [
      ["forge-update-install.service", "install"],
      ["forge-update-restart.service", "restart"],
    ] as const) {
      const text = unit(name);
      expect(unitValues(text, "ExecStart")).toEqual([
        `/opt/forge/electron/electron /opt/forge/app/update.mjs ${word}`,
      ]);
      expect(unitValues(text, "PrivateNetwork")).toEqual(["yes"]);
      expect(unitValues(text, "NoNewPrivileges")).toEqual(["yes"]);
      // no user can start it: nothing enables it and no socket or path leads to it
      expect(text).not.toContain("[Install]");
      expect(read(board, "post-build.sh")).not.toContain(name);
    }
    expect(unitValues(unit("forge-update-install.service"), "ExecStopPost")).toEqual([
      "/opt/forge/electron/electron /opt/forge/app/update.mjs settle",
    ]);
  });

  it("gives RAUC no service anyone could call", () => {
    const config = read(os, "configs", "forge_common.config");
    expect(config).not.toMatch(/^BR2_PACKAGE_RAUC_DBUS=y$/m);
  });

  it("keeps the update folder root's, and out of the kid's sight", () => {
    const data = read(board, "rootfs-overlay", "usr", "libexec", "forge", "prepare-data");
    expect(data).toContain("install -d -m 0700 -o root -g root /data/forge/update");
    expect(unit("forge-shell@kid.service.d/paths.conf")).toContain("-/data/forge/update");
  });

  it("builds a release only with a release key, and only numbered versions", () => {
    const script = read(os, "scripts", "build.sh");
    expect(script).toContain("a release build needs --keys");
    expect(script).toContain("a release build refuses the development key");
    expect(script).toContain("version must be MAJOR.MINOR.PATCH");
    expect(read(os, "VERSION").trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("recovery and factory reset (session 22)", () => {
  it("never waits for Electron's ready at the top of an app file main.mjs imports", () => {
    // main.mjs awaits the import, and Electron fires ready only once main.mjs has loaded
    for (const file of ["main.ts", "recovery-main.ts"]) {
      const text = read("device", "electron", file);
      expect(text, file).not.toMatch(/^await app\.whenReady\(\)/m);
      expect(text, file).toMatch(/^void main\(\)/m);
    }
  });

  const unit = (name: string) => read(units, name);
  const genimage = (target: string) => read(board, `genimage-${target}.cfg`);

  it("keeps the factory system on its own partition, which RAUC never writes", () => {
    for (const target of ["aarch64", "x86_64"]) {
      const text = genimage(target);
      const order = [...text.matchAll(/^\s*partition (\w+)/gm)].map((m) => m[1]);
      expect(order, target).toEqual(["boot", "rootfs_a", "rootfs_b", "recovery", "data"]);
      expect(text).toMatch(/partition recovery \{[^}]*image = "rootfs\.squashfs"/);
    }
    const rauc = read(board, "rauc", "system.conf.in");
    expect(rauc).not.toContain("recovery");
    expect([...rauc.matchAll(/^\[slot\./gm)]).toHaveLength(2);
    expect(read(os, "configs", "forge_common.config")).toMatch(/^BR2_TARGET_ROOTFS_SQUASHFS=y$/m);
  });

  it("starts recovery when asked, when the buttons are held or when no slot is left, never a loop", () => {
    const uboot = read(board, "boot.cmd");
    expect(uboot).toContain("FORGE_RECOVERY");
    expect(uboot).toContain("forge-held-select-l-r");
    expect(uboot).toContain("setenv forge_why failed");
    expect(uboot).toContain("forge.recovery=${forge_why}");
    // if recovery itself won't load, both slots get their tries back instead of a dead end
    expect(uboot).toContain("starting over with 3 tries each");
    const grub = read(board, "grub.cfg");
    expect(grub).toContain("search --no-floppy --label FORGEKEYS");
    expect(grub).toContain("WHY=failed");
    expect(grub).toContain("forge.recovery=$WHY systemd.unit=forge-recovery.target");
    expect(grub).toMatch(/save_env A_TRY B_TRY FORGE_RECOVERY/);
    for (const text of [uboot, grub]) {
      expect(text).toContain("rauc.external");
      expect(text).toContain("root=PARTLABEL=recovery");
    }
  });

  it("runs none of the normal system in recovery", () => {
    for (const name of [
      "data.mount",
      "forge-data.service",
      "forge-guard.service",
      "forge-ai.service",
      "forge-mark-good.path",
      "forge-boot-watchdog.timer",
      "forge-factory-reset.service",
    ])
      expect(unitValues(unit(name), "ConditionKernelCommandLine"), name).toEqual([
        "!forge.recovery",
      ]);
    for (const name of [
      "forge-recovery.socket",
      "forge-recovery-helper.service",
      "forge-recovery-screen.service",
    ])
      expect(unitValues(unit(name), "ConditionKernelCommandLine"), name).toEqual([
        "forge.recovery",
      ]);
  });

  it("gives the recovery helper no network, and the screen nothing but its socket", () => {
    const helper = unit("forge-recovery-helper.service");
    expect(unitValues(helper, "ExecStart")).toEqual([
      "/opt/forge/electron/electron /opt/forge/app/recovery.mjs",
    ]);
    expect(unitValues(helper, "RestrictAddressFamilies")).toEqual(["AF_UNIX AF_NETLINK"]);
    expect(unitValues(helper, "NoNewPrivileges")).toEqual(["yes"]);
    const screen = unit("forge-recovery-screen.service");
    expect(unitValues(screen, "User")).toEqual(["forge-recovery"]);
    expect(unitValues(screen, "PrivateNetwork")).toEqual(["yes"]);
    expect(unitValues(screen, "CapabilityBoundingSet")).toEqual([""]);
    expect(unitValues(screen, "NoNewPrivileges")).toEqual(["yes"]);
    expect(unitValues(screen, "InaccessiblePaths")).toEqual(["-/data -/boot/efi -/run/forge-card"]);
    expect(unitValues(screen, "Environment")).toContain(
      "FORGE_RECOVERY_SOCKET=/run/forge-recovery/ui.sock",
    );
  });

  it("asks for a reset only through a fixed unit the guard starts, and erases only in recovery", () => {
    const text = unit("forge-factory-reset.service");
    expect(unitValues(text, "ExecStart")).toEqual(["/usr/libexec/forge/request-reset"]);
    expect(unitValues(text, "PrivateNetwork")).toEqual(["yes"]);
    expect(text).not.toContain("[Install]");
    expect(read(board, "post-build.sh")).not.toContain("forge-factory-reset");
    expect(read("device", "src", "guard-host.ts")).toContain(
      'RESET_UNIT = "forge-factory-reset.service"',
    );
    const request = read(board, "rootfs-overlay", "usr", "libexec", "forge", "request-reset");
    // it only leaves the request for recovery: nothing is erased from the running system
    expect(request).toContain("fw_setenv FORGE_RECOVERY reset");
    expect(request).toContain("set FORGE_RECOVERY=reset");
    expect(request).not.toMatch(/mkfs|blkdiscard|dd |wipefs/);
  });

  it("erases with discard or zeros, tools the image carries", () => {
    expect(read(board, "busybox.fragment")).toMatch(/^CONFIG_BLKDISCARD=y$/m);
    const system = read("device", "src", "recovery", "system.ts");
    expect(system).toContain('"blkdiscard"');
    expect(system).toContain('"mkfs.ext4"');
  });

  it("keeps the saved logs of failed starts scrubbed, root's, and out of the kid's sight", () => {
    const failed = read(board, "rootfs-overlay", "usr", "libexec", "forge", "boot-failed");
    expect(failed).toContain("sed -E -f /usr/share/forge/scrub-log.sed");
    expect(failed).toContain("chmod 0700");
    expect(read(board, "rootfs-overlay", "usr", "libexec", "forge", "prepare-data")).toContain(
      "install -d -m 0700 -o root -g root /data/forge/boot-log",
    );
    const kid = unit("forge-shell@kid.service.d/paths.conf");
    for (const path of ["-/data/forge/boot-log", "-/data/recovery", "-/boot/efi"])
      expect(kid).toContain(path);
  });
});

describe("Claude sign-in in the image (session 23)", () => {
  const sdk = (
    JSON.parse(
      read("ai-service", "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"),
    ) as {
      version: string;
    }
  ).version;
  const mk = read(os, "package", "forge-claude", "forge-claude.mk");
  const hashes = read(os, "package", "forge-claude", "forge-claude.hash");

  it("carries Claude Code at the SDK's version, with the lockfile's own hashes", () => {
    expect(/^FORGE_CLAUDE_VERSION = (.+)$/m.exec(mk)?.[1]).toBe(sdk);
    const lock = read("pnpm-lock.yaml");
    for (const arch of ["x64", "arm64"]) {
      const integrity = new RegExp(
        `claude-agent-sdk-linux-${arch}@${sdk.replaceAll(".", "\\.")}':\\s+resolution: \\{integrity: sha512-([^}]+)\\}`,
      ).exec(lock)?.[1];
      expect(integrity, arch).toBeDefined();
      const hex = Buffer.from(integrity!, "base64").toString("hex");
      expect(hashes).toContain(`sha512  ${hex}  claude-agent-sdk-linux-${arch}-${sdk}.tgz`);
    }
  });

  it("installs it unstripped, and only the AI service is told where it is", () => {
    expect(mk).toContain("/opt/forge/claude/claude");
    expect(read(os, "configs", "forge_common.config")).toMatch(
      /^BR2_STRIP_EXCLUDE_DIRS="[^"]*opt\/forge\/claude/m,
    );
    expect(read(os, "Config.in")).toContain("package/forge-claude/Config.in");
    const unit = read(units, "forge-ai.service");
    expect(unitValues(unit, "Environment")).toContain("FORGE_CLAUDE_CODE=/opt/forge/claude/claude");
    // the sign-in in use is in memory, the service's alone
    expect(unitValues(unit, "RuntimeDirectory")).toEqual(["forge-signin"]);
    expect(unitValues(unit, "RuntimeDirectoryMode")).toEqual(["0700"]);
  });
});
