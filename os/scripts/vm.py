#!/usr/bin/env python3
"""Runs the Forge OS image in QEMU, by hand or for the tests.

  vm.py run <target> [--fresh] [--headless]   start the VM (a window through WSLg, serial here)
  vm.py test-boot <target>                    boots, checks the shell came up, saves a screenshot
  vm.py test-update <target> <bundles-dir>    good update, bad update that rolls back, wrong key
  vm.py test-wall <target>                    kid mode's wall: users, files, sockets, PIN, a retro game
  vm.py test-recovery <target> <bundles-dir>  recovery: buttons, failed slots, reinstall, a new PIN, reset

The tests talk to the image's root console on the serial port, which only the dev variant has.
Only the Python standard library is used.
"""

import argparse
import hashlib
import hmac
import functools
import http.server
import json
import os
import re
import secrets
import shlex
import shutil
import ssl
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

HOME = Path(os.environ.get("FORGE_OS_HOME", Path.home() / "forge-os"))
OVMF_CODE = Path("/usr/share/OVMF/OVMF_CODE_4M.fd")
OVMF_VARS = Path("/usr/share/OVMF/OVMF_VARS_4M.fd")
TARGETS = ("aarch64", "x86_64")
# The handheld's screen.
SCREEN = "xres=1280,yres=720"
CARD_BYTES_PER_SECOND = 8_000_000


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


