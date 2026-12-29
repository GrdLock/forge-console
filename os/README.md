# os

The Linux image the handheld runs: boots straight into the Forge app (`device/`), signed A/B updates with rollback. A Buildroot external tree, built for ARM64 (the device's processor type, under QEMU) and x86-64 (a fast VM). Adult and kid mode are separate Linux users behind a small root helper, and RetroArch runs in a sandbox with no network. Phase 0, sessions 9 and 9b. The full description is in [docs/os-image.md](../docs/os-image.md).

## Setup (once)

The build needs Linux. On Windows use WSL2 with Ubuntu. Install the packages (the only step that needs `sudo`), and let your user use KVM:

```sh
sudo apt-get install build-essential libncurses-dev libssl-dev bc file cpio unzip rsync wget curl git \
  xz-utils python3 dosfstools mtools qemu-system-arm qemu-system-x86 qemu-utils ovmf
sudo usermod -aG kvm "$USER"
```

Then, from the repo on the PC:

- `pnpm os:setup`: fetch Buildroot (pinned in `buildroot.version`) and make the development signing key
- `pnpm os:build <aarch64|x86_64>`: build the app, then the image. First build: one to two hours
- `pnpm os:run <target> [--fresh]`: start the image in QEMU, in a window
- `pnpm os:test <target> [boot|update|wall|recovery]`: boot test, update-and-rollback test, the kid-mode wall test, and the recovery and factory reset test (all four when none is named; recovery uses the update test's bundles)

Inside Linux the same scripts can be run directly: `os/scripts/build.sh x86_64`, and so on. `build.sh` also takes `--version`, `--variant dev|release` and `--broken`.

Buildroot, downloads, the signing key and all build output live in `~/forge-os/` (set `FORGE_OS_HOME` to move it; it must be on the Linux disk). Nothing built, and no key, is ever in the repo.

## Layout

- `configs/`: Buildroot settings (shared, and one file per target)
- `board/forge/`: system files (`rootfs-overlay/`), disk layouts, boot scripts, kernel and U-Boot settings, `post-build.sh`, `post-image.sh`
- `package/`: `forge-electron` (the official Electron build), `forge-app` (the built app from `device/dist/app`), `forge-retroarch` (built without networking) and `forge-libretro-*` (one emulator core each, pinned by commit and sha256)
- `scripts/`: `setup.sh`, `build.sh`, `run.sh`, `test-boot.sh`, `test-update.sh`, `test-wall.sh`, `test-recovery.sh`, `vm.py`
- `VERSION`: the image version
