# The OS image

The Linux system the handheld runs: it boots straight into the Forge app and updates itself with signed A/B updates. Built with Buildroot from `os/`, for two targets, and tested in virtual machines. Phase 0, sessions 9 and 9b (9b: the wall around kid mode).

| Target | What it is for | Runs in | Bootloader |
| --- | --- | --- | --- |
| `aarch64` | The device's processor type. Proves the real image boots, updates and rolls back | QEMU `virt`, emulated (slow) | U-Boot, as on the device |
| `x86_64` | The same system for the PC's processor. Fast, for whole-system testing | QEMU with KVM and UEFI firmware (OVMF) | GRUB 2 |

## Quick start

On Windows this runs in WSL2 (Ubuntu); the `pnpm os:*` commands call it for you. Everything big is kept on the Linux disk in `~/forge-os/`, never in the repo: about 45 GB for both targets, of which about 15 GB is the tests' working disks in `run/` (safe to delete).

1. Once, in Ubuntu, install the packages listed in [os/README.md](../os/README.md) (this needs `sudo`).
2. `pnpm os:setup` fetches the pinned Buildroot release, checks its hash and makes a development signing key.
3. `pnpm os:build x86_64` builds the app (`pnpm device:build`) and then the image. The first build of a target downloads and compiles everything and takes one to two hours; later builds take a few minutes.
4. `pnpm os:run x86_64` starts it in a window. `--fresh` starts again from the built image.
5. `pnpm os:test x86_64` runs the boot test, the wall test and the update test. Add `boot`, `wall` or `update` to run one.

Use `aarch64` in place of `x86_64` for the ARM64 image. It has no hardware help on a PC, so everything takes several times longer.

Output, in `~/forge-os/out/<target>/images/`:

- `forge-<target>.img`: the whole disk, ready for a VM (or, later, an SD card)
- `forge-<target>-<version>.raucb`: the signed update bundle for the same system

In the x86-64 VM, the launcher after boot and a game made with the canned AI:

![The launcher in the x86-64 VM](images/os-image-launcher.png)

![A game running in the x86-64 VM](images/os-image-game.png)

Kid mode in the same VM, during the wall test: the app is running as the kid's Linux user, and the time limit came from the guard.

![Kid mode in the x86-64 VM](images/os-image-kid-mode.png)

## What is in the image

- **Buildroot 2026.02 (long-term support)**, pinned by version and sha256 in `os/buildroot.version`. `os/` is a Buildroot external tree; Buildroot itself is never copied into the repo.
- **systemd**, a read-only system partition, and `/var` in memory. Only `/data` is writable.
- **`cage`**, a kiosk compositor that shows exactly one app, with `seatd` for screen and input access. No desktop, no window manager, no login screen.
- **Electron**, the official build for the target, the same version the simulator uses (a test checks), pinned by sha256. The setuid sandbox helper is left out; Chromium's sandbox uses the kernel's user namespaces instead.
- **The Forge app** (`device/`, built by `pnpm device:build`) in `/opt/forge/app`, linked into Electron as its packaged app. Electron's own demo app is left out.
- **RetroArch 1.22.2**, built from source with no networking code at all, and seven emulator cores, each pinned by commit and sha256 (see [android-and-emulation.md](android-and-emulation.md)). **bubblewrap**, the sandbox RetroArch always runs in.
- Keyboard layouts and one font (DejaVu).
- **No setuid or setgid program.** BusyBox, D-Bus and bubblewrap would each install one; `os/board/forge/device-table.txt` takes the bits away, and the boot test looks for any.
- **RAUC** for updates, and the kernel and bootloader for the target.

### Disk layout

| Partition | Holds | Notes |
| --- | --- | --- |
| `boot` (FAT, 64 MB) | The bootloader's files and its saved state: which slot to start and how many tries are left | The only place boot state lives |
| `rootfs_a` (ext4) | System slot A, with its own kernel in `/boot` | Mounted read-only |
| `rootfs_b` (ext4) | System slot B | An update is written to the slot that is not running |
| `recovery` (squashfs, 512 MB) | Recovery: the factory system again, compressed and read-only (session 22) | No update writes it; RAUC doesn't know it as a slot |
| `data` (ext4) | `/data`: Forge's data (`/data/forge`, one folder per user, see below) and the updater's records (`/data/rauc`) | Survives updates |

