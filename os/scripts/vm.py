#!/usr/bin/env python3
"""Runs the Forge OS image in QEMU, by hand or for the tests.

  vm.py run <target> [--fresh] [--headless]   start the VM (a window through WSLg, serial here)
  vm.py test-boot <target>                    boots, checks the shell came up, saves a screenshot
  vm.py test-update <target> <bundles-dir>    good update, bad update that rolls back, wrong key

The tests talk to the image's root console on the serial port, which only the dev variant has.
Only the Python standard library is used.
"""

import argparse
import functools
import http.server
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

HOME = Path(os.environ.get("FORGE_OS_HOME", Path.home() / "forge-os"))
OVMF_CODE = Path("/usr/share/OVMF/OVMF_CODE_4M.fd")
OVMF_VARS = Path("/usr/share/OVMF/OVMF_VARS_4M.fd")
TARGETS = ("aarch64", "x86_64")
# The handheld's screen.
SCREEN = "xres=1280,yres=720"


def images(target: str) -> Path:
    return HOME / "out" / target / "images"


def run_dir(target: str) -> Path:
    d = HOME / "run" / target
    d.mkdir(parents=True, exist_ok=True)
    return d


def has_kvm() -> bool:
    return os.access("/dev/kvm", os.R_OK | os.W_OK)


def slow(target: str) -> bool:
    """ARM64 is emulated instruction by instruction on a PC; so is x86-64 without KVM."""
    return target == "aarch64" or not has_kvm()


def qemu_command(target: str, disk: Path, headless: bool) -> list[str]:
    rd = run_dir(target)
    if target == "x86_64":
        vars_file = rd / "OVMF_VARS.fd"
        if not vars_file.exists():
            shutil.copy(OVMF_VARS, vars_file)
        cmd = ["qemu-system-x86_64", "-machine", "q35", "-m", "4096", "-smp", "4"]
        cmd += ["-enable-kvm", "-cpu", "host"] if has_kvm() else ["-cpu", "max"]
        cmd += [
            "-drive", f"if=pflash,format=raw,readonly=on,file={OVMF_CODE}",
            "-drive", f"if=pflash,format=raw,file={vars_file}",
            "-vga", "none", "-device", f"virtio-vga,{SCREEN}",
        ]  # fmt: skip
    else:
        cmd = [
            "qemu-system-aarch64", "-machine", "virt", "-cpu", "cortex-a76",
            "-accel", "tcg,thread=multi", "-m", "3072", "-smp", "4",
            "-bios", str(images(target) / "u-boot.bin"),
            "-device", f"virtio-gpu-pci,{SCREEN}",
        ]  # fmt: skip
    cmd += [
        "-drive", f"file={disk},format=raw,if=none,id=disk0",
        "-device", "virtio-blk-pci,drive=disk0",
        "-netdev", "user,id=net0", "-device", "virtio-net-pci,netdev=net0",
        "-device", "virtio-rng-pci",
        "-device", "virtio-keyboard-pci", "-device", "virtio-tablet-pci",
    ]  # fmt: skip
    if headless:
        cmd += [
            "-display", "none",
            "-serial", f"unix:{rd / 'serial.sock'},server=on,wait=off",
            "-qmp", f"unix:{rd / 'qmp.sock'},server=on,wait=off",
        ]  # fmt: skip
    else:
        cmd += ["-display", "gtk", "-serial", "mon:stdio"]
    return cmd


def working_disk(target: str, fresh: bool, name: str = "disk.img") -> Path:
    """The VM writes to its disk (boot state, /data), so it runs on a copy of the built image."""
    disk = run_dir(target) / name
    source = images(target) / f"forge-{target}.img"
    if fresh or not disk.exists():
        if not source.exists():
            sys.exit(f"no image at {source}: run os/scripts/build.sh {target} first")
        shutil.copy(source, disk)
        (run_dir(target) / "OVMF_VARS.fd").unlink(missing_ok=True)
    return disk


