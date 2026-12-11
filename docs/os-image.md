# The OS image

The Linux system the handheld runs: it boots straight into the Forge app and updates itself with signed A/B updates. Built with Buildroot from `os/`, for two targets, and tested in virtual machines. Phase 0, session 9.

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
5. `pnpm os:test x86_64` runs the boot test and the update test. Add `boot` or `update` to run one.

Use `aarch64` in place of `x86_64` for the ARM64 image. It has no hardware help on a PC, so everything takes several times longer.

Output, in `~/forge-os/out/<target>/images/`:

- `forge-<target>.img`: the whole disk, ready for a VM (or, later, an SD card)
- `forge-<target>-<version>.raucb`: the signed update bundle for the same system

In the x86-64 VM, the launcher after boot and a game made with the canned AI:

![The launcher in the x86-64 VM](images/os-image-launcher.png)

![A game running in the x86-64 VM](images/os-image-game.png)

## What is in the image

- **Buildroot 2026.02 (long-term support)**, pinned by version and sha256 in `os/buildroot.version`. `os/` is a Buildroot external tree; Buildroot itself is never copied into the repo.
- **systemd**, a read-only system partition, and `/var` in memory. Only `/data` is writable.
- **`cage`**, a kiosk compositor that shows exactly one app, with `seatd` for screen and input access. No desktop, no window manager, no login screen.
- **Electron**, the official build for the target, the same version the simulator uses (a test checks), pinned by sha256. The setuid sandbox helper is left out; Chromium's sandbox uses the kernel's user namespaces instead.
- **The Forge app** (`device/`, built by `pnpm device:build`) in `/opt/forge/app`, linked into Electron as its packaged app. Electron's own demo app is left out.
- Keyboard layouts and one font (DejaVu).
- **RAUC** for updates, and the kernel and bootloader for the target.

### Disk layout

| Partition | Holds | Notes |
| --- | --- | --- |
| `boot` (FAT, 64 MB) | The bootloader's files and its saved state: which slot to start and how many tries are left | The only place boot state lives |
| `rootfs_a` (ext4) | System slot A, with its own kernel in `/boot` | Mounted read-only |
| `rootfs_b` (ext4) | System slot B | An update is written to the slot that is not running |
| `data` (ext4) | `/data`: the app's data (`/data/forge`) and the updater's records (`/data/rauc`) | Survives updates |

### How the app runs

`forge-shell.service` starts `cage` with Electron on the first screen at boot. It runs as the user `forge`, which has no password, no login shell and no admin group. systemd takes away everything it does not need: it can't gain privileges, has no capabilities, sees the system read-only and can write only to `/data/forge`, which only it can read. Games still run in their own sandboxed renderers inside the app, exactly as in the simulator.

Nothing on the device accepts a connection from the network: no SSH, no print server (CUPS comes along as a library Electron needs; its server and socket are removed), and name lookups only go out. The only open sockets are the resolver on the loopback address and the DHCP client. The boot test checks this.

In the VMs the screen is drawn in software, so 3D games run slowly there. The real GPU driver comes with the dev board (Phase 1).

### Dev and release variants

`os/scripts/build.sh <target> --variant dev|release`:

- **dev** (the default): root is logged in on the serial port, with no network login of any kind. The VM tests use it to look inside the running system.
- **release**: no console anywhere and no account that can log in.

Neither variant ever shows a login prompt on the screen. The VM tests need the dev variant; a release build was checked by booting it and looking at the screen (launcher up, nothing on the serial port answers).

## Updates

An update is a RAUC bundle: the new system image with a manifest, signed. The device checks the signature against the certificate in its image before it writes anything, and writes only to the slot that is not running. The running system is never changed.

A new system has to prove itself:

1. After the update the bootloader starts the new slot and counts the try.
2. When the launcher has answered its first request, the app writes `/run/forge/ready`. `forge-mark-good` sees it and tells the bootloader the system is good. Nothing else marks a system good.
3. If the app does not come up in time or keeps crashing, the device restarts. When the tries are used up the bootloader starts the old slot again, and the failed slot is marked bad. A dev image prints the app's last log lines on the serial port first, so you can see why.

An app that crashes later, after the system was marked good, is simply started again.

U-Boot (ARM64) gives a new system three tries; GRUB (x86-64) gives it one.

The signing key is made by `os/scripts/make-dev-keys.sh` in `~/forge-os/keys/` and never enters the repo; the image carries only the certificate. It is a development key. A real device gets its own, kept offline (Phase 1).

To install a bundle by hand in a dev image: copy it to `/data`, then `rauc install /data/<file>.raucb` and `reboot`. `rauc status` shows both slots.

## The tests

`os/scripts/vm.py` starts the image in QEMU without a window and works through the serial console.

- **Boot** (`test-boot.sh`): the image boots, the app comes up as the user `forge` and nobody else, the system partition is read-only, `/data/forge` is private, the system is marked good, nothing listens on the network and no service failed. Saves a screenshot to `~/forge-os/out/<target>/shots/boot.png`.
- **Update** (`test-update.sh`): builds three bundles, then
  1. installs a good update: the device restarts into slot B with the new version, marks it good, and the data is still there;
  2. installs a bad update (a build whose app never starts, `build.sh --broken`): the device tries it, gives up, and is back on the good system with the bad slot marked bad;
  3. offers a bundle signed with another key, and a file of random bytes: both are refused and nothing changes.

CI does not build images. `tests/os.test.ts` checks what must stay true without a build: the app's service does not run as root and stays locked down, the release variant has no console or login, the Electron version matches, only a signed bundle format is accepted, and no key is in the tree.

## Files

- `os/configs/`: Buildroot settings, one shared file and one per target. `build.sh` fails if any setting does not take effect.
- `os/board/forge/`: files added to the system (`rootfs-overlay/`: systemd units and helper scripts), the disk layouts, the boot scripts (`boot.cmd` for U-Boot, `grub.cfg`), kernel and U-Boot settings, and the two scripts Buildroot runs (`post-build.sh`, `post-image.sh`).
- `os/package/`: `forge-electron` and `forge-app`.
- `os/scripts/`: setup, build, run and the tests.
- `os/VERSION`: the image version.

## Not done yet

- **Separate Linux users for adult and kid mode, the AI service in its own process, and RetroArch in the image behind a network wall:** session 9b. Today the app is one locked-down user.
- **Verified boot** (a signed boot chain and a system partition that is checked as it is read): Phase 1. The root of trust is in the RK3588 hardware, so it can't be built or proved in a VM. Updates are signed today; the boot chain is not.
- **The real device:** its bootloader build, GPU driver, screen, buttons, sound, and a data partition that grows to fill the storage. Phase 1, on the dev board.
- **Talk button, Claude sign-in and retro games** are not in the device app yet (they work in the simulator).
- **Getting updates to the device** (download, a settings screen): later. Today a bundle is installed by hand.