### Who runs what

Adult mode and kid mode are two Linux users, and the app runs as the one whose mode it is. Nothing a kid-mode app could be tricked or broken into doing reaches the adult's games, the settings, the PIN or the AI keys, because the kid's user can't open those files and nothing it can talk to will hand them over.

| Program | Linux user | Network | What it can reach |
| --- | --- | --- | --- |
| `forge-guard` (`/opt/forge/app/guard.mjs`, plain Node) | root, with two capabilities (read any file, change a file's mode) and nothing else | none | Its own folder `/data/forge/guard`: PIN, current mode, settings, approved lists, history, kid time used, AI keys (encrypted). Reads the adult's games. Keeps the kid's ROM folder. Starts and stops the two app sessions |
| The app in adult mode (`forge-shell@adult`) | `forge-adult` | none | `/data/forge/adult`, the kid's games (it is in the group `forge-kid`), the ROM and BIOS folders |
| The app in kid mode (`forge-shell@kid`) | `forge-kid` | none | `/data/forge/kid` only, and reading `/data/forge/kid-roms` |
| The AI service (`forge-ai`, `/opt/forge/app/ai.mjs`) | `forge-ai` | yes: the only Forge program with one | Nothing under `/data`. Asks the guard for the provider keys for each request |
| RetroArch | the mode's user, inside bubblewrap | none | One game (read-only), the BIOS folder (read-only), that mode's own saves |

None of the three users has a password, a login shell or an admin group.

**One session at a time.** `cage` shows one app, so a mode change is the guard stopping one session and starting the other: a few seconds, with a "Switching…" screen. A new device has no PIN and starts in adult mode; after that the guard starts whichever mode was saved, and kid mode whenever it can't tell.

**Who is asking is the socket, never the message.** systemd makes one socket per caller, owned by that user with mode 0600, and hands them to the service: `/run/forge-guard/adult.sock`, `kid.sock` and `ai.sock` for the guard, `/run/forge-ai/adult.sock` and `kid.sock` for the AI service. The guard answers the kid's socket with kid-mode answers only: the state, the kid's time limit, the approved lists, an approved adult game by id, and a PIN check. Keys go to the AI service's socket and nowhere else. The AI service runs a request from the kid's socket in kid mode with the guard's provider settings, whatever the message says.

**Leaving kid mode.** The kid session sends the typed PIN to the guard. The guard checks it (the same PBKDF2 and lockout as in the simulator) and does the switch itself. The kid session never holds the PIN's hash and has no other way to ask for adult mode.

**Each session is locked down by systemd** as in session 9: no way to gain privileges, no capabilities, the system read-only, writes only to its own data folder, and now a network namespace of its own with only a loopback device. The kid session also has the adult's folders, the guard's folder and the ROM folder made unreachable in its view of the disk. Games still run in their own sandboxed renderers inside the app.

Settings that cover up parts of `/proc` (`ProtectKernelTunables`, `ProtectKernelLogs`, `ProtectHostname`, `ProtectProc`) are left out of the session unit on purpose: bubblewrap mounts a `/proc` of its own for RetroArch, and the kernel refuses that when the session's is partly hidden. They would take nothing more from a user that has no capabilities.

### The data partition

| Folder | Owner and mode | Holds |
| --- | --- | --- |
| `/data/forge` | root, 0755 | Only the folders below |
| `/data/forge/guard` | root, 0700 | The guard's records and the secret the AI keys are encrypted with |
| `/data/forge/adult` | `forge-adult`, 0700 | Adult games, saves and the app's own files in adult mode |
| `/data/forge/roms` | `forge-adult`, 0700 | Game files, one folder per console |
| `/data/forge/bios` | `forge-adult`, 0755 | BIOS files, readable by both modes |
| `/data/forge/kid` | `forge-kid`, 0750 | Kid mode's files. `store/` inside is 2770, so the adult's user (in the group) can list and approve the kid's games |
| `/data/forge/kid-roms` | root, group `forge-kid`, 0750 | A hard link to each approved game file. Only the guard writes it |

The folders are made at boot by `prepare-data`, which also puts the owners and modes back if they were changed. The single `/data/forge/store` of a session 9 image is not carried over (no device had data yet).

### Retro games

RetroArch is the one part that can't run inside Chromium's sandbox, so it gets its own:

- It is built with `--disable-networking`: no netplay, updater, achievements or remote commands exist in the program.
- The app starts it only through `bwrap --unshare-all`: new user, process and network namespaces, the system read-only, and of `/data` only the game being played, the BIOS folder and the mode's own RetroArch folder (config, saves, states). The other mode's saves are not in the sandbox at all. If `bwrap` is missing, retro games are simply not available.
- In kid mode the game file comes from `/data/forge/kid-roms`. When an adult approves a game the guard links it there and makes the file readable; when the approval goes, so does the link. So what kid mode can open is the approved list, held by the file system. A kid's sandbox holds exactly that one file, which means kid mode plays single-file games (for PlayStation a `.chd` or `.pbp`, not a `.cue` with separate tracks).

Nothing on the device accepts a connection from the network: no SSH, no print server (CUPS comes along as a library Electron needs; its server and socket are removed), and name lookups only go out. The only open sockets are the resolver on the loopback address and the DHCP client. The boot test checks this.

The home PC (session 19) keeps this rule: the handheld finds Forge Home with one UDP broadcast to port 47631 from an ephemeral port (bound to port 0, like a DNS lookup), listens for two seconds on that same socket for replies, and closes it; then it opens an outgoing TLS 1.3 connection to the PC's port 47630, pinned to the certificate fingerprint it learned when an adult paired. The PC never calls the handheld. Only the AI service (`forge-ai`) does any of this, so it stays the one Forge program with a network. `tests/os.test.ts` checks that the code the AI service is built from never listens, makes no server and binds only port 0. The pairing (the PC's address, fingerprint and the handheld's token) is kept sealed by the guard; the AI service may save a pairing only within ten minutes of an adult pressing Pair (`home.arm`, adult socket only, then `home.save` on the AI socket).

### The microSD card (session 20)

No Forge code runs as root for it, and the guard has no part in it. A udev rule (`80-forge-card.rules`) picks the partitions of a real SD card (`ATTRS{type}=="SD"`, which the eMMC is not) that hold FAT or exFAT, never one labelled `FORGEBOOT`, and starts `forge-card@<dev>.service`, which mounts it on `/run/forge-card/sd` `ro,noexec,nosuid,nodev`, owned by `forge-adult` with nobody else allowed in. The system's own disk is never mounted, one card is mounted at a time, and the unit is bound to the device, so pulling the card drops the mount. The kid session and the AI service also have `/run/forge-card` in `InaccessiblePaths`. ext4 and NTFS cards are not mounted: format the card as exFAT or FAT32. What remains is that the kernel parses a file system from an unknown card, as with any card slot.

Imports are staged in `/data/forge/roms/.staging` (the adult's alone, and on the same mount as the ROM folder, so a finished file is renamed into place). Files from the home PC reach the adult app through the AI service a piece at a time, over its socket: the AI service writes none of it.

In the VMs the screen is drawn in software, for RetroArch too, so games run slowly there. The real GPU driver comes with the dev board (Phase 1).

### Dev and release variants

`os/scripts/build.sh <target> --variant dev|release`:

- **dev** (the default): root is logged in on the serial port, with no network login of any kind. The VM tests use it to look inside the running system.
- **release**: no console anywhere and no account that can log in.

Neither variant ever shows a login prompt on the screen. The VM tests need the dev variant; a release build was checked by booting it and looking at the screen (launcher up in adult mode, nothing on the serial port answers, and the socket test tool is not in the image).

![Adding games from a microSD card in the x86-64 VM](images/os-image-import.png)

![What was added, in the x86-64 VM](images/os-image-imported.png)

## Updates

An update is a RAUC bundle: the new system image with a manifest (its version and release notes), signed. The device checks the signature against the certificate in its image before it writes anything, and writes only to the slot that is not running. The running system is never changed.

### From the screen to the slot (session 21)

An adult opens **Updates**, and everything happens when they press something. The bundle comes from the microSD card (a `.raucb` in its top folder) or from Forge Home (added on its Send page).

| Step | Who | What |
| --- | --- | --- |
| Look and fetch | the adult app; `forge-ai` pipes Forge Home's pieces | Into `/data/forge/adult/store/updates/`, resumable. The kid's user can't open it |
| Ask | the adult app, to the guard | `update.install` / `update.restart`: adult socket only, no field in either |
| Install | `forge-update-install.service`, root, started by the guard | Copies the file to `/data/forge/update` (root's), so what is verified is what is installed; `rauc info` checks the signature; wrong `compatible` or a version that isn't newer is refused; `rauc install` |
| Restart | `forge-update-restart.service`, root | `rauc status mark-active other`, then reboot |

- Installing does **not** make the new slot active (`activate-installed=false`). Only Restart does, so switching off, a flat battery or a crash starts the old system, and the new one starts only when an adult says.
- **No downgrade**, twice over: the helper wants a newer version, and RAUC itself refuses an older one (`min-bundle-version` is the running version), by hand too. Versions are `MAJOR.MINOR.PATCH`.
- `use-bundle-signing-time=true`: a console with a wrong clock still takes a good bundle.
- No listener, D-Bus service (RAUC is built without one), setuid program or new right for any running program: the guard only starts two fixed units, and they have no network.
- Nothing is looked for, fetched or installed while a game or retro game runs. A download waits under 20% battery, and install and restart need 50%, unless on the charger. Kid mode has no part of it, and the device can't be handed to a kid while an install runs.

### A new system has to prove itself

1. After Restart the bootloader starts the new slot and counts the try.
2. When the launcher has answered its first request, the app writes its session's ready file (`/run/forge-adult/ready` or `/run/forge-kid/ready`). `forge-mark-good` sees it and tells the bootloader the system is good. Nothing else marks a system good.
3. If the app does not come up in time or keeps crashing, the device restarts. When the tries are used up the bootloader starts the old slot again, and the failed slot is marked bad. A dev image prints the app's last log lines on the serial port first, so you can see why. The Updates screen then says the version didn't start.

An app that crashes later, after the system was marked good, is simply started again, in the same mode.

U-Boot (ARM64) gives a new system three tries; GRUB (x86-64) gives it one.

### Keys

An image trusts one certificate, the one it was built with. The keys never enter the repo.

- **Dev builds** use the development key that `os/scripts/make-dev-keys.sh` makes in `~/forge-os/keys/`.
- **Release builds** need `--keys <folder>` with a release `cert.pem` and `key.pem`, and refuse the development certificate (`build.sh` and `post-build.sh` both check). So a release console refuses anything the development key signed. There is no switch in the running system.
- The real release key, kept offline, is Phase 1. Rotating a key is an update whose keyring holds the old and the new certificate.

`build.sh --notes "…"` sets the release notes (default: the line in `os/NOTES`).

To install a bundle by hand in a dev image: copy it to `/data`, then `rauc install /data/<file>.raucb`, `rauc status mark-active other` and `reboot`. `rauc status` shows both slots.

**Open:** an update server. Nothing publishes bundles yet, so the device has no URL setting and no code that asks a server. `UpdateSource` (`shell/src/updates/types.ts`) is where one plugs in; see [plans/session-21.md](plans/session-21.md).

## Recovery and factory reset (session 22)

Recovery is the factory system a second time, on its own read-only partition, started with `systemd.unit=forge-recovery.target` and `forge.recovery=<why>`. None of the normal system runs there: no guard, AI service, app session or network (every normal unit has `ConditionKernelCommandLine=!forge.recovery`).

**When it starts.** The boot script (`boot.cmd` on U-Boot, `grub.cfg` on GRUB) starts it instead of a slot when:

1. `FORGE_RECOVERY=reset` is in the bootloader's environment: an adult asked for a factory reset in Settings;
2. Select, L and R are held at power-on. The VMs stand in for the buttons with a small disk labelled `FORGEKEYS` that holds the file `forge-held-select-l-r`; the device's U-Boot reads the real buttons (Phase 1);
3. no slot has a try left.

Starting recovery takes no slot's try. If recovery itself won't load, both slots get their tries back, so the device never ends in a loop. Recovery runs RAUC with `rauc.external`, so both slots count as not running and either can be written.

**Who does what.**

| Part | Runs as | What |
| --- | --- | --- |
| `forge-recovery-helper.service` (`recovery.mjs`, `device/src/recovery/`) | root, no IP sockets | Mounts `/data` (fsck first), checks the PIN or the recovery code with the guard's own records and lock, reinstalls, erases, gives the slots their tries back |
| `forge-recovery-screen.service` (`recovery-screen.mjs`, `device/recovery/`) | `forge-recovery` (uid 1003) under `cage` | Shows and asks, over `/run/forge-recovery/ui.sock` (that user's alone). No network, no capabilities, and `/data`, `/boot/efi` and the card are out of its sight |

The screen offers **Try again** (both slots get fresh tries, then a restart; nothing else changes), **Reinstall from the card** (a signed `.raucb` in the card's top folder, for this console, at the factory version or newer: going back to the factory version is allowed), **Forgot the PIN** (the recovery code sets a new PIN, and only the PIN), **Last start's log**, **Factory reset** and **Restart**.

**What each needs.** Try again and Restart need nothing. Reinstall and the log need the adult PIN, and wrong tries count in the same lock as the launcher's, because it is the same record. A factory reset takes the PIN or the recovery code. A console with no PIN set erases after A is held for 3 seconds. When the data partition can't be read even after `e2fsck -p` and then `e2fsck -y`, nothing can be checked, so erasing (after holding A) is all recovery offers. A repair that lets it mount is a normal mount, and the PIN still applies.

**The recovery code** is 16 digits, made in adult Settings with the PIN and shown there once. The guard keeps only a PBKDF2 hash (the PIN's own scheme, with its own lock that survives a restart). It is never logged, never in a kid view and never sent anywhere.

**Factory reset.** From the launcher (adult, PIN, no game running, half the battery or the charger), the guard starts `forge-factory-reset.service`, a fixed root unit that only sets `FORGE_RECOVERY=reset` and restarts. Recovery does the erasing: the request stays set until the end, so a power cut carries on at the next start. It unmounts `/data`, runs `blkdiscard` and reads the partition back in 66 places; if the storage refused the discard or anything read back isn't zero, it writes zeros over the whole partition. Then `mkfs.ext4`, a note of how it erased (`/data/recovery/reset.json`: `discard` or `zero-fill`), the request cleared and both slots marked good. The console starts at first setup with the same system.

**Logs of failed starts.** When a system doesn't come up, `boot-failed` saves the app's, the guard's and the AI service's last lines to `/data/forge/boot-log/` (root's, 0700, the newest three), through `/usr/share/forge/scrub-log.sed`, which takes out anything that looks like a key, a token, a PIN or a code. Recovery scrubs them again before showing them, behind the PIN.

## The tests

`os/scripts/vm.py` starts the image in QEMU without a window and works through the serial console.

- **Boot** (`test-boot.sh`): the image boots into adult mode, the app runs as `forge-adult` and nobody else, the guard is up, the system partition is read-only, every data folder has its owner and mode, no program is setuid, the system is marked good, nothing listens on the network and no service failed. Saves a screenshot to `~/forge-os/out/<target>/shots/boot.png`.
- **Wall** (`test-wall.sh`), the proof for kid mode:
  1. As the adult's user: sets a PIN, saves a made-up AI key, stores two games and two ROMs and approves one of each, then switches to kid mode. (The ROM is a tiny NES program the test writes itself.)
  2. Kid mode is up and every app process is `forge-kid`. As that user, reading the adult's folder, the guard's folder and the ROM folder all fail, and so does changing the kid's ROM folder; nothing it can read anywhere holds the key or the unapproved game. It can't open the adult's sockets, or the socket the guard gives the keys out on. Its own socket refuses the keys, the settings, the history, changing an approval, changing the PIN, and the unapproved game. The AI service ignores a kid request that claims to be an adult's and names its own key. The app and the guard have only a loopback device; the AI service has the network.
  3. Five wrong PINs are refused and lock the PIN; the device stays in kid mode.
  4. The approved game is started from the launcher with the keyboard. RetroArch runs as `forge-kid` inside bubblewrap, in a network namespace of its own with only loopback, sees that one game and nothing of the adult's, the guard's or the app's, and the screen shows the game's picture. Esc goes back to the launcher.
  5. The right PIN brings the adult session back.
  6. A second child gets lists of their own.
  7. Imports (session 20). The VM has an SD card slot; the card images are made with the build's own `mkfs.vfat` and `mcopy`. The card is mounted read-only and only the adult's user can read it; the adult imports from it by keyboard; nothing is approved for any child; a ROM approved, deleted and imported again under the same name is approved for no child; the card is pulled in the middle of a large copy and nothing half-written remains; files come from the stand-in Forge Home and no copy stays anywhere but the ROM folder; the kid's sockets, user and session get none of it.

  Screenshots go to `~/forge-os/out/<target>/shots/wall-*.png`.
- **Update** (`test-update.sh`): builds three bundles (older, newer, broken), makes bad copies of the newer one, checks that a release keyring refuses the dev-signed bundle, then works through the **Updates** screen by keyboard:
  1. the kid's and the AI service's guard sockets are refused every update request;
  2. from a stand-in Forge Home: a bundle signed with another key, a file of random bytes, a truncated bundle and an older version are each refused on screen, and nothing changes (the older one by hand too);
  3. a good update from the microSD card installs; a reboot before Restart starts the old system; Restart starts the new one, which is marked good, and the guard still has what it was told before;
  4. a bad update (a build whose app never starts, `build.sh --broken`) from Forge Home installs, the device tries it, gives up, and is back on the good system with the screen saying so;
  5. kid mode shows nothing of it.

  Screenshots go to `~/forge-os/out/<target>/shots/update-*.png`.
- **Recovery** (`test-recovery.sh`, session 22): uses the update test's bundles (or builds them) and a card holding a good, an older, a wrongly signed and a garbage bundle:
  1. the kid's and the AI service's guard sockets are refused the reset and the recovery code, and no user can start the reset unit; the adult makes a recovery code, kept in a root-only file inside the VM so it never crosses the serial console; three wrong PINs erase nothing; the console goes to kid mode;
  2. the recovery buttons start recovery: the factory system, read-only; no guard, AI service or session; the screen runs as `forge-recovery` with only loopback and no view of `/data`; the kid's user can't reach the helper;
  3. two more wrong PINs in recovery lock the PIN, which is the launcher's own lock;
  4. the wrongly signed, garbage and older bundles, and a path that isn't on the card, are refused;
  5. Try again, pressed on the screen, starts the system in kid mode with not one of the guard's records changed;
  6. the recovery code sets a new PIN, and only the PIN's record changes; the code is in no log; the old PIN no longer leaves kid mode and the new one does;
  7. both slots made to fail land in recovery (`failed`); a broken superblock is repaired and the PIN is still asked; the good bundle is reinstalled from the card and its slot starts;
  8. a factory reset from the launcher goes through recovery and back to first setup; a marker written before is nowhere on the raw partition afterwards, and the test prints which erase ran;
  9. a data partition that fsck can't save is called damaged; only erasing is offered, after holding A; the console starts at first setup.

  Screenshots go to `~/forge-os/out/<target>/shots/recovery-*.png`.

CI does not build images. `tests/os.test.ts` checks what must stay true without a build: the three users can't log in; both sessions run as their own user with no network, no capabilities and writes only to their own data; the guard is root with two capabilities and no network; each socket belongs to one user; only the AI service keeps the network; RetroArch is built without networking and every retro package is pinned by sha256; the release variant has no console, no login and no socket test tool; the Electron version matches; only a signed bundle format is accepted; no key is in the tree; and (session 22) recovery is its own partition RAUC never writes, both boot scripts end in recovery and never in a loop, no normal unit runs in recovery, the recovery helper has no IP sockets and the screen nothing but its socket, the reset unit is fixed and only sets the request, and the saved boot logs are scrubbed, root's and out of the kid's sight.

## Claude Code's program (session 23)

`os/package/forge-claude` installs `/opt/forge/claude/claude` from Anthropic's npm package for the target, at the Agent SDK's version and with the sha512 in `pnpm-lock.yaml` (`tests/os.test.ts` keeps them equal). It is not stripped (that would destroy it). It made the image much bigger: the x86-64 system is now about 870 MB in its 1024 MB filesystem, the compressed recovery system 380 MB of its 512 MB partition (was 246) and an update bundle 388 MB (was 254). There is room, but not for another program that size. Only `forge-ai` has a use for it: the service's unit names it and gives it a memory folder for the sign-in while in use. It is Anthropic's program under Anthropic's terms, so an image that holds it isn't to be handed on (see [ai-providers.md](ai-providers.md)). `pnpm os:test <target> wall` signs in with a stand-in program, and gives the real one a made-up sign-in to see it told as ended.

## Files

- `os/configs/`: Buildroot settings, one shared file and one per target. `build.sh` fails if any setting does not take effect.
- `os/board/forge/`: files added to the system (`rootfs-overlay/`: systemd units and helper scripts), the disk layouts, the boot scripts (`boot.cmd` for U-Boot, `grub.cfg`), kernel and U-Boot settings, and the two scripts Buildroot runs (`post-build.sh`, `post-image.sh`).
- `os/package/`: `forge-electron`, `forge-app`, `forge-claude`, `forge-retroarch` and one `forge-libretro-*` package per emulator core.
- `os/scripts/`: setup, build, run and the tests. A dev image also carries `guardctl.mjs`, which sends one request to a Forge socket; the wall test uses it and a release image doesn't have it.
- `os/VERSION`: the image version.

## Not done yet

- **Verified boot** (a signed boot chain and a system partition that is checked as it is read): Phase 1. The root of trust is in the RK3588 hardware, so it can't be built or proved in a VM. Updates are signed today; the boot chain is not. Until then the wall holds against the kid's user and a broken-into app, not against someone who takes the storage out.
- **The secret the AI keys are encrypted with** is a file only root can read. It moves to the hardware's secure storage in Phase 1.
- **The kid time limit is counted by the app.** The guard keeps the minutes used, so a kid session can't reset them, but a broken-into kid app could stop counting. The wall is about data, keys and the network.
- **The real device:** its bootloader build, GPU driver, screen, buttons, sound, and a data partition that grows to fill the storage. Phase 1, on the dev board. RetroArch's sound and the device pad's button codes can't be proved in a VM (it has no sound card and no pad).
- **N64, Dreamcast and PSP cores** need the real GPU driver: Phase 1.
- **The talk button** is not in the device app yet (it works in the simulator): it needs the dev board's mic.
- **Typing on the device:** the launcher has its own on-screen keyboard (session 23b), for the Claude sign-in's code, API keys and every other text field.
- **An update server** and the release signing key: see Updates.
- **Recovery on the device** (Phase 1): U-Boot reading Select, L and R on the board's GPIOs (the VMs use the `FORGEKEYS` disk), the battery level in recovery (the helper has none to read in a VM), reinstalling from a PC over USB-C, and the backup to microSD before a reset (later; see [install-and-recovery.md](install-and-recovery.md)).

## Before AI-written code runs on the device

**Required, and not done yet.** Two child processes of the AI service run code the AI wrote: the playtest child and, from session 15, the painter child (it runs both the painting and the sculpting code). On a PC each runs under SES with nothing of the host in reach, with no keys in its environment, and with limits on time and memory. On the device both must also run **inside bubblewrap**: no network, the system read-only, nothing of `/data`, one process, as RetroArch does. Until that is wired up and proved by `pnpm os:test <target> wall`, games must not be made on a real console. The packaged app (`device/scripts/build.ts`) doesn't bundle the two child entry files yet either, so that has to come first.

Both children are started by one function, `startSandbox` in `ai-service/src/sandbox/launch.ts`, so it is one change. A child talks to the service over its parent's IPC channel only.