class Failed(Exception):
    pass


class Vm:
    """A headless VM with a root shell on its serial port and QEMU's control socket."""

    def __init__(self, target: str, disk: Path):
        self.target = target
        rd = run_dir(target)
        for sock in ("serial.sock", "qmp.sock"):
            (rd / sock).unlink(missing_ok=True)
        # One log per test, named after its disk, so a later run does not wipe the evidence.
        self.log_path = rd / f"{disk.stem}.serial.log"
        self.log = open(self.log_path, "wb")
        self.proc = subprocess.Popen(
            qemu_command(target, disk, headless=True),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=open(rd / "qemu.log", "wb"),
        )
        self.serial = self._connect(rd / "serial.sock")
        self.serial.settimeout(1.0)
        self.buf = b""
        self.watch = b""
        self.closed = True
        self.last_probe = time.monotonic()
        self.qmp_sock = self._connect(rd / "qmp.sock")
        self.qmp_file = self.qmp_sock.makefile("rwb")
        self.qmp_file.readline()  # greeting
        self.qmp("qmp_capabilities")

    def _connect(self, path: Path) -> socket.socket:
        for _ in range(100):
            if self.proc.poll() is not None:
                raise Failed(f"QEMU exited at once: see {run_dir(self.target) / 'qemu.log'}")
            try:
                s = socket.socket(socket.AF_UNIX)
                s.connect(str(path))
                return s
            except OSError:
                time.sleep(0.1)
        raise Failed(f"could not connect to {path}")

    # --- QEMU control ---------------------------------------------------------------------------
    def qmp(self, command: str, **arguments) -> dict:
        msg = {"execute": command, **({"arguments": arguments} if arguments else {})}
        self.qmp_file.write(json.dumps(msg).encode() + b"\n")
        self.qmp_file.flush()
        while True:
            reply = json.loads(self.qmp_file.readline())
            if "return" in reply or "error" in reply:
                return reply

    def screenshot(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        reply = self.qmp("screendump", filename=str(path), format="png")
        if "error" in reply:
            raise Failed(f"screenshot failed: {reply['error']}")

    def stop(self) -> None:
        try:
            self.qmp("quit")
        except Exception:
            pass
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        self.log.close()

    # --- serial console ---------------------------------------------------------------------------
    # Typing while nobody reads is not harmless: input that piles up during boot can leave the
    # emulated ARM serial port stuck for good. So the console is "closed" from power-on, and
    # again after every restart, until the login and the first prompt have been seen; and every
    # command is preceded by a single newline that must bring a prompt back.
    LOGIN = b"(automatic login)"
    PROMPT = b"# "
    RESTART = b"Restarting system"

    def _pump(self) -> None:
        try:
            data = self.serial.recv(65536)
        except socket.timeout:
            return
        if not data:
            return
        self.buf += data
        self.log.write(data)
        self.log.flush()
        self.watch = (self.watch + data)[-8192:]
        if self.RESTART in self.watch:
            self.closed = True
            self.watch = self.watch.rsplit(self.RESTART, 1)[1]
        if self.closed and self.LOGIN in self.watch:
            if self.PROMPT in self.watch.rsplit(self.LOGIN, 1)[1]:
                self.closed = False
                self.watch = b""

    def log_mark(self) -> int:
        """A place in the serial log, to count from later."""
        self.log.flush()
        return self.log.tell()

    def log_count(self, text: str, since: int) -> int:
        """How many lines on the serial port had a text since a mark.

        Lines, not occurrences: UEFI firmware shows GRUB's output on the serial port twice.
        """
        self._pump()
        self.log.flush()
        with open(self.log.name, "rb") as f:
            f.seek(since)
            return sum(1 for line in f.read().splitlines() if text.encode() in line)

    def _send(self, text: str) -> bool:
        try:
            self.serial.sendall(text.encode())
            return True
        except (TimeoutError, BlockingIOError):
            self.closed = True
            return False

    def _probe(self, wait: float) -> bool:
        """One newline; a shell that is there answers with a prompt."""
        self.buf = b""
        if not self._send("\n"):
            return False
        end = time.monotonic() + wait
        while time.monotonic() < end:
            self._pump()
            if self.PROMPT in self.buf:
                return True
        return False

    def try_sh(self, command: str, timeout: float) -> tuple[int, str] | None:
        """Runs a command in the root shell. None if no shell answered in time."""
        end = time.monotonic() + timeout
        while self.closed and time.monotonic() < end:
            self._pump()
        patience = 10 if slow(self.target) else 4
        if self.closed:
            # In case the login line was missed: one newline a minute does no harm.
            if time.monotonic() - self.last_probe < 60:
                return None
            self.last_probe = time.monotonic()
            if not self._probe(patience):
                return None
            self.closed = False
        elif not self._probe(patience):
            self.closed = True
            self.last_probe = time.monotonic()
            return None
        token = secrets.token_hex(4)
        self.buf = b""
        # The shell echoes what is typed, so the markers are split in the typed text and only
        # appear whole in the output.
        if not self._send(f"echo S_''{token}; {command}; echo E_''{token}_$?_\n"):
            return None
        pattern = re.compile(rb"S_" + token.encode() + rb"\r?\n(.*)E_" + token.encode() + rb"_(\d+)_", re.S)
        end = max(end, time.monotonic() + min(timeout, 5))
        while time.monotonic() < end:
            self._pump()
            m = pattern.search(self.buf)
            if m:
                return int(m.group(2)), m.group(1).decode(errors="replace").replace("\r", "").strip()
        self.closed = True
        self.last_probe = time.monotonic()
        return None

    def sh(self, command: str, timeout: float = 60) -> tuple[int, str]:
        result = self.try_sh(command, timeout)
        if result is None:
            raise Failed(f"no answer from the VM's shell to: {command}")
        return result

    def ok(self, command: str, timeout: float = 60) -> str:
        code, out = self.sh(command, timeout)
        if code != 0:
            raise Failed(f"'{command}' failed ({code}): {out}")
        return out

    def wait_shell(self, timeout: float) -> None:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if self.proc.poll() is not None:
                raise Failed("QEMU exited")
            if self.try_sh("true", 5) is not None:
                return
        raise Failed(f"no root shell on the serial port after {timeout:.0f}s (is this a dev image?)")

    def boot_id(self) -> str | None:
        r = self.try_sh("cat /proc/sys/kernel/random/boot_id", 5)
        return r[1] if r and r[0] == 0 else None

    def wait_until(self, what: str, check, timeout: float, every: float = 3):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            value = check()
            if value:
                return value
            time.sleep(every)
        raise Failed(f"timed out after {timeout:.0f}s waiting for {what}")

    # --- what the tests ask ---------------------------------------------------------------------
    def slot(self) -> str | None:
        r = self.try_sh("sed -n 's/.*rauc.slot=\\([AB]\\).*/\\1/p' /proc/cmdline", 5)
        return r[1] if r and r[0] == 0 and r[1] in ("A", "B") else None

    def version(self) -> str:
        return self.ok("sed -n 's/^VERSION=//p' /etc/forge-release")

    def shell_ready(self) -> bool:
        r = self.try_sh("test -e /run/forge/ready", 5)
        return r is not None and r[0] == 0

    def rauc_status(self) -> dict:
        out = self.ok("rauc status --output-format=json 2>/dev/null", 60)
        return json.loads(out[out.index("{") : out.rindex("}") + 1])

    def slot_status(self, bootname: str) -> dict:
        for entry in self.rauc_status()["slots"]:
            for info in entry.values():
                if info.get("bootname") == bootname:
                    return info
        raise Failed(f"RAUC knows no slot {bootname}")


def step(text: str) -> None:
    print(f"  {text}", flush=True)


def expect(condition: bool, text: str) -> None:
    if not condition:
        raise Failed(text)
    step(f"ok: {text}")


def boot_and_wait(vm: Vm, target: str) -> None:
    scale = 6 if slow(target) else 1
    vm.wait_shell(180 * scale)
    vm.wait_until("the Forge shell to come up", vm.shell_ready, 150 * scale)


# --- test: boots to the shell -----------------------------------------------------------------
def test_boot(target: str) -> None:
    print(f"Boot test, {target}{'' if not slow(target) else ' (emulated, slow)'}")
    vm = Vm(target, working_disk(target, fresh=True, name="test-boot.img"))
    try:
        boot_and_wait(vm, target)
        step(f"ok: shell is up, Forge {vm.version()} on slot {vm.slot()}")
        expect(vm.ok("systemctl is-active forge-shell.service") == "active", "forge-shell is active")
        users = set(vm.ok("ps -o user= -o args= | grep '[/]opt/forge/electron/' | awk '{print $1}'").split())
        expect(users == {"forge"}, f"the app runs only as user forge (found: {sorted(users)})")
        expect(vm.sh("touch /forge-write-test")[0] != 0, "the system partition is read-only")
        owner = "ls -ld %s | awk '{print $1, $3}'"
        expect(vm.ok(owner % "/data/forge") == "drwx------ forge", "/data/forge is private to forge")
        expect(vm.ok(owner % "/data/forge/store") == "drwx------ forge", "the store folder is private")
        vm.wait_until(
            "the system to be marked good",
            lambda: vm.slot_status(vm.slot() or "A").get("boot_status") == "good",
            120,
        )
        step("ok: the running system is marked good")
        # Only name lookups on the loopback address and the DHCP client (ports 68 and 546) may
        # hold a socket open.
        listening = vm.ok("netstat -ltun | awk 'NR>2 {print $1, $4}'").splitlines()
        outside = [
            entry
            for entry in listening
            if not entry.split()[-1].startswith(("127.", "::1:"))
            and not entry.endswith((":68", ":546"))
        ]
        expect(outside == [], f"nothing listens on the network (found: {outside})")
        expect(vm.sh("pidof cupsd sshd telnetd dropbear")[0] != 0, "no print or login server runs")
        failed = vm.ok("systemctl --failed --no-legend --plain | awk '{print $1}'").split()
        expect(failed == [], f"no system service failed (found: {failed})")
        time.sleep(10 if slow(target) else 3)
        shot = HOME / "out" / target / "shots" / "boot.png"
        vm.screenshot(shot)
        step(f"screenshot: {shot}")
    finally:
        vm.stop()
    print("PASS: boots to the shell")


# --- test: update and rollback ----------------------------------------------------------------
def serve(folder: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            pass

    handler = functools.partial(Quiet, directory=str(folder))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, server.server_address[1]


def fetch_and_install(vm: Vm, port: int, name: str, scale: int) -> tuple[int, str]:
    # 10.0.2.2 is the PC as seen from the VM (QEMU's user network).
    vm.wait_until("the VM's network", lambda: vm.try_sh("ip route | grep -q default", 5) == (0, ""), 90)
    vm.ok(f"wget -q -O /data/update.raucb http://10.0.2.2:{port}/{name}", 600 * scale)
    result = vm.sh("rauc install /data/update.raucb 2>&1", 900 * scale)
    vm.sh("rm -f /data/update.raucb")
    return result


def reboot(vm: Vm) -> str | None:
    before = vm.boot_id()
    vm.try_sh("systemctl reboot", 5)
    vm.closed = True
    return before


def test_update(target: str, bundles: Path) -> None:
    print(f"Update test, {target}{'' if not slow(target) else ' (emulated, slow)'}")
    info = json.loads((bundles / "versions.json").read_text())
    scale = 6 if slow(target) else 1
    server, port = serve(bundles)
    vm = Vm(target, working_disk(target, fresh=True, name="test-update.img"))
    try:
        boot_and_wait(vm, target)
        expect(vm.slot() == "A" and vm.version() == info["base"], f"starts on slot A with {info['base']}")

        print(" 1. a good update")
        code, out = fetch_and_install(vm, port, "good.raucb", scale)
        expect(code == 0, "the signed bundle installs")
        old = reboot(vm)
        vm.wait_until("the updated system", lambda: vm.boot_id() not in (None, old), 240 * scale)
        vm.wait_until("the Forge shell on the new system", vm.shell_ready, 150 * scale)
        expect(vm.slot() == "B" and vm.version() == info["good"], f"now on slot B with {info['good']}")
        vm.wait_until(
            "the new system to be marked good",
            lambda: vm.slot_status("B").get("boot_status") == "good",
            120,
        )
        step("ok: the new system is marked good")
        expect(vm.ok("ls /data/forge/store") != "", "the data partition survived the update")

        print(" 2. a bad update (its shell never starts)")
        code, out = fetch_and_install(vm, port, "broken.raucb", scale)
        expect(code == 0, "the bundle installs (it is signed; it just doesn't work)")
        mark = vm.log_mark()
        old = reboot(vm)
        # The bad system restarts by itself; the bootloader prints which slot it starts each time.
        tries = 3 if target == "aarch64" else 1

        def back_on_good() -> bool:
            now = vm.boot_id()
            return now not in (None, old) and vm.slot() == "B"

        vm.wait_until("the device to go back to the good system", back_on_good, 900 * scale, every=2)
        tried = vm.log_count("Forge: slot A", mark)
        expect(tried == tries, f"the bad system was started {tried} time(s), then given up on (expected {tries})")
        vm.wait_until("the Forge shell on the old system", vm.shell_ready, 150 * scale)
        expect(vm.version() == info["good"], f"back on {info['good']} with the shell up")
        expect(vm.slot_status("A").get("boot_status") == "bad", "the bad system is marked bad")
        expect(vm.slot_status("B").get("boot_status") == "good", "the good system is still marked good")

        print(" 3. bundles that must be refused")
        code, out = fetch_and_install(vm, port, "wrongkey.raucb", scale)
        expect(code != 0, "a bundle signed with another key is refused")
        code, out = fetch_and_install(vm, port, "garbage.raucb", scale)
        expect(code != 0, "a file that is not a bundle is refused")
        expect(vm.slot_status("B").get("boot_status") == "good", "the refused bundles changed nothing")
        expect(vm.rauc_status().get("boot_primary", "").endswith(".1"), "slot B is still the one to boot")
    finally:
        vm.stop()
        server.shutdown()
    print("PASS: update, rollback and signature check")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run")
    run.add_argument("target", choices=TARGETS)
    run.add_argument("--fresh", action="store_true", help="start again from the built image")
    run.add_argument("--headless", action="store_true", help="no window; serial and QMP on sockets")
    boot = sub.add_parser("test-boot")
    boot.add_argument("target", choices=TARGETS)
    update = sub.add_parser("test-update")
    update.add_argument("target", choices=TARGETS)
    update.add_argument("bundles", type=Path)
    args = parser.parse_args()

    try:
        if args.command == "run":
            disk = working_disk(args.target, args.fresh)
            print(f"Disk: {disk}. Leave with Ctrl-A X.", flush=True)
            sys.exit(subprocess.call(qemu_command(args.target, disk, args.headless)))
        if args.command == "test-boot":
            test_boot(args.target)
        if args.command == "test-update":
            test_update(args.target, args.bundles)
    except Failed as error:
        print(f"FAIL: {error}\n  serial logs: {run_dir(args.target)}/*.serial.log", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