def qemu_command(
    target: str, disk: Path, headless: bool, card: Path | None = None, keys: Path | None = None, discard: bool = False
) -> list[str]:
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
        "-drive", f"file={disk},format=raw,if=none,id=disk0" + (",discard=unmap" if discard else ""),
        # First to boot, so a card in the slot never becomes GRUB's first disk.
        "-device", "virtio-blk-pci,drive=disk0,bootindex=0",
        "-netdev", "user,id=net0", "-device", "virtio-net-pci,netdev=net0",
        "-device", "virtio-rng-pci",
        "-device", "virtio-keyboard-pci", "-device", "virtio-tablet-pci",
    ]  # fmt: skip
    if keys:
        # The recovery buttons' stand-in (session 22): a small disk labelled FORGEKEYS that the
        # boot scripts look at; holding the buttons is the file forge-held-select-l-r on it.
        # Read-only for the VM; the test changes it between starts. Added after the main disk,
        # so U-Boot calls it "virtio 1". It needs a boot index too: once any device has one, OVMF
        # connects only those, and GRUB would never see the disk. It has nothing to boot, so the
        # main disk still starts.
        cmd += [
            "-drive", f"file={keys},format=raw,if=none,id=keys0,readonly=on",
            "-device", "virtio-blk-pci,drive=keys0,bootindex=1",
        ]  # fmt: skip
    if card:
        # A microSD slot with a card in it, read no faster than a slow card, so it can be pulled
        # in the middle of a copy.
        cmd += [
            "-device", "sdhci-pci",
            "-drive", f"file={card},format=raw,if=none,id=sd0,throttling.bps-read={CARD_BYTES_PER_SECOND}",
            "-device", "sd-card,drive=sd0,id=sdcard",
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

    def __init__(
        self, target: str, disk: Path, card: Path | None = None, keys: Path | None = None, discard: bool = False
    ):
        self.target = target
        rd = run_dir(target)
        for sock in ("serial.sock", "qmp.sock"):
            (rd / sock).unlink(missing_ok=True)
        # One log per test, named after its disk, so a later run does not wipe the evidence.
        self.log_path = rd / f"{disk.stem}.serial.log"
        self.log = open(self.log_path, "wb")
        self.proc = subprocess.Popen(
            qemu_command(target, disk, headless=True, card=card, keys=keys, discard=discard),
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

    def pixels(self) -> tuple[int, int, bytes]:
        """The screen as it is now: width, height and RGB bytes."""
        path = run_dir(self.target) / "screen.ppm"
        reply = self.qmp("screendump", filename=str(path))
        if "error" in reply:
            raise Failed(f"screenshot failed: {reply['error']}")
        data = path.read_bytes()
        # "P6\n<width> <height>\n255\n" and then three bytes a pixel.
        magic, size, depth, rgb = data.split(b"\n", 3)
        if magic != b"P6" or depth != b"255":
            raise Failed("the screen dump is not a plain colour image")
        width, height = (int(n) for n in size.split())
        return width, height, rgb

    def key(self, name: str, hold: float = 0.1) -> None:
        """Presses one key on the VM's keyboard for `hold` seconds (QEMU key names: ret, esc, right)."""
        reply = self.qmp("send-key", keys=[{"type": "qcode", "data": name}], **{"hold-time": int(hold * 1000)})
        if "error" in reply:
            raise Failed(f"could not press {name}: {reply['error']}")
        time.sleep(hold + (1.5 if slow(self.target) else 0.5))

    def pull_card(self) -> None:
        reply = self.qmp("eject", id="sdcard", force=True)
        if "error" in reply:
            raise Failed(f"could not pull the card: {reply['error']}")

    def insert_card(self, image: Path) -> None:
        reply = self.qmp("blockdev-change-medium", id="sdcard", filename=str(image), format="raw")
        if "error" in reply:
            raise Failed(f"could not insert the card: {reply['error']}")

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
        """The app of whichever session is running has answered its launcher."""
        r = self.try_sh("test -e /run/forge-adult/ready -o -e /run/forge-kid/ready", 5)
        return r is not None and r[0] == 0

    # --- as one of the image's users ------------------------------------------------------------
    def as_user(self, user: str, command: str, timeout: float = 60) -> tuple[int, str]:
        """Runs a shell command as a Linux user, with that user's own groups and nothing more."""
        run = f"systemd-run --quiet --wait --pipe --collect -p User={user} -p Group={user} -p NoNewPrivileges=yes"
        return self.sh(f"{run} /bin/sh -c {shlex.quote(command)} 2>&1", timeout * (6 if slow(self.target) else 1))

    def ask(self, user: str, sock: str, request: dict, timeout: float = 60) -> dict:
        """One request to a Forge socket as a Linux user, with the image's test tool (guardctl)."""
        tool = "ELECTRON_RUN_AS_NODE=1 /opt/forge/electron/electron /opt/forge/app/guardctl.mjs"
        code, out = self.as_user(user, f"{tool} {sock} {shlex.quote(json.dumps(request))}", timeout)
        for line in reversed(out.splitlines()):
            if line.startswith(("{", "null")):
                try:
                    return json.loads(line) or {}
                except ValueError:
                    continue  # a kernel message printed into the middle of it
        raise Failed(f"no answer from {sock} as {user} ({code}): {out}")

    def users_of(self, want: str, skip: tuple[str, ...] = ()) -> set[str]:
        """Who runs the processes whose command line holds `want` (and none of `skip`).

        Read from /proc: `ps` cuts user names to eight letters (and the image has no `stat`).
        """
        skips = "|".join(f"*{name}*" for name in skip) or "-"
        out = self.ok(
            # A process can end between being listed and being read: the whole loop is quiet.
            "for d in /proc/[0-9]*; do c=$(tr '\\0' ' ' < $d/cmdline) || continue; "
            f'case "$c" in {skips}) ;; *{want}*) ls -ld $d ;; esac; done 2>/dev/null | awk \'{{print $3}}\' | sort -u'
        )
        return set(out.split())

    def app_users(self) -> set[str]:
        """Who the app's processes run as (the helpers use the same program and are left out)."""
        return self.users_of("/opt/forge/electron/", skip=("guard.mjs", "ai.mjs", "guardctl.mjs"))

    def interfaces(self, pid: str) -> set[str]:
        """The network interfaces a process can see."""
        out = self.ok(f"awk -F: 'NR>2 {{gsub(/ /, \"\", $1); print $1}}' /proc/{pid}/net/dev")
        return set(out.split())

    def main_pid(self, unit: str) -> str:
        return self.ok(f"systemctl show --no-pager -p MainPID --value {unit}")

    def names(self, folder: str) -> list[str]:
        """What is in a folder. (Through `cat`, or `ls` colours the names for the console.)"""
        return self.ok(f"ls -A {shlex.quote(folder)} | cat").splitlines()

    def owner(self, path: str) -> str:
        """Mode and owner of a file, as `ls` writes them: "srw------- forge-kid"."""
        return self.ok(f"ls -ld {path} | awk '{{print $1, $3}}'")

    def rauc_status(self) -> dict:
        out = self.ok("rauc status --output-format=json 2>/dev/null", 60)
        return json.loads(out[out.index("{") : out.rindex("}") + 1])

    def slot_status(self, bootname: str) -> dict:
        for entry in self.rauc_status()["slots"]:
            for info in entry.values():
                if info.get("bootname") == bootname:
                    return info
        raise Failed(f"RAUC knows no slot {bootname}")


# The data partition's folders: mode, owner and group (board/forge/.../prepare-data).
DATA_FOLDERS = {
    "/data/forge": "drwxr-xr-x root root",
    "/data/forge/guard": "drwx------ root root",
    "/data/forge/adult": "drwx------ forge-adult forge-adult",
    "/data/forge/adult/store": "drwx------ forge-adult forge-adult",
    "/data/forge/roms": "drwx------ forge-adult forge-adult",
    "/data/forge/kid": "drwxr-x--- forge-kid forge-kid",
    "/data/forge/kid/store": "drwxrws--- forge-kid forge-kid",
    "/data/forge/kid-roms": "drwxr-x--- root forge-kid",
}
GUARD = "/run/forge-guard/%s.sock"
AI = "/run/forge-ai/%s.sock"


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
        # A new device has no PIN, so it starts in adult mode.
        expect(vm.ok("systemctl is-active forge-shell@adult.service") == "active", "the adult session is active")
        expect(vm.sh("systemctl is-active forge-shell@kid.service")[1] != "active", "the kid session is not")
        users = vm.app_users()
        expect(users == {"forge-adult"}, f"the app runs only as user forge-adult (found: {sorted(users)})")
        expect(vm.ok("systemctl is-active forge-guard.service") == "active", "the guard is active")
        expect(vm.sh("touch /forge-write-test")[0] != 0, "the system partition is read-only")
        owner = "ls -ld %s | awk '{print $1, $3, $4}'"
        for folder, want in DATA_FOLDERS.items():
            expect(vm.ok(owner % folder) == want, f"{folder} is {want}")
        special = vm.ok("find / -xdev -type f \\( -perm -4000 -o -perm -2000 \\) 2>/dev/null | head -5")
        expect(special == "", f"no setuid or setgid program in the image (found: {special})")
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

        failed = vm.ok("systemctl --failed --no-pager --no-legend --plain | awk '{print $1}'").split()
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
    """By hand, as someone with the dev image's serial console would."""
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
    """Session 21: updates through the Updates screen, by keyboard, from the home PC and the card."""
    print(f"Update test, {target}{'' if not slow(target) else ' (emulated, slow)'}")
    info = json.loads((bundles / "versions.json").read_text())
    scale = 6 if slow(target) else 1
    shots = HOME / "out" / target / "shots"
    files = Path(tempfile.mkdtemp(prefix="forge-update-"))
    server, port = serve(bundles)
    helper = FakeHelper(files)
    empty, full = files / "card-empty.img", files / "card-good.img"
    make_card(target, empty, {"notes.txt": b"no update here"}, 64)
    make_card(target, full, {f"forge-{info['good']}.raucb": (bundles / "good.raucb").read_bytes()}, 512)
    vm = Vm(target, working_disk(target, fresh=True, name="test-update.img"), card=empty)
    adult = lambda request, **kw: vm.ask("forge-adult", GUARD % "adult", request, **kw)  # noqa: E731
    downloaded = "/data/forge/adult/store/updates/bundle.raucb"

    def press(*keys: str) -> None:
        for key in keys:
            vm.key(key, hold=0.1 * scale)
            time.sleep(1.5 * scale)

    def shot(name: str) -> None:
        vm.screenshot(shots / f"update-{name}.png")

    def status() -> dict:
        return adult({"type": "update.status"}).get("data", {})

    def install() -> dict:
        """Presses A on "Install" and waits for this install, not the last one, to end."""
        before = status().get("id")
        press("ret")

        def ended() -> dict | None:
            now = status()
            return now if now.get("id") != before and now.get("phase") in ("refused", "ready") else None

        return vm.wait_until("the install to end", ended, 900 * scale)

    def restart() -> str | None:
        """Presses A on "Restart now"; returns the boot it was pressed in."""
        old = vm.boot_id()
        vm.key("ret", hold=0.1 * scale)
        shot("restarting")
        vm.closed = True
        return old

    def offer(name: str | None, source: str | None = None) -> None:
        helper.files.clear()
        if name:
            helper.files[secrets.token_hex(16)] = (name, (bundles / (source or name)).read_bytes())

    def open_updates() -> None:
        time.sleep(5 * scale)
        press("m", "down", "down", "down", "ret")
        time.sleep(2 * scale)

    def get_it(label: str) -> None:
        """From the offer's "Get it" to the download being whole."""
        press("ret")
        vm.wait_until(f"{label} to be fetched", lambda: vm.try_sh(f"test -e {downloaded}", 5) == (0, ""), 600 * scale)
        time.sleep(3 * scale)

    def new_boot(old: str | None) -> None:
        vm.wait_until("the restart", lambda: vm.boot_id() not in (None, old), 240 * scale)
        vm.wait_until("the Forge shell", vm.shell_ready, 150 * scale)

    try:
        boot_and_wait(vm, target)
        expect(vm.slot() == "A" and vm.version() == info["base"], f"starts on slot A with {info['base']}")
        expect(vm.sh("grep -c '^activate-installed=false' /etc/rauc/system.conf")[1] == "1", "installing doesn't activate")
        # Something to find again afterwards: a record the guard keeps on the data partition.
        marked = adult({"type": "approvals.set", "kind": "apps", "id": "update.test", "approved": True})
        expect(marked.get("ok") is True, "the guard saved a record before the update")

        vm.wait_until("the VM's network", lambda: vm.try_sh("ip route | grep -q default", 5) == (0, ""), 90)
        expect(adult({"type": "home.arm"}).get("ok") is True, "the adult presses Pair")
        pairing = vm.ask("forge-adult", AI % "adult", {"op": "home.pair", "address": "10.0.2.2", "port": helper.port, "code": helper.code}, timeout=120)
        expect(pairing.get("ok") is True and helper.token, "and the device pairs with the PC")

        print(" 1. only the adult's socket can ask")
        for user, sock in (("forge-kid", GUARD % "kid"), ("forge-ai", GUARD % "ai")):
            for kind in ("update.status", "update.install", "update.restart"):
                expect(refused(vm.ask(user, sock, {"type": kind})), f"{user} is refused {kind}")
        expect(status() == {"running": info["base"], "phase": "none"}, "and nothing happened")
        for command in ("ls /data/forge/update", "ls /data/forge/adult/store", "systemctl start forge-update-install.service"):
            expect(vm.as_user("forge-kid", command)[0] != 0, f"forge-kid can't: {command}")

        print(" 2. bundles the screen must refuse")
        bad = (
            ("wrongkey", "unsigned", "a bundle signed with another key"),
            ("garbage", "unsigned", "a file that is not a bundle"),
            ("truncated", "unsigned", "a truncated bundle"),
            ("older", "older", "an older version, properly signed"),
        )
        for number, (name, reason, what) in enumerate(bad):
            offer(f"{name}.raucb")
            if number == 0:
                open_updates()
                shot("idle")
                press("ret")
            else:
                # "Check again", then up to the new offer's "Get it".
                press("down", "ret", "up")
            time.sleep(3 * scale)
            shot(f"found-{name}")
            get_it(what)
            expect(status().get("phase") in ("none", "refused"), "nothing is installed by fetching")
            got = install()
            expect(got.get("phase") == "refused" and got.get("reason") == reason, f"{what} is refused as {reason} ({got})")
            time.sleep(3 * scale)
            shot(f"refused-{name}")
            expect(vm.sh(f"test -e {downloaded} -o -e /data/forge/update/staged.raucb")[0] != 0, "and the file is gone")
            press("ret")
        expect(vm.slot_status("B").get("boot_status") != "bad" and vm.slot() == "A", "the refused bundles changed nothing")
        code, out = fetch_and_install(vm, port, "older.raucb", scale)
        expect(code != 0, "an older version is refused by hand too (RAUC's own rule)")

        print(" 3. a good update from the microSD card")
        offer(None)

        def card_mounted() -> bool:
            r = vm.try_sh("grep -q ' /run/forge-card/sd ' /proc/mounts", 5)
            return r is not None and r[0] == 0

        vm.pull_card()
        vm.wait_until("the empty card's mount to go", lambda: not card_mounted(), 60 * scale)
        vm.insert_card(full)
        vm.wait_until("the card to be mounted", card_mounted, 90 * scale)
        press("down", "ret", "up")
        time.sleep(3 * scale)
        shot("found-card")
        get_it("the card's update")
        shot("downloaded")
        before = status().get("id")
        press("ret")
        shot("installing")
        got = vm.wait_until("the install to end", lambda: (now := status()).get("id") != before and now.get("phase") in ("refused", "ready") and now, 900 * scale)
        expect(got.get("phase") == "ready" and got.get("to") == info["good"], f"installed, waiting for Restart ({got})")
        expect(got.get("notes") == "The update test's new version.", "with the notes from the signed manifest")
        time.sleep(3 * scale)
        shot("ready")
        expect(vm.rauc_status().get("boot_primary", "").endswith(".0"), "slot A is still the one to boot")

        print(" 3b. switching off before Restart starts the old system")
        old = reboot(vm)
        new_boot(old)
        expect(vm.slot() == "A" and vm.version() == info["base"], f"still slot A with {info['base']}")
        expect(status().get("phase") == "ready", "and the update is still waiting")
        open_updates()
        new_boot(restart())
        expect(vm.slot() == "B" and vm.version() == info["good"], f"Restart: now on slot B with {info['good']}")
        vm.wait_until("the new system to be marked good", lambda: vm.slot_status("B").get("boot_status") == "good", 120 * scale)
        expect(status().get("phase") == "updated", "the screen will say it updated")
        time.sleep(6 * scale)
        shot("updated")
        press("ret")
        kept = adult({"type": "approvals.get", "kind": "apps"})
        expect(kept.get("data", {}).get("ids") == ["update.test"], "the data partition survived the update")

        print(" 4. a bad update (its shell never starts), from the home PC")
        offer("broken.raucb")
        vm.pull_card()
        time.sleep(3 * scale)
        open_updates()
        shot("after-ok")
        # The result was read: the screen starts over.
        press("ret")
        time.sleep(3 * scale)
        get_it("the broken update")
        got = install()
        expect(got.get("phase") == "ready", f"the bundle installs (it is signed; it just doesn't work) ({got})")
        time.sleep(3 * scale)
        mark = vm.log_mark()
        old = restart()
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
        expect(status().get("phase") == "rolled-back", "the screen will say it rolled back")
        time.sleep(6 * scale)
        shot("rolled-back")
        press("ret")

        print(" 5. kid mode shows nothing of it")
        expect(adult({"type": "pin.set", "pin": PIN}).get("ok") is True, "the adult sets a PIN")
        answer = adult({"type": "mode.enterKid"})
        expect(answer.get("ok") is True, f"the adult hands the device to a child ({answer})")
        vm.wait_until("the kid session", lambda: vm.shell_ready() and vm.sh("systemctl is-active --quiet forge-shell@kid.service")[0] == 0, 240 * scale)
        time.sleep(8 * scale)
        press("m")
        time.sleep(2 * scale)
        shot("kid-menu")
        expect(refused(vm.ask("forge-kid", GUARD % "kid", {"type": "update.install"})), "the kid's socket still can't install")
    finally:
        vm.stop()
        server.shutdown()
        helper.server.shutdown()
        shutil.rmtree(files, ignore_errors=True)
    print("PASS: update from the card and the home PC, refusals, rollback")


# --- test: the wall around kid mode -------------------------------------------------------------
# Made-up values. The key only has to be recognisable when it turns up somewhere it shouldn't.
PIN = "4821"
# Stored games as the adult's session writes them (session 18: the guard reads the levels from them).
APPROVED_TEXT = "APPROVED-GAME-TEXT"
STORED_APPROVED = json.dumps({"secret": APPROVED_TEXT, "head": 0, "versions": [{}]})
LOUD_AXES = {"scary": 3, "violence": 1, "jumpScares": 3, "cartoonViolence": 1, "realisticViolence": 1, "blood": 0, "darkThemes": 2, "language": 0}
STORED_LOUD = json.dumps({"secret": "LOUD-GAME-TEXT", "head": 0, "versions": [{"kind": "package", "bundle": {"manifest": {"content": LOUD_AXES}}}]})
AGE10 = {"scary": 2, "jumpScares": 1, "cartoonViolence": 2, "realisticViolence": 1, "blood": 0, "darkThemes": 2, "language": 1}
STRICT_LEVELS = {"scary": 1, "jumpScares": 0, "cartoonViolence": 1, "realisticViolence": 0, "blood": 0, "darkThemes": 0, "language": 0}
FAKE_KEY = "sk-test-forge-wall-0123456789"
ROM_ID = "nes/Wall Test.nes"
OTHER_ROM_ID = "nes/Not Approved.nes"
# The NES palette entry the test game fills the screen with (a plain green).
GREEN = 0x2A


def test_rom(colour: int) -> bytes:
    """A tiny NES program of our own that fills the screen with one colour and stops.

    Sixty-odd bytes of 6502 code in a 16 KB program bank, with an empty picture bank: nothing
    from any real game. The emulator runs it like any cartridge.
    """
    code = bytes([
        0x78, 0xD8,              # sei, cld
        0xA2, 0x40, 0x8E, 0x17, 0x40,  # no sound interrupts
        0xA2, 0xFF, 0x9A,        # stack
        0xE8,                    # x = 0
        0x8E, 0x00, 0x20, 0x8E, 0x01, 0x20, 0x8E, 0x10, 0x40,  # screen and interrupts off
        0x2C, 0x02, 0x20,        # wait for the picture chip: two frames
        0x2C, 0x02, 0x20, 0x10, 0xFB,
        0x2C, 0x02, 0x20, 0x10, 0xFB,
        0xA9, 0x3F, 0x8D, 0x06, 0x20, 0xA9, 0x00, 0x8D, 0x06, 0x20,  # palette entry 0 ...
        0xA9, colour, 0x8D, 0x07, 0x20,                              # ... is the colour
        0xA9, 0x00, 0x8D, 0x06, 0x20, 0x8D, 0x06, 0x20, 0x8D, 0x05, 0x20, 0x8D, 0x05, 0x20,
        0xA9, 0x0A, 0x8D, 0x01, 0x20,  # background on
    ])  # fmt: skip
    loop = 0xC000 + len(code)
    code += bytes([0x4C, loop & 0xFF, loop >> 8])  # stay here
    rti = 0xC000 + len(code)
    code += bytes([0x40])
    bank = bytearray(code.ljust(0x4000, b"\xff"))
    for offset, address in ((0x3FFA, rti), (0x3FFC, 0xC000), (0x3FFE, rti)):
        bank[offset : offset + 2] = bytes([address & 0xFF, address >> 8])
    header = b"NES\x1a" + bytes([1, 1, 0, 0]) + bytes(8)
    return header + bytes(bank) + bytes(0x2000)


def mostly_green(vm: Vm) -> bool:
    """Whether the middle of the screen is the test game's green."""
    width, height, rgb = vm.pixels()
    green = 0
    points = [(width // 2 + dx, height // 2 + dy) for dx in (-120, 0, 120) for dy in (-120, 0, 120)]
    for x, y in points:
        r, g, b = rgb[(y * width + x) * 3 : (y * width + x) * 3 + 3]
        if g > 110 and g > r + 50 and g > b + 50:
            green += 1
    return green == len(points)


class FakeHelper:
    """A stand-in for Forge Home on the PC side (session 19), in Python because WSL has no Node.

    Since session 20 it also offers files to the paired handheld, as Forge Home's Send page does.

    Speaks the pairing protocol of `home-link/` (hello and confirm with PBKDF2 and HMAC proofs over
    the fingerprint of its own self-signed certificate) and answers `/v1/status` to the paired
    token. It serves no model: the test is about who can pair and what the device listens on.
    """

    NAME = "Wall PC"

    def __init__(self, folder: Path) -> None:
        self.code = "".join(secrets.choice("0123456789ABCDEFGHJKMNPQRSTVWXYZ") for _ in range(8))
        self.id = secrets.token_hex(16)
        self.token: str | None = None
        self.pending: dict[str, dict] = {}
        # What is on offer, by id, and how the handheld says each went.
        self.files: dict[str, tuple[str, bytes]] = {}
        self.done: dict[str, bool] = {}
        cert, key = folder / "helper.pem", folder / "helper.key"
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes",
             "-days", "2", "-subj", "/CN=forge-home", "-keyout", str(key), "-out", str(cert)],
            check=True, capture_output=True,
        )  # fmt: skip
        der = ssl.PEM_cert_to_DER_cert(cert.read_text())
        self.fingerprint = hashlib.sha256(der).hexdigest()
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_3
        context.load_cert_chain(cert, key)
        helper = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: object) -> None:
                pass

            def answer(self, status: int, body: dict) -> None:
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def read_body(self) -> bytes:
                if self.headers.get("transfer-encoding", "").lower() != "chunked":
                    return self.rfile.read(int(self.headers.get("content-length") or 0))
                data = b""
                while size := int(self.rfile.readline().split(b";")[0].strip() or b"0", 16):
                    data += self.rfile.read(size)
                    self.rfile.readline()
                self.rfile.readline()
                return data

            def paired(self) -> bool:
                return bool(helper.token) and self.headers.get("authorization") == f"Bearer {helper.token}"

            def do_GET(self) -> None:
                url = urllib.parse.urlsplit(self.path)
                if url.path != "/v1/status" and not url.path.startswith("/v1/files"):
                    return self.answer(404, {})
                if not self.paired():
                    return self.answer(401, {})
                if url.path == "/v1/files":
                    offered = [
                        {"id": i, "name": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                        for i, (name, data) in helper.files.items()
                    ]
                    return self.answer(200, {"v": 1, "files": offered})
                if url.path.startswith("/v1/files/"):
                    entry = helper.files.get(url.path.rsplit("/", 1)[1])
                    if not entry:
                        return self.answer(404, {})
                    query = urllib.parse.parse_qs(url.query)
                    offset, length = int(query["offset"][0]), int(query["length"][0])
                    piece = entry[1][offset : offset + length]
                    self.send_response(200)
                    self.send_header("content-type", "application/octet-stream")
                    self.send_header("content-length", str(len(piece)))
                    self.end_headers()
                    self.wfile.write(piece)
                    return None
                model = {"id": "forge/wall", "base": "wall:1b", "vision": False, "tools": True, "thinking": False, "context": 32768}
                self.answer(200, {"v": 1, "id": helper.id, "name": helper.NAME, "state": "ready", "model": model, "queue": 0})

            def do_POST(self) -> None:
                body = json.loads(self.read_body() or b"{}")
                if self.path.startswith("/v1/files/") and self.path.endswith("/done"):
                    if not self.paired():
                        return self.answer(401, {})
                    helper.done[self.path.split("/")[3]] = body.get("ok") is True
                    return self.answer(200, {})
                if self.path == "/v1/pair/hello":
                    t = {"deviceNonce": body["deviceNonce"], "helperNonce": secrets.token_hex(32)}
                    pairing = secrets.token_hex(16)
                    key = hashlib.pbkdf2_hmac("sha256", helper.code.encode(), f"{t['deviceNonce']}.{t['helperNonce']}".encode(), 300_000, 32)
                    helper.pending[pairing] = {**t, "key": key}
                    proof = helper.mac(key, "helper", t)
                    return self.answer(200, {"pairing": pairing, "helperNonce": t["helperNonce"], "helperId": helper.id, "helperName": helper.NAME, "fingerprint": helper.fingerprint, "proof": proof})
                if self.path == "/v1/pair/confirm":
                    t = helper.pending.pop(body.get("pairing", ""), None)
                    if not t or not hmac.compare_digest(helper.mac(t["key"], "device", t), str(body.get("confirm", ""))):
                        return self.answer(403, {})
                    helper.token = secrets.token_hex(32)
                    return self.answer(200, {"token": helper.token})
                self.answer(404, {})

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.socket = context.wrap_socket(self.server.socket, server_side=True)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def mac(self, key: bytes, who: str, t: dict) -> str:
        text = "\n".join(["forge-home/1", who, t["deviceNonce"], t["helperNonce"], self.id, self.fingerprint])
        return hmac.new(key, text.encode(), hashlib.sha256).hexdigest()


def listening(vm: "Vm") -> list[str]:
    """Every socket on the device's network that someone else could reach, from /proc.

    Listening TCP sockets, and UDP sockets not connected to one peer (state 07): a connected one,
    such as the resolver's while it asks a name server, takes packets from that peer alone.
    """
    tcp = vm.ok("cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk '$4 == \"0A\" {print $2}'").split()
    udp = vm.ok("cat /proc/net/udp /proc/net/udp6 2>/dev/null | awk '$1 ~ /:$/ && $4 == \"07\" {print $2}'").split()
    return sorted(set(tcp) | {f"udp {a}" for a in udp})


# A marker inside the file the PC offers: it must end up in the ROM folder and nowhere else.
HOME_MARKER = "HOME-PC-FILE-7391"


def make_card(target: str, image: Path, files: dict[str, bytes], size_mb: int, label: str = "FORGECARD") -> None:
    """A FAT card image, made with the image build's own host tools (nothing is downloaded)."""
    host = HOME / "out" / target / "host"
    mkfs = next((p for p in (host / "sbin" / "mkfs.vfat", host / "sbin" / "mkfs.fat") if p.exists()), None)
    mcopy = host / "bin" / "mcopy"
    if not mkfs or not mcopy.exists():
        raise Failed("the build's mkfs.vfat and mcopy are needed to make the card")
    # QEMU wants an SD card's size to be a power of two.
    with open(image, "wb") as f:
        f.truncate(size_mb * 1024 * 1024)
    subprocess.run([str(mkfs), "-F", "32", "-n", label, str(image)], check=True, capture_output=True)
    staged = image.with_suffix(".files")
    staged.mkdir()
    for name, data in files.items():
        (staged / name).write_bytes(data)
        subprocess.run([str(mcopy), "-i", str(image), str(staged / name), f"::{name}"], check=True, capture_output=True)
    shutil.rmtree(staged)


def test_import(vm: "Vm", target: str, files: Path, helper: FakeHelper, scale: int) -> None:
    """Session 20: games from the microSD card and the home PC, by keyboard, and nothing of it
    reaching kid mode. Runs after the second child exists, starting in kid mode."""
    shots = HOME / "out" / target / "shots"
    adult = lambda request, **kw: vm.ask("forge-adult", GUARD % "adult", request, **kw)  # noqa: E731
    kid = lambda request, **kw: vm.ask("forge-kid", GUARD % "kid", request, **kw)  # noqa: E731
    roms = "/data/forge/roms"
    staging = f"{roms}/.staging"

    def press(*keys: str) -> None:
        for key in keys:
            vm.key(key, hold=0.1 * scale)
            time.sleep(1.0 * scale)

    def there(path: str) -> bool:
        return vm.try_sh(f"test -e {shlex.quote(path)}", 5) == (0, "")

    def staged() -> list[str]:
        r = vm.try_sh(f"ls -A {staging} 2>/dev/null | cat", 5)
        return r[1].split() if r and r[1] else []

    def card_mounted() -> str:
        r = vm.try_sh("grep ' /run/forge-card/sd ' /proc/mounts", 5)
        return r[1] if r and r[0] == 0 else ""

    print(" 7. games from a microSD card")
    expect(kid({"type": "mode.enterAdult", "pin": PIN}).get("ok") is True, "back to adult mode with the PIN")
    vm.wait_until("the adult session", lambda: vm.shell_ready() and vm.sh("systemctl is-active --quiet forge-shell@adult.service")[0] == 0, 240 * scale)
    line = vm.wait_until("the card to be mounted", card_mounted, 60 * scale)
    options = line.split()[3].split(",")
    for option in ("ro", "noexec", "nosuid", "nodev", "fmask=0177", "dmask=0077"):
        expect(option in options, f"the card is mounted {option}")
    expect(vm.as_user("forge-adult", "cat '/run/forge-card/sd/Card Game.nes' >/dev/null")[0] == 0, "the adult's user can read the card")
    for user in ("forge-kid", "forge-ai"):
        expect(vm.as_user(user, "ls /run/forge-card/sd")[0] != 0, f"{user} can't look inside it")
    expect(vm.as_user("forge-adult", "touch /run/forge-card/sd/written")[0] != 0, "nothing can be written to it")

    # By the buttons alone: Start for the menu, down to Add games, A on the card, Start to add.
    time.sleep(5 * scale)
    press("m", "down", "down", "right", "ret")
    vm.screenshot(shots / "wall-import-source.png")
    press("ret")
    time.sleep(3 * scale)
    vm.screenshot(shots / "wall-import-list.png")
    press("m")
    vm.wait_until("the card's games on the device", lambda: there(f"{roms}/nes/Card Game.nes") and there(f"{roms}/nes/Again.nes"), 60 * scale)
    time.sleep(3 * scale)
    vm.screenshot(shots / "wall-import-result.png")
    expect(staged() == [], "nothing is left in staging")
    expect(vm.owner(f"'{roms}/nes/Card Game.nes'") == "-rw------- forge-adult", "an imported file is the adult's user's alone")
    for command in (f"ls {staging}", f"ls {roms}"):
        for user in ("forge-kid", "forge-ai"):
            expect(vm.as_user(user, command)[0] != 0, f"{user} can't: {command}")

    children = [c["id"] for c in adult({"type": "children.list"})["data"]["children"]]
    imported = {"nes/Card Game.nes", "nes/Again.nes"}
    for child in children:
        ids = adult({"type": "approvals.get", "kind": "roms", "childId": child})["data"]["ids"]
        expect(not imported & set(ids), f"nothing imported is approved for child {children.index(child) + 1}")

    print(" 7b. a file under a name that was approved inherits nothing")
    again = "nes/Again.nes"
    for child in children:
        expect(adult({"type": "approvals.set", "kind": "roms", "id": again, "approved": True, "childId": child}).get("ok") is True, "the adult approves it for a child")
    expect("Again.nes" in vm.names("/data/forge/kid-roms/nes"), "and it is in the kid's ROM folder")
    vm.ok(f"rm {roms}/nes/Again.nes")
    # Add more, the card again, Start: only the missing file is new.
    press("right", "ret", "ret")
    time.sleep(3 * scale)
    press("m")
    vm.wait_until("the file to come back", lambda: there(f"{roms}/nes/Again.nes"), 60 * scale)
    time.sleep(2 * scale)
    for child in children:
        ids = adult({"type": "approvals.get", "kind": "roms", "childId": child})["data"]["ids"]
        expect(again not in ids, f"imported again, it is approved for child {children.index(child) + 1} no more")
    expect("Again.nes" not in vm.names("/data/forge/kid-roms/nes"), "and it is gone from the kid's ROM folder")

    print(" 7c. the card pulled in the middle of a copy")
    vm.pull_card()
    vm.wait_until("the card's mount to go", lambda: not card_mounted(), 60 * scale)
    vm.insert_card(files / "card-big.img")
    vm.wait_until("the second card to be mounted", card_mounted, 60 * scale)
    # B to the sources (the card is noticed there), then the card and Start.
    press("esc")
    time.sleep(6 * scale)
    press("ret")
    time.sleep(3 * scale)
    press("m")
    vm.wait_until("the copy to be under way", lambda: any(n.endswith(".part") for n in staged()), 60 * scale, every=0.5)
    vm.pull_card()
    vm.wait_until("the half copy to be thrown away", lambda: staged() == [], 90 * scale)
    expect(not there(f"{roms}/psx/Long Road"), "no half file and no half set is left")
    time.sleep(3 * scale)
    vm.screenshot(shots / "wall-import-pulled.png")

    print(" 7d. files from the home PC")
    ident = secrets.token_hex(16)
    offered = test_rom(0x12) + HOME_MARKER.encode()
    helper.files[ident] = ("From The PC.nes", offered)
    before = listening(vm)
    # B twice to the menu, then down to Add games again and the second source.
    press("esc", "esc")
    press("down", "down", "right", "ret")
    time.sleep(5 * scale)
    press("right", "ret")
    time.sleep(4 * scale)
    vm.screenshot(shots / "wall-import-pc.png")
    press("m")
    vm.wait_until("the PC's file on the device", lambda: there(f"{roms}/nes/From The PC.nes"), 90 * scale)
    vm.wait_until("the PC to hear it arrived", lambda: helper.done.get(ident) is True, 60 * scale)
    step("ok: the file came over Wi-Fi and Forge Home heard it arrived")
    expect(vm.ok(f"wc -c < '{roms}/nes/From The PC.nes'").strip() == str(len(offered)), "it is whole")
    # The last digit in brackets, so the search doesn't find its own command line.
    # Regular files only: reading a pipe under /run would wait for ever.
    search = f"find /data /tmp /var /run /dev/shm -type f -exec grep -lE '{HOME_MARKER[:-1]}[{HOME_MARKER[-1]}]' {{}} + 2>/dev/null"
    found = vm.sh(search, 180)[1].splitlines()
    expect(found == [f"{roms}/nes/From The PC.nes"], f"the AI service kept no copy: the file is in the ROM folder alone (found: {found})")
    after = listening(vm)
    expect(after == before, f"the device still listens on nothing new (before {before}, after {after})")
    for op in ("home.files", "home.piece", "home.fileDone"):
        answer = vm.ask("forge-kid", AI % "kid", {"op": op, "mode": "adult", "id": ident, "offset": 0, "length": 16, "ok": True})
        expect(answer.get("ok") is False, f"the kid's AI socket is refused {op}")
    time.sleep(3 * scale)
    vm.screenshot(shots / "wall-import-pc-result.png")

    print(" 7e. kid mode sees none of it")
    expect(adult({"type": "mode.enterKid", "childId": children[1]}).get("ok") is True, "the adult hands the device back to a child")
    vm.wait_until("the kid session", lambda: vm.shell_ready() and vm.sh("systemctl is-active --quiet forge-shell@kid.service")[0] == 0, 240 * scale)
    expect(vm.names("/data/forge/kid-roms/nes") == ["Not Approved.nes"], "the kid's ROM folder holds only what was approved before")
    vm.insert_card(files / "card.img")
    vm.wait_until("the card to be mounted again", card_mounted, 60 * scale)
    app = vm.main_pid("forge-shell@kid.service")
    expect(vm.sh(f"test -e '/proc/{app}/root/run/forge-card/sd/Card Game.nes'")[0] != 0, "the kid's session doesn't even see the card")
    for command in ("ls /run/forge-card/sd", f"ls {staging}"):
        expect(vm.as_user("forge-kid", command)[0] != 0, f"forge-kid can't: {command}")
    for request in ({"type": "approvals.forget", "kind": "roms", "id": ROM_ID},):
        expect(refused(kid(request)), f"the kid's socket refuses {request['type']}")


def refused(answer: dict) -> bool:
    return answer.get("ok") is False and answer.get("code") == "forbidden"


# A stand-in for Claude Code's sign-in commands (session 23): the same two commands, no account
# and nothing sent anywhere. The tokens it writes are made up.
CLAUDE_TOKEN = "wall-claude-token"
CLAUDE_STAND_IN = """#!/bin/sh
config="$CLAUDE_CONFIG_DIR/.credentials.json"
case "$2" in
login)
  echo "Open this to sign in: https://claude.ai/oauth/authorize?test=wall"
  read -r code
  [ "$code" = "wall-good-code#state" ] || exit 1
  id=$(cat /proc/sys/kernel/random/uuid)
  end=$(( $(date +%s) + 3600 ))
  oauth='{"claudeAiOauth":{"accessToken":"TOKEN-a-%s","refreshToken":"TOKEN-r-%s","expiresAt":%s000,"scopes":["user:inference"],"subscriptionType":"max"}}'
  printf "$oauth" "$id" "$id" "$end" > "$config"
  ;;
logout) rm -f "$config" ;;
esac
""".replace("TOKEN", CLAUDE_TOKEN)


def test_claude_signin(vm: "Vm", files: Path, port: int, scale: int) -> None:
    """Session 23: an adult signs in to Claude. Claude Code's own program runs as forge-ai under
    the service's sandbox; a whole sign-in is then driven with a stand-in, and the real program is
    given the made-up sign-in to see that Anthropic's refusal is told as an ended sign-in."""
    adult = lambda request, **kw: vm.ask("forge-adult", GUARD % "adult", request, **kw)  # noqa: E731
    kid = lambda request, **kw: vm.ask("forge-kid", GUARD % "kid", request, **kw)  # noqa: E731
    ai_adult = lambda request, **kw: vm.ask("forge-adult", AI % "adult", request, **kw)  # noqa: E731
    ai_kid = lambda request, **kw: vm.ask("forge-kid", AI % "kid", request, **kw)  # noqa: E731
    program = "/opt/forge/claude/claude"
    in_use = "/run/forge-signin"
    drop = "/run/systemd/system/forge-ai.service.d"

    def state() -> str | None:
        return adult({"type": "accounts.view"}).get("data", {}).get("claude")

    def left_over() -> str:
        return vm.sh(f"find {in_use} -type f 2>/dev/null | cat")[1]

    def stored_in_the_open() -> str:
        # The last letter in brackets, so the search does not find its own command line.
        return vm.sh(f"grep -rl '{CLAUDE_TOKEN[:-1]}[{CLAUDE_TOKEN[-1]}]' /data /tmp /run/forge-signin 2>/dev/null", 180)[1]

    def stand_in(on: bool) -> None:
        if on:
            vm.ok(f"mkdir -p {drop} && printf '[Service]\\nEnvironment=FORGE_CLAUDE_CODE=/run/forge-test/claude\\n' > {drop}/test.conf")
        else:
            vm.ok(f"rm -rf {drop}")
        vm.ok("systemctl daemon-reload && systemctl restart forge-ai.service", 90 * scale)

    def sign_in(code: str = "wall-good-code#state") -> tuple[dict, dict]:
        started = ai_adult({"op": "claude.start"}, timeout=120)
        return started, ai_adult({"op": "claude.code", "code": code}, timeout=120)

    print(" 1c. a Claude sign-in (session 23)")
    expect(vm.owner(program).endswith(" root"), "Claude Code's program is part of the read-only system")
    code, out = vm.as_user("forge-ai", f"HOME=/tmp {program} --version 2>&1", 120)
    expect(code == 0 and "Claude Code" in out, f"and forge-ai can run it ({out})")

    # The real program, started by the service under its own sandbox. No code is given to it.
    before = listening(vm)
    started = ai_adult({"op": "claude.start"}, timeout=180)
    url = started.get("result", {}).get("url", "")
    expect(url.startswith("https://claude.ai/") or url.startswith("https://claude.com/"), f"the real program gives an address at Anthropic's ({urllib.parse.urlsplit(url).netloc})")
    expect(vm.users_of("--claudeai") == {"forge-ai"}, "it runs as forge-ai")
    pending = listening(vm)
    loopback = [a for a in set(pending) - set(before) if a.split()[-1].startswith(("0100007F:", "00000000000000000000000001000000:"))]
    step(f"note: while signing in, new loopback sockets: {loopback}")
    expect(sorted(set(pending) - set(before)) == sorted(loopback), f"and nothing new listens on the network (before {before}, during {pending})")
    for op in ("claude.start", "claude.code", "claude.cancel", "claude.signOut"):
        answer = ai_kid({"op": op, "code": "wall-good-code#state"})
        expect(answer.get("ok") is False and "result" not in answer, f"the kid's socket can't do {op} ({answer.get('kind')})")
    for request in ({"type": "signin.arm"}, {"type": "signin.forget"}, {"type": "signin.save", "credentials": "x"}, {"type": "signin.update", "was": "x", "next": None}):
        expect(refused(kid(request)), f"the kid's guard socket can't do {request['type']}")
    for request in ({"type": "signin.save", "credentials": "x"}, {"type": "signin.update", "was": "x", "next": None}):
        expect(refused(adult(request)), f"nor can the adult's do {request['type']}: only the AI service's")
    expect(ai_adult({"op": "claude.cancel"}).get("ok") is True, "the adult cancels")
    vm.wait_until("the program to stop", lambda: vm.users_of("--claudeai") == set(), 30 * scale)
    expect(left_over() == "", "and nothing is left of it")

    # A whole sign-in, with the stand-in.
    (files / "claude").write_text(CLAUDE_STAND_IN, newline="\n")
    vm.ok(f"mkdir -p /run/forge-test && wget -q -O /run/forge-test/claude http://10.0.2.2:{port}/claude && chmod 755 /run/forge-test/claude", 60 * scale)
    stand_in(True)
    _, answer = sign_in()
    expect(answer.get("ok") is False and state() == "none", f"a sign-in isn't kept until an adult presses Sign in ({answer.get('kind')})")
    expect(adult({"type": "signin.arm"}).get("ok") is True, "the adult presses Sign in")
    started, answer = sign_in("not-the-code")
    expect(answer.get("ok") is False and state() == "none", "a wrong code is refused")
    started, answer = sign_in()
    expect(answer.get("ok") is True and state() == "signed-in", f"the right one signs in ({answer})")
    expect(CLAUDE_TOKEN not in json.dumps([started, answer, adult({"type": "accounts.view"})]), "no answer holds the sign-in")
    expect(stored_in_the_open() == "", "it is sealed even in root's own files, and nowhere else")
    expect(left_over() == "", "and no file of it is left in the service's folder")

    # The real program with the made-up sign-in: Anthropic refuses it. (This one needs the
    # internet, which the VM has through the PC.)
    stand_in(False)
    expect(adult({"type": "accounts.setChoice", "main": "claude-subscription", "fallback": None}).get("ok") is True, "the adult picks the subscription")
    answer = ai_adult({"op": "plan", "request": "a cat game"}, timeout=400)
    expect(answer.get("ok") is False and "sign-in has ended" in json.dumps(answer), f"a refused sign-in is told as ended ({answer})")
    expect(state() == "ended", f"and the screen shows it ({state()})")
    expect(left_over() == "", "nothing is left in the service's folder")
    expect(stored_in_the_open() == "", "nor anywhere else in the open")

    stand_in(True)
    expect(adult({"type": "signin.arm"}).get("ok") is True and sign_in()[1].get("ok") is True and state() == "signed-in", "signing in again works")
    expect(ai_adult({"op": "claude.signOut"}, timeout=120).get("ok") is True, "signing out")
    expect(adult({"type": "signin.forget"}).get("ok") is True and state() == "none", "removes it")
    expect(left_over() == "" and stored_in_the_open() == "", "with nothing left behind")
    # One stays stored, for the kid-mode checks below.
    expect(adult({"type": "signin.arm"}).get("ok") is True and sign_in()[1].get("ok") is True, "the adult signs in once more, to stay")
    stand_in(False)
    vm.ok("rm -rf /run/forge-test")  # it holds the made-up token the kid search looks for
    expect(adult({"type": "accounts.setChoice", "main": "ollama", "fallback": None}).get("ok") is True, "and picks the provider it had before")


def test_wall(target: str) -> None:
    print(f"Wall test, {target}{'' if not slow(target) else ' (emulated, slow)'}")
    scale = 6 if slow(target) else 1
    shots = HOME / "out" / target / "shots"
    files = Path(tempfile.mkdtemp(prefix="forge-wall-"))
    (files / "good.nes").write_bytes(test_rom(GREEN))
    (files / "other.nes").write_bytes(test_rom(0x16))
    server, port = serve(files)
    helper = FakeHelper(files)
    long_road = 'FILE "Long Road.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n'
    make_card(target, files / "card.img", {"Card Game.nes": test_rom(0x11), "Again.nes": test_rom(0x14), "notes.txt": b"hello"}, 64)
    make_card(target, files / "card-big.img", {"Long Road.cue": long_road.encode(), "Long Road.bin": bytes(120 * 1024 * 1024)}, 256)
    vm = Vm(target, working_disk(target, fresh=True, name="test-wall.img"), card=files / "card.img")
    adult = lambda request, **kw: vm.ask("forge-adult", GUARD % "adult", request, **kw)  # noqa: E731
    kid = lambda request, **kw: vm.ask("forge-kid", GUARD % "kid", request, **kw)  # noqa: E731

    def session_up(mode: str) -> bool:
        r = vm.try_sh(f"test -e /run/forge-{mode}/ready && systemctl is-active --quiet forge-shell@{mode}.service", 5)
        return r is not None and r[0] == 0

    try:
        boot_and_wait(vm, target)

        print(" 1. adult mode: a PIN, an AI key, a game and two ROMs")
        expect(session_up("adult") and vm.app_users() == {"forge-adult"}, "a new device starts in adult mode, as forge-adult")
        for name, owner in (("adult", "forge-adult"), ("kid", "forge-kid"), ("ai", "forge-ai")):
            got = vm.owner(GUARD % name)
            expect(got == f"srw------- {owner}", f"the guard's {name} socket is {owner}'s alone ({got})")
        for name, owner in (("adult", "forge-adult"), ("kid", "forge-kid")):
            got = vm.owner(AI % name)
            expect(got == f"srw------- {owner}", f"the AI service's {name} socket is {owner}'s alone ({got})")
        expect(adult({"type": "hello"}).get("data") == {"role": "adult"}, "the guard knows the adult's session by its socket")

        expect(adult({"type": "pin.set", "pin": PIN}).get("ok") is True, "the adult sets a PIN")
        expect(adult({"type": "accounts.setKey", "provider": "openai", "key": FAKE_KEY}).get("ok") is True, "and saves an AI key")
        # A provider that is nowhere: the request below must fail without leaving the device.
        expect(adult({"type": "accounts.setOllamaHost", "host": "http://127.0.0.1:9"}).get("ok") is True, "and an Ollama address")
        expect(adult({"type": "accounts.setChoice", "main": "ollama", "fallback": None}).get("ok") is True, "and picks a provider")
        expect(adult({"type": "settings.save", "settings": {**adult({"type": "settings.get"})["data"], "kidDailyMinutes": 45}}).get("ok") is True, "and a time limit")

        # Two adult games, one approved for kids. Written the way the adult's session stores them.
        games = {"games/wall-approved": STORED_APPROVED, "games/wall-private": "PRIVATE-GAME-TEXT", "games/wall-loud": STORED_LOUD}
        store = "/data/forge/adult/store/adult.json"
        vm.ok(f"printf %s {shlex.quote(json.dumps(games))} > {store} && chown forge-adult:forge-adult {store} && chmod 600 {store}")
        expect(adult({"type": "approvals.set", "kind": "games", "id": "wall-approved", "approved": True}).get("ok") is True, "approves one of three games")
        expect(adult({"type": "approvals.set", "kind": "games", "id": "wall-loud", "approved": True}).get("ok") is True, "and a loud one (scary 3) too")

        vm.wait_until("the VM's network", lambda: vm.try_sh("ip route | grep -q default", 5) == (0, ""), 90)
        roms = "/data/forge/roms/nes"
        vm.ok(
            f"mkdir -p {roms} && wget -q -O '{roms}/Wall Test.nes' http://10.0.2.2:{port}/good.nes"
            f" && wget -q -O '{roms}/Not Approved.nes' http://10.0.2.2:{port}/other.nes"
            f" && chown -R forge-adult:forge-adult {roms} && chmod 700 {roms} && chmod 600 {roms}/*",
            120 * scale,
        )
        answer = adult({"type": "approvals.set", "kind": "roms", "id": ROM_ID, "approved": True})
        expect(answer.get("data", {}).get("ids") == [ROM_ID], "approves one of two ROMs")
        expect(vm.names("/data/forge/kid-roms/nes") == ["Wall Test.nes"], "only the approved ROM is in the kid's ROM folder")
        expect(vm.sh(f"grep -c {FAKE_KEY} /data/forge/guard/policy.json")[1] == "0", "the key is encrypted even in root's own file")

        print(" 1b. a home PC (session 19): only an adult pairs, and the device still listens on nothing")
        before = listening(vm)
        ai_adult = lambda request, **kw: vm.ask("forge-adult", AI % "adult", request, **kw)  # noqa: E731
        ai_kid = lambda request, **kw: vm.ask("forge-kid", AI % "kid", request, **kw)  # noqa: E731
        offer = {"op": "home.pair", "address": "10.0.2.2", "port": helper.port, "code": helper.code}
        answer = ai_kid(offer, timeout=120)
        expect(answer.get("ok") is False and helper.token is None, f"the kid's socket can't pair, even with the right code ({answer.get('kind')})")
        expect(ai_kid({"op": "home.discover"}).get("ok") is False, "or look for a PC")
        expect(ai_kid({"op": "home.status"}).get("ok") is False, "or read the PC's status")
        for request in ({"type": "home.view"}, {"type": "home.arm"}, {"type": "home.forget"}, {"type": "home.save", "pairing": {}}):
            expect(refused(kid(request)), f"the kid's guard socket can't do {request['type']}")
        expect(refused(adult({"type": "home.save", "pairing": {}})), "and even the adult's can't save a pairing: only the AI service's can")
        answer = ai_adult(offer, timeout=120)
        unarmed = adult({"type": "home.view"}).get("data", {}).get("paired")
        expect(answer.get("ok") is False and unarmed is None, f"an adult's pairing isn't kept until an adult presses Pair ({answer.get('kind')})")
        expect(adult({"type": "home.arm"}).get("ok") is True, "the adult presses Pair")
        answer = ai_adult(offer, timeout=120)
        paired = answer.get("result", {}).get("paired") or {}
        expect(answer.get("ok") is True and paired.get("name") == FakeHelper.NAME and helper.token, f"and the device pairs with the PC over TLS ({answer})")
        expect(helper.token not in json.dumps(answer) and "pairing" not in answer.get("result", {}), "the token stays in the AI service and the guard")
        view = adult({"type": "home.view"}).get("data", {}).get("paired") or {}
        expect(view.get("name") == FakeHelper.NAME and helper.token not in json.dumps(view), "the adult sees the PC, never its token")
        expect(vm.sh(f"grep -rl {helper.token} /data/forge 2>/dev/null")[1] == "", "the token is sealed even in root's own files")
        status = ai_adult({"op": "home.status"}, timeout=60).get("result", {})
        expect(status.get("state") == "ready", f"the AI service reaches the paired PC ({status})")
        route = json.dumps(ai_kid({"op": "make.route"}, timeout=60))
        expect(all(s not in route for s in ("10.0.2.2", FakeHelper.NAME, helper.id, "wall:1b")), f"the kid's app learns only whether the home PC can make a game ({route})")
        after = listening(vm)
        expect(after == before, f"after pairing the device listens on nothing new (before {before}, after {after})")

        test_claude_signin(vm, files, port, scale)

        expect(adult({"type": "mode.enterKid"}).get("ok") is True, "the adult switches to kid mode")
        vm.wait_until("the kid session", lambda: session_up("kid"), 240 * scale)

        print(" 2. kid mode: what the kid's user can reach")
        expect(vm.sh("systemctl is-active forge-shell@adult.service")[1] != "active", "the adult session is gone")
        expect(vm.app_users() == {"forge-kid"}, f"every app process is forge-kid (found: {sorted(vm.app_users())})")
        expect(vm.sh("test -e /run/forge-adult")[0] != 0, "nothing of the adult session is left in /run")
        expect(kid({"type": "hello"}).get("data") == {"role": "kid"}, "the guard knows the kid's session by its socket")

        unreadable = [
            "ls /data/forge/adult",
            "cat /data/forge/adult/store/adult.json",
            "ls /data/forge/guard",
            "cat /data/forge/guard/policy.json",
            "cat /data/forge/guard/secret.hex",
            "ls /data/forge/roms",
            "cat '/data/forge/roms/nes/Wall Test.nes'",
            "cat '/data/forge/roms/nes/Not Approved.nes'",
            "ls /data/rauc",
            "touch /data/forge/kid-roms/planted.nes",
            "rm -f '/data/forge/kid-roms/nes/Wall Test.nes'",
            "sh -c 'echo x >> \"/data/forge/kid-roms/nes/Wall Test.nes\"'",
        ]
        for command in unreadable:
            code, out = vm.as_user("forge-kid", command)
            expect(code != 0, f"forge-kid can't: {command}")
        code, out = vm.as_user("forge-kid", "wc -c < '/data/forge/kid-roms/nes/Wall Test.nes'")
        expect(code == 0 and out.strip() == str(len(test_rom(GREEN))), "forge-kid can read the approved ROM")
        code, out = vm.as_user("forge-kid", "ls /data/forge/kid-roms/nes | cat")
        expect(out.strip() == "Wall Test.nes", "and sees no other ROM")
        # The last letter in brackets, so the search does not find its own command line (systemd
        # keeps that in a file under /run while the command runs).
        secrets_ = " ".join(f"-e '{text[:-1]}[{text[-1]}]'" for text in (FAKE_KEY, "PRIVATE-GAME-TEXT", CLAUDE_TOKEN))
        code, out = vm.as_user("forge-kid", f"grep -rl {secrets_} /data /run /etc /opt/forge/app /tmp 2>/dev/null", 180)
        expect(out.strip() == "", "nothing forge-kid can read holds the AI key, the Claude sign-in or the adult's private game")

        for sock in (GUARD % "adult", GUARD % "ai", AI % "adult"):
            answer = vm.ask("forge-kid", sock, {"type": "hello", "op": "status"})
            expect(answer.get("code") == "no-connection", f"forge-kid can't open {sock}")
        adult_only = [
            {"type": "accounts.view"},
            {"type": "accounts.setKey", "provider": "openai", "key": "sk-kid"},
            {"type": "accounts.setChoice", "main": "openai", "fallback": None},
            {"type": "settings.get"},
            {"type": "settings.save", "settings": {"kidDailyMinutes": 600}},
            {"type": "history.list"},
            {"type": "approvals.set", "kind": "roms", "id": OTHER_ROM_ID, "approved": True},
            {"type": "approvals.set", "kind": "games", "id": "wall-private", "approved": True},
            {"type": "pin.set", "pin": "0000"},
            {"type": "pin.set", "pin": "0000", "oldPin": PIN},
            {"type": "mode.enterKid"},
            {"type": "ai.access"},
        ]
        for request in adult_only:
            expect(refused(kid(request)), f"the kid's socket refuses {request['type']}")
        expect(kid({"type": "game.approved", "id": "wall-approved"}).get("data", {}).get("game") == STORED_APPROVED, "the kid's session gets the approved adult game that fits its levels")
        expect(kid({"type": "game.approved", "id": "wall-private"}).get("data") == {"game": None}, "and not the unapproved one")
        expect(kid({"type": "game.approved", "id": "wall-loud"}).get("data") == {"game": None}, "and not an approved game past its levels")
        expect(kid({"type": "games.approved"}).get("data") == {"ids": ["wall-approved"]}, "and is told of no other")

        # Children (session 18): the kid's socket can see who can play, and nothing of the others' settings.
        pick = kid({"type": "children.pick"})
        keys_ok = all(set(c) <= {"id", "name", "colour", "current", "canPick"} for c in pick.get("data", {}).get("children", []))
        expect(pick.get("ok") is True and keys_ok, "the kid's session gets the picker: names and colours, no levels or PINs")
        for request in (
            {"type": "children.list"},
            {"type": "children.save", "child": {"name": "X", "colour": "blue", "preset": "age13", "levels": AGE10, "dailyMinutes": 600}},
            {"type": "children.remove", "id": "nobody"},
            {"type": "children.setPin", "id": "nobody", "pin": "1234"},
            {"type": "approvals.get", "kind": "games", "childId": "nobody"},
            {"type": "history.list", "childId": "nobody"},
            {"type": "mode.enterKid", "childId": "nobody"},
        ):
            expect(refused(kid(request)) or kid(request).get("ok") is False, f"the kid's socket can't do {request['type']} for a child")
        current = kid({"type": "children.current"}).get("data", {}).get("child", {})
        expect(current.get("levels") == STRICT_LEVELS, f"the kid's own levels are Strict until an adult raises them ({current.get('levels')})")
        expect(kid({"type": "children.switch", "id": "nobody", "pin": "0000"}).get("ok") is False, "a switch to a child who isn't there is refused")
        expect(vm.names("/data/forge/kid-roms/nes") == ["Wall Test.nes"], "the kid's ROM folder is unchanged")

        # The AI service: its own user, the only one with a network, and no way to the data.
        status = vm.ask("forge-kid", AI % "kid", {"op": "status"})
        expect(status.get("ok") is True, "the AI service answers the kid's session")
        lied = {"op": "plan", "request": "a cat game", "mode": "adult", "access": {"main": "openai", "keys": {"openai": "sk-kid"}}}
        answer = vm.ask("forge-kid", AI % "kid", lied, timeout=120)
        expect(answer.get("ok") is False and answer.get("kind") == "provider-down", "a kid request runs with the guard's provider, not one it names")
        expect(FAKE_KEY not in json.dumps(answer), "and the answer holds no key")
        expect(vm.users_of("/opt/forge/app/ai.mjs") == {"forge-ai"}, "the AI service runs as forge-ai")
        expect(vm.users_of("/opt/forge/app/guard.mjs") == {"root"}, "the guard runs as root")
        for command in ("ls /data/forge/guard", "cat /data/forge/guard/policy.json", "ls /data/forge/adult", "ls /data/forge/kid", "ls /data/forge/roms", "ls /data/forge/kid-roms"):
            expect(vm.as_user("forge-ai", command)[0] != 0, f"forge-ai can't: {command}")
        expect(vm.ask("forge-ai", GUARD % "kid", {"type": "hello"}).get("code") == "no-connection", "forge-ai can't open a session's socket")

        app = vm.interfaces(vm.main_pid("forge-shell@kid.service"))
        expect(app == {"lo"}, f"the app has no network, only its own loopback (found: {sorted(app)})")
        guard = vm.interfaces(vm.main_pid("forge-guard.service"))
        expect(guard == {"lo"}, f"the guard has no network (found: {sorted(guard)})")
        ai = vm.interfaces(vm.main_pid("forge-ai.service"))
        expect(len(ai - {"lo"}) > 0, f"the AI service has the device's network (found: {sorted(ai)})")
        special = vm.ok("find / -xdev \\( -perm -4000 -o -perm -2000 \\) -type f 2>/dev/null | head -5")
        expect(special == "", f"no setuid or setgid program in the image (found: {special})")

        print(" 3. the PIN is the only way back")
        for attempt in range(1, 6):
            answer = kid({"type": "mode.enterAdult", "pin": f"{attempt:04d}"})
            expect(answer.get("ok") is False and answer.get("code") == "pin", f"wrong PIN {attempt} is refused")
        locked = kid({"type": "state"}).get("data", {}).get("pinLockedSeconds", 0)
        expect(locked > 0, f"five wrong PINs lock the PIN ({locked} s)")
        answer = kid({"type": "mode.enterAdult", "pin": PIN})
        expect(answer.get("ok") is False, "while it is locked even the right PIN is refused")
        expect(session_up("kid") and vm.app_users() == {"forge-kid"}, "the device is still in kid mode")

        print(" 4. a retro game in kid mode")
        # What the program says it was built with. (The kernel's word on it comes below.)
        features = vm.ok("retroarch --features 2>&1").lower().splitlines()
        expect(any("network command" in line for line in features), "RetroArch lists what it was built with")
        online = [line.strip() for line in features if re.search(r"net|http|ssl|cheevos|discord|translat", line)]
        expect(all(line.endswith(": no") for line in online), f"and none of it is networking ({online})")
        vm.screenshot(shots / "wall-kid-home.png")
        # The launcher's home (session 17b): R moves from the My Games shelf to the Retro shelf,
        # where the one approved game is the card in front, and A plays it.
        vm.key("e")
        time.sleep(4 * scale)
        vm.screenshot(shots / "wall-kid-retro-list.png")
        vm.key("ret")
        pid = vm.wait_until(
            "RetroArch to start",
            lambda: (vm.try_sh("pidof retroarch", 5) or (1, ""))[1].split(" ")[0],
            90 * scale,
        )
        expect(vm.owner(f"/proc/{pid}").endswith(" forge-kid"), "RetroArch runs as forge-kid")
        net = vm.interfaces(pid)
        expect(net == {"lo"}, f"RetroArch has no network, only a loopback of its own (found: {sorted(net)})")
        own = vm.ok(f"readlink /proc/{pid}/ns/net")
        expect(own != vm.ok(f"readlink /proc/{vm.main_pid('forge-shell@kid.service')}/ns/net"), "and not even the app's network namespace")
        expect(vm.sh("pidof bwrap")[0] == 0, "it runs inside bubblewrap")
        # What RetroArch itself can see of the data partition, looked at through its own root.
        seen = f"/proc/{pid}/root"
        expect(vm.names(f"{seen}/data/forge/kid-roms/nes") == ["Wall Test.nes"], "its sandbox holds the one game")
        for path in ("/data/forge/adult", "/data/forge/guard", "/data/forge/roms", "/data/forge/kid/config", "/run/forge-guard", "/run/forge-ai", "/opt/forge", "/etc/forge"):
            expect(vm.sh(f"test -e {seen}{path}")[0] != 0, f"and nothing at {path}")
        expect(vm.sh(f"test -e {seen}/data/forge/kid/store/kid.json")[0] != 0, "nor the kid's own games")
        vm.wait_until("the game's picture on the screen", lambda: mostly_green(vm), 120 * scale, every=4)
        step("ok: the game is running and drawing (the screen is the test game's green)")
        vm.screenshot(shots / "wall-kid-retro-game.png")
        step(f"screenshots: {shots}/wall-*.png")
        # Held, not tapped: RetroArch looks at its keys once a frame, and with the picture drawn
        # in software a frame can take longer than a tap.
        def quit_game() -> bool:
            vm.key("esc", hold=1.5 * scale)
            return (vm.try_sh("pidof retroarch", 5) or (0, ""))[0] != 0

        vm.wait_until("RetroArch to stop when Esc is pressed", quit_game, 60 * scale)
        expect(session_up("kid"), "leaving the game goes back to the launcher")

        print(" 5. the right PIN")
        locked = kid({"type": "state"}).get("data", {}).get("pinLockedSeconds", 0)
        if locked > 0:
            time.sleep(locked + 2)
        expect(kid({"type": "mode.enterAdult", "pin": PIN}).get("ok") is True, "the right PIN is accepted once the lock has passed")
        vm.wait_until("the adult session", lambda: session_up("adult"), 240 * scale)
        expect(vm.sh("systemctl is-active forge-shell@kid.service")[1] != "active", "the kid session is gone")
        expect(vm.app_users() == {"forge-adult"}, "every app process is forge-adult again")
        code, out = vm.as_user("forge-adult", "ls /data/forge/kid/store")
        expect(code == 0, "the adult's user can work on the kid's games")
        expect(adult({"type": "history.list"}).get("ok") is True, "and reads the activity history")
        print(" 6. a second child, with lists of their own")
        first = adult({"type": "children.list"})["data"]["children"][0]["id"]
        saved = adult({"type": "children.save", "child": {"name": "Second", "colour": "blue", "preset": "age10", "levels": AGE10, "dailyMinutes": 30}})
        second = next(c["id"] for c in saved["data"]["children"] if c["name"] == "Second")
        expect(adult({"type": "approvals.set", "kind": "roms", "id": OTHER_ROM_ID, "approved": True, "childId": second}).get("ok") is True, "the adult approves the other ROM for the second child only")
        expect(adult({"type": "approvals.get", "kind": "roms", "childId": first}).get("data", {}).get("ids") == [ROM_ID], "the first child's list is unchanged")
        expect(vm.names("/data/forge/kid-roms/nes") == ["Wall Test.nes"], "and the kid ROM folder still follows the first child")
        expect(adult({"type": "mode.enterKid", "childId": second}).get("ok") is True, "the adult hands the device to the second child")
        vm.wait_until("the kid session", lambda: session_up("kid"), 240 * scale)
        expect(kid({"type": "children.current"}).get("data", {}).get("child", {}).get("id") == second, "the kid's session is the second child's")
        expect(vm.names("/data/forge/kid-roms/nes") == ["Not Approved.nes"], "the kid ROM folder follows: only the second child's ROM")
        expect(kid({"type": "games.approved"}).get("data") == {"ids": []}, "the second child has none of the first child's games")
        expect(kid({"type": "children.switch", "id": first, "pin": "1234"}).get("ok") is False, "and can't become the first child without that child's own PIN")
        expect(session_up("kid") and vm.app_users() == {"forge-kid"}, "the device stays in kid mode as the second child")
        test_import(vm, target, files, helper, scale)
        failed = vm.ok("systemctl --failed --no-pager --no-legend --plain | awk '{print $1}'").split()
        expect(failed == [], f"no system service failed (found: {failed})")
    finally:
        vm.stop()
        server.shutdown()
        helper.server.shutdown()
        shutil.rmtree(files, ignore_errors=True)
    print("PASS: kid mode is walled off, and a retro game runs with no network")


# --- test: recovery and factory reset (session 22) ---------------------------------------------
REC = "/run/forge-recovery/ui.sock"
# Where the test keeps the recovery code inside the VM: root's alone, on the data partition (the
# reset erases it), so the code is never typed, printed or sent over the serial console.
CODE_FILE = "/data/forge-test/code"
HELD = "forge-held-select-l-r"
NEW_PIN = "5678"


def test_recovery(target: str, bundles: Path) -> None:
    """Session 22: recovery by the buttons and by failed slots, refusals, reinstall, a new PIN, resets."""
    print(f"Recovery test, {target}{'' if not slow(target) else ' (emulated, slow)'}")
    info = json.loads((bundles / "versions.json").read_text())
    scale = 6 if slow(target) else 1
    shots = HOME / "out" / target / "shots"
    files = Path(tempfile.mkdtemp(prefix="forge-recovery-"))
    keys = files / "keys.img"
    card = files / "card.img"
    on_card = {
        f"forge-{info['good']}.raucb": "good.raucb",
        f"forge-{info['older']}.raucb": "older.raucb",
        "other-key.raucb": "wrongkey.raucb",
        "not-an-update.raucb": "garbage.raucb",
    }
    total = sum((bundles / source).stat().st_size for source in on_card.values()) // (1 << 20)
    size = 64
    while size < total + 64:
        size *= 2
    make_card(target, card, {name: (bundles / source).read_bytes() for name, source in on_card.items()}, size)

    def hold(held: bool) -> None:
        """Holds (or lets go of) Select, L and R for the next start. The file is rewritten in
        place: QEMU keeps the one it opened, so a new file would never be seen."""
        make_card(target, keys, {HELD: b"held"} if held else {"none.txt": b"not held"}, 64, label="FORGEKEYS")

    hold(False)
    # The x86-64 VM's disk takes discards (as eMMC does); the ARM64 one ignores them, so each
    # target proves one way of erasing.
    vm = Vm(target, working_disk(target, fresh=True, name="test-recovery.img"), card=card, keys=keys, discard=target == "x86_64")
    adult = lambda request, **kw: vm.ask("forge-adult", GUARD % "adult", request, **kw)  # noqa: E731
    kid = lambda request, **kw: vm.ask("forge-kid", GUARD % "kid", request, **kw)  # noqa: E731
    rec = lambda request, **kw: vm.ask("forge-recovery", REC, request, **kw)  # noqa: E731
    run_as = "systemd-run --quiet --wait --pipe --collect --description=forge-test -p NoNewPrivileges=yes -E ELECTRON_RUN_AS_NODE=1"
    tool = "/opt/forge/electron/electron /opt/forge/app/guardctl.mjs"
    marker = "FORGE-MARK-" + secrets.token_hex(6)

    def session_up(mode: str) -> bool:
        r = vm.try_sh(f"test -e /run/forge-{mode}/ready && systemctl is-active --quiet forge-shell@{mode}.service", 5)
        return r is not None and r[0] == 0

    def shot(name: str) -> None:
        vm.screenshot(shots / f"recovery-{name}.png")

    def press(*names: str) -> None:
        for name in names:
            vm.key(name, hold=0.1 * scale)
            time.sleep(1.0 * scale)

    def restart(command: str = "systemctl --no-block reboot") -> str | None:
        before = vm.boot_id()
        vm.try_sh(command, 5)
        vm.closed = True
        return before

    def next_boot(before: str | None) -> None:
        vm.wait_until("the restart", lambda: vm.boot_id() not in (None, before), 300 * scale)

    def answered() -> bool:
        """The helper answers (it may be starting, or checking the data partition)."""
        try:
            return rec({"type": "state"}).get("ok") is True
        except Failed:
            return False

    def in_recovery(why: str) -> None:
        cmdline = vm.ok("cat /proc/cmdline")
        vm.ok("dmesg -n 1")  # the kernel's messages would land in the middle of the answers
        expect(f"forge.recovery={why}" in cmdline and "root=PARTLABEL=recovery" in cmdline, f"recovery started ({why})")
        vm.wait_until("the recovery helper", lambda: vm.try_sh(f"test -S {REC}", 5) == (0, ""), 120 * scale)
        vm.wait_until("the recovery screen", lambda: vm.try_sh("systemctl is-active --quiet forge-recovery-screen.service", 5) == (0, ""), 120 * scale)
        # The helper starts on its socket's first request and mounts /data then: ask it once, so
        # what the test reads under /data is there.
        vm.wait_until("the recovery helper's first answer", answered, 120 * scale)

    def state() -> dict:
        return rec({"type": "state"}).get("data", {})

    def job_end() -> dict:
        def ended() -> dict | None:
            job = state().get("job") or {}
            return job if job.get("phase") in ("done", "failed") else None

        return vm.wait_until("the job to end", ended, 1200 * scale, every=5)

    def with_code(fields: dict) -> dict:
        """Sends the recovery code to the helper as the screen's user, read from root's file in the VM."""
        body = json.dumps(fields)[1:-1]
        command = (
            f"c=$(cat {CODE_FILE}); req=$(printf '{{\"code\":\"%s\",%s}}' \"$c\" {shlex.quote(body)}); "
            f"{run_as} -p User=forge-recovery -p Group=forge-recovery {tool} {REC} \"$req\" 2>&1"
        )
        code, out = vm.sh(command, 120 * scale)
        for line in reversed(out.splitlines()):
            if line.startswith("{"):
                return json.loads(line)
        raise Failed(f"no answer from the recovery helper ({code}): {out}")

    def records() -> dict:
        """The guard's records (policy and system), as a short hash per key: nothing secret is printed."""
        js = (
            "const fs=require('fs'),c=require('crypto');const o={};for(const n of ['policy','system']){let e={};"
            "try{e=JSON.parse(fs.readFileSync('/data/forge/guard/'+n+'.json','utf8'))}catch{}"
            "for(const[k,v]of Object.entries(e))o[n+'/'+k]=c.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,12)}"
            "console.log(JSON.stringify(o))"
        )
        out = vm.ok(f"ELECTRON_RUN_AS_NODE=1 /opt/forge/electron/electron -e {shlex.quote(js)}", 60 * scale)
        return json.loads(out.splitlines()[-1])

    def changed(before: dict, after: dict) -> list[str]:
        return sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))

    def code_nowhere(where: str) -> None:
        found = vm.sh(f"journalctl -b --no-pager 2>/dev/null | grep -cF -f {CODE_FILE}")[1]
        logs = vm.sh(f"cat /data/forge/boot-log/* 2>/dev/null | grep -cF -f {CODE_FILE}")[1]
        expect(found == "0" and logs in ("0", ""), f"the recovery code is in no log ({where})")

    def marks_on_disk() -> int:
        vm.ok("sync; echo 3 > /proc/sys/vm/drop_caches")
        # the marker is typed in two halves, so only the disk can hold it whole
        half = len(marker) // 2
        out = vm.sh(f"m='{marker[:half]}''{marker[half:]}'; grep -c -a \"$m\" /dev/disk/by-partlabel/data", 600 * scale)[1]
        return int(out) if out.isdigit() else -1

    try:
        boot_and_wait(vm, target)

        print(" 1. the launcher's reset and recovery code are the adult's alone")
        expect(adult({"type": "pin.set", "pin": PIN}).get("ok") is True, "the adult sets a PIN")
        for user, sock in (("forge-kid", GUARD % "kid"), ("forge-ai", GUARD % "ai")):
            for request in ({"type": "reset.factory", "pin": PIN}, {"type": "recovery.code.make", "pin": PIN}, {"type": "recovery.code.state"}):
                expect(refused(vm.ask(user, sock, request)), f"{user} is refused {request['type']}")
        expect(vm.as_user("forge-kid", "systemctl start forge-factory-reset.service")[0] != 0, "forge-kid can't start the reset unit")
        expect(vm.as_user("forge-adult", "systemctl start forge-factory-reset.service")[0] != 0, "nor can forge-adult, except through the guard")
        made = vm.sh(
            f"mkdir -p -m 0700 /data/forge-test && {run_as} -p User=forge-adult -p Group=forge-adult {tool} {GUARD % 'adult'} "
            f"'{{\"type\":\"recovery.code.make\",\"pin\":\"{PIN}\"}}' 2>&1 | sed -n 's/.*\"code\":\"\\([0-9]*\\)\".*/\\1/p' > {CODE_FILE}; "
            f"grep -cE '^[0-9]{{16}}$' {CODE_FILE}"
        )[1]
        expect(made == "1", "the adult makes a recovery code (kept here in root's file, never shown)")
        expect(adult({"type": "recovery.code.state"}).get("data") == {"made": True}, "and the guard says one was made")
        expect(vm.sh(f"grep -cF -f {CODE_FILE} /data/forge/guard/policy.json")[1] == "0", "the guard keeps only its hash")
        for _ in range(3):
            answer = adult({"type": "reset.factory", "pin": "0000"})
            expect(answer.get("ok") is False and answer.get("code") == "pin", "a wrong PIN erases nothing")
        expect(adult({"type": "approvals.set", "kind": "apps", "id": "recovery.test", "approved": True}).get("ok") is True, "the adult approves an app")
        vm.ok(f"for i in $(seq 1 4000); do echo {marker[:6]}''{marker[6:]}; done > /data/forge/adult/store/marker.txt; sync")
        expect(marks_on_disk() > 0, "a marker is on the raw data partition")
        expect(adult({"type": "mode.enterKid"}).get("ok") is True, "the adult hands over to kid mode")
        vm.wait_until("the kid session", lambda: session_up("kid"), 240 * scale)

        print(" 2. holding Select, L and R")
        hold(True)
        next_boot(restart())
        vm.wait_shell(240 * scale)
        in_recovery("buttons")
        expect(vm.ok("awk '$2 == \"/\" {print $3}' /proc/mounts | tail -n 1") == "squashfs", "the factory system, read-only")
        for unit in ("forge-guard.service", "forge-ai.service", "forge-shell@kid.service", "forge-shell@adult.service"):
            expect(vm.sh(f"systemctl is-active {unit}")[1] != "active", f"{unit} isn't running")
        screen_users = vm.users_of("/opt/forge/electron/", skip=("recovery.mjs", "guardctl.mjs"))
        expect(screen_users == {"forge-recovery"}, f"the screen runs as forge-recovery ({sorted(screen_users)})")
        pid = vm.main_pid("forge-recovery-screen.service")
        expect(vm.interfaces(pid) == {"lo"}, "the screen has no network")
        expect(vm.sh(f"ls /proc/{pid}/root/data/forge >/dev/null 2>&1")[0] != 0, "the screen can't see the data partition")
        expect(vm.ask("forge-kid", REC, {"type": "state"}).get("ok") is False, "forge-kid can't reach the recovery helper")
        view = state()
        expect(view.get("why") == "buttons" and view.get("data") == "ok" and view.get("pin") == "set" and view.get("code") == "set", "the helper sees the data, a PIN and a code")
        time.sleep(3 * scale)
        shot("1-buttons")

        print(" 3. the PIN's lock is the guard's own")
        for _ in range(2):
            rec({"type": "log", "pin": "0000"})
        expect(state().get("pinLockedSeconds", 0) > 0, "three wrong tries in the launcher and two here lock it")
        expect(rec({"type": "log", "pin": PIN}).get("ok") is False, "the right PIN waits too")
        time.sleep(35)
        expect(rec({"type": "log", "pin": PIN}).get("ok") is True, "after the wait, the right PIN shows the log")

        print(" 4. bad updates are refused")
        for name, refusal in (("other-key.raucb", "unsigned"), ("not-an-update.raucb", "unsigned"), (f"forge-{info['older']}.raucb", "older")):
            expect(rec({"type": "reinstall", "name": name, "pin": PIN}).get("ok") is True, f"{name} is checked")
            job = job_end()
            expect(job.get("phase") == "failed" and job.get("refusal") == refusal, f"{name} is refused ({job.get('refusal')})")
        expect(rec({"type": "reinstall", "name": "../../data/forge/guard/policy.json", "pin": PIN}).get("ok") is True and job_end().get("refusal") == "missing", "a path that isn't on the card is refused")
        press("down", "ret")
        time.sleep(3 * scale)
        shot("2-card")
        press("esc")

        print(" 5. Try again changes nothing")
        before = records()
        hold(False)
        press("up", "up")
        old = vm.boot_id()
        press("ret")
        vm.closed = True
        next_boot(old)
        vm.wait_until("the kid session", lambda: session_up("kid"), 300 * scale)
        expect("forge.recovery" not in vm.ok("cat /proc/cmdline"), "the system starts again")
        diff = changed(before, records())
        expect(diff == [], f"no record changed: the console is still in kid mode with its settings ({diff})")

        print(" 6. a forgotten PIN")
        hold(True)
        next_boot(restart())
        vm.wait_shell(240 * scale)
        in_recovery("buttons")
        before = records()
        answer = with_code({"type": "pin.new", "pin": NEW_PIN})
        expect(answer.get("ok") is True, "the recovery code sets a new PIN")
        diff = changed(before, records())
        expect("policy/pin" in diff and set(diff) <= {"policy/pin", "policy/recoverycode"}, f"and only the PIN changed ({diff})")
        code_nowhere("recovery")
        hold(False)
        next_boot(restart())
        vm.wait_until("the kid session", lambda: session_up("kid"), 300 * scale)
        code_nowhere("the system")
        expect(kid({"type": "mode.enterAdult", "pin": PIN}).get("ok") is False, "the old PIN no longer leaves kid mode")
        expect(kid({"type": "mode.enterAdult", "pin": NEW_PIN}).get("ok") is True, "the new one does")
        vm.wait_until("the adult session", lambda: session_up("adult"), 240 * scale)

        print(" 7. both slots fail")
        if target == "x86_64":
            vm.ok("grub-editenv /boot/efi/EFI/BOOT/grubenv set A_TRY=1 B_TRY=1")
        else:
            vm.ok("fw_setenv BOOT_A_LEFT 0 && fw_setenv BOOT_B_LEFT 0")
        mark = vm.log_mark()
        next_boot(restart())
        vm.wait_shell(240 * scale)
        in_recovery("failed")
        expect(vm.log_count("Forge: no slot", mark) > 0, "the boot script found no slot left and started recovery")
        time.sleep(3 * scale)
        shot("3-failed")
        # a one-off repair is a normal mount: the PIN still applies
        # the socket too: the screen keeps asking, and its socket would start the helper again
        # in the middle of this
        vm.ok("systemctl stop forge-recovery.socket forge-recovery-helper.service && umount /data && dd if=/dev/zero of=/dev/disk/by-partlabel/data bs=1024 seek=1 count=1 conv=notrunc 2>/dev/null && sync")
        vm.ok("systemctl start forge-recovery.socket")
        vm.wait_until("the recovery helper", answered, 120 * scale)
        view = state()
        expect(view.get("data") == "ok" and view.get("pin") == "set", "a broken superblock is repaired, and the PIN is still asked")
        expect(rec({"type": "reset", "held": True}).get("ok") is False, "so holding A erases nothing")
        expect(rec({"type": "reinstall", "name": f"forge-{info['good']}.raucb", "pin": NEW_PIN}).get("ok") is True, "the adult reinstalls from the card")
        job = job_end()
        expect(job.get("phase") == "done" and job.get("version") == info["good"], f"{info['good']} went in")
        old = vm.boot_id()
        try:
            rec({"type": "restart"}, timeout=20)
        except Failed:
            pass  # the console may restart before the answer is back
        vm.closed = True
        next_boot(old)
        vm.wait_until("the Forge shell", vm.shell_ready, 300 * scale)
        expect(vm.version() == info["good"], f"the console starts {info['good']}")

        print(" 8. a factory reset from the launcher")
        if session_up("kid"):
            expect(kid({"type": "mode.enterAdult", "pin": NEW_PIN}).get("ok") is True, "back to adult mode")
            vm.wait_until("the adult session", lambda: session_up("adult"), 240 * scale)
        expect(marks_on_disk() > 0, "the marker is still on the raw partition")
        mark = vm.log_mark()
        old = vm.boot_id()
        expect(adult({"type": "reset.factory", "pin": NEW_PIN}).get("ok") is True, "the adult asks for a factory reset with the PIN")
        vm.closed = True
        next_boot(old)
        vm.wait_shell(240 * scale)
        # recovery erases and restarts by itself; the next start is the system's
        vm.wait_until("the start after the reset", lambda: (r := vm.try_sh("cat /proc/cmdline", 5)) is not None and "forge.recovery" not in r[1], 1800 * scale, every=10)
        expect(vm.log_count("Forge: recovery (reset)", mark) > 0, "recovery carried out the reset")
        vm.wait_until("the Forge shell", vm.shell_ready, 300 * scale)
        erase = json.loads(vm.ok("cat /data/recovery/reset.json")).get("erase")
        expect(erase in ("discard", "zero-fill"), f"the data partition was erased by {erase}")
        print(f"  erase path: {erase}")
        expect(marks_on_disk() == 0, "no marker is left anywhere on the raw partition")
        expect(vm.sh(f"test -e {CODE_FILE}")[0] != 0, "nor anything the test left there")
        expect(adult({"type": "state"}).get("data", {}).get("pinSet") is False, "the console is at first setup: no PIN")
        expect("recovery.test" not in (adult({"type": "approvals.get", "kind": "apps"}).get("data", {}).get("ids") or []), "and no approvals")
        expect(adult({"type": "recovery.code.state"}).get("data") == {"made": False}, "and no recovery code")

        print(" 9. a data partition that won't mount")
        hold(True)
        next_boot(restart())
        vm.wait_shell(240 * scale)
        in_recovery("buttons")
        vm.ok("systemctl stop forge-recovery.socket forge-recovery-helper.service && umount /data && dd if=/dev/zero of=/dev/disk/by-partlabel/data bs=4M 2>/dev/null; sync", 900 * scale)
        vm.ok("systemctl start forge-recovery.socket")
        vm.wait_until("the recovery helper", answered, 120 * scale)
        expect(state().get("data") == "damaged", "a partition that fsck can't save is called damaged")
        expect(rec({"type": "reinstall", "name": f"forge-{info['good']}.raucb", "held": True}).get("ok") is False, "only erasing is offered")
        expect(rec({"type": "reset"}).get("ok") is False, "and only after holding A")
        # the screen reads the state again when it starts
        vm.ok("systemctl restart forge-recovery-screen.service")
        time.sleep(10 * scale)
        shot("4-damaged")
        hold(False)
        old = vm.boot_id()
        expect(rec({"type": "reset", "held": True}).get("ok") is True, "holding A erases it")
        vm.closed = True
        next_boot(old)
        vm.wait_shell(240 * scale)
        vm.wait_until("the start after the reset", lambda: (r := vm.try_sh("cat /proc/cmdline", 5)) is not None and "forge.recovery" not in r[1], 1800 * scale, every=10)
        vm.wait_until("the Forge shell", vm.shell_ready, 300 * scale)
        expect(adult({"type": "state"}).get("data", {}).get("pinSet") is False, "and the console starts at first setup")
    finally:
        vm.stop()
        shutil.rmtree(files, ignore_errors=True)
    print("PASS: recovery by the buttons and by failed slots, refusals, reinstall, a new PIN, resets")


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
    wall = sub.add_parser("test-wall")
    wall.add_argument("target", choices=TARGETS)
    recovery = sub.add_parser("test-recovery")
    recovery.add_argument("target", choices=TARGETS)
    recovery.add_argument("bundles", type=Path)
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
        if args.command == "test-wall":
            test_wall(args.target)
        if args.command == "test-recovery":
            test_recovery(args.target, args.bundles)
    except Failed as error:
        print(f"FAIL: {error}\n  serial logs: {run_dir(args.target)}/*.serial.log", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
