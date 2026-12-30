# Session 22 plan: recovery mode and factory reset

Written 2026-12-29. **Approved the same day with the recommended answers and six additions** (section 12). Row 22 of [../game-quality-plan.md](../game-quality-plan.md). It follows the owner's plan in [../install-and-recovery.md](../install-and-recovery.md). Kid mode stays the strict default: a kid can reach the recovery screen, as anyone holding the console can, but it does nothing for them without the adult PIN, except try the system again.

## 1. What exists

- Slots A and B, signed RAUC updates, and mark-good once the launcher answers (session 9). An update is installed by fixed root units that the guard starts, and only Restart makes the new slot active (session 21).
- **When both slots have failed, neither bootloader gives up.** U-Boot's `boot.cmd` hands every slot 3 fresh tries and resets. GRUB's `grub.cfg` hands every good slot its try back and starts A. A console whose two systems are both broken goes round forever. This is where automatic recovery fits in.
- The PIN service (`shell/src/pin.ts`): PBKDF2, 5 wrong tries, then a lock of 30 s that grows to 15 min. The record lives in the guard's store (`/data/forge/guard`, root only), and the lock survives a restart.
- Everything of the owner's is on `data` (`/data/forge/{guard,adult,kid,roms,bios,kid-roms,update}`, `/data/rauc`). The boot partition holds only the bootloader and its state. The system slots are read-only.
- A new console has no PIN and starts in adult mode. That is the state a reset has to return to. There is no separate first-setup screen; the launcher with no PIN, no children and no games *is* first setup.

## 2. The recovery system

**A read-only copy of the factory system, in a partition of its own, started for recovery.** Recommended (question 1).

- Buildroot also writes the target as a squashfs (`BR2_TARGET_ROOTFS_SQUASHFS`, gzip). It is about 250 MB: the bundle is 252 MB. That squashfs is written to a new partition, `recovery` (512 MB), which no update ever touches: it is not a RAUC slot, and genimage and the future PC flashing tool are the only writers.
- It is the same tree as the slots. The bootloader starts it with `root=PARTLABEL=recovery rootfstype=squashfs ro rauc.external forge.recovery=<why> systemd.unit=forge-recovery.target`. `rauc.external` tells RAUC the console booted from outside both slots, so both slots count as inactive and either can be written.
- So recovery reuses the guard's own PIN code and lock, the launcher's look and fonts, Electron under `cage`, RAUC and the VM test tools. There is no second build and no second PIN implementation. The price is size (about 250 MB, not the "tiny" of the owner's text) and the fact that recovery stays the factory version forever. That is what recovery should be: as good as on day one.
- If the bootloader can't read a kernel from squashfs, the recovery kernel goes on the boot partition (`recovery/Image`, `recovery/bzImage`), and the root stays the squashfs. U-Boot needs `CONFIG_FS_SQUASHFS` and GRUB its `squash4` module; both read gzip.

**What runs in recovery** (`forge-recovery.target`; the guard, the AI service, both shells, mark-good and the boot watchdog are not started):

| Program | User | Network | Reaches |
| --- | --- | --- | --- |
| `forge-recovery-helper` (Node, like the guard) | root | none | `/data` (it mounts it itself: fsck, then read-write), the boot partition, the slots, the microSD card (read-only, at a mount of its own), RAUC |
| The recovery screen (Electron under `cage`) | `forge-recovery` (new; no password or shell) | none (loopback only) | Nothing under `/data`, `/boot/efi` or the card. It talks only to the helper's socket `/run/forge-recovery/ui.sock` (systemd-made, owner `forge-recovery`, 0600) |

The screen sends button presses and typed PINs; the helper decides everything. The same wall pattern as the guard: who is asking is the socket.

## 3. Getting into recovery

The bootloaders check four things, in this order:

1. **A reset request** in the bootloader environment (`FORGE_RECOVERY=reset`, written only by the root unit of section 5) → recovery, which wipes the data.
2. **The buttons held at power-on** → recovery. On the device: **Select + L + R**, held while switching on (question 5), read by U-Boot's `button` command from the device tree's GPIO or ADC keys. That can only be proved on the dev board (Phase 1).
3. **The normal slot choice**, as today. **When no slot has a try left → recovery**, with `forge.recovery=failed`. That replaces both loops. Slot tries are not touched by a recovery boot.
4. **If recovery itself won't load** → the old behaviour (fresh tries for both slots, then reset). So a damaged recovery partition never leaves the console worse off than today.

GRUB's slot entries also get an explicit `boot`, then `reboot` if the kernel won't load, as U-Boot already does. Without that, GRUB goes back to its menu and starts the same broken entry again.

**In the VMs.** No VM can hold a button down at power-on. The two VM boot scripts read a stand-in instead: a small extra virtual disk labelled `FORGEKEYS` holding a file `held` (U-Boot: `load virtio 1:1 … held`; GRUB: `search --label FORGEKEYS`). `vm.py --hold` attaches it for one boot. This is VM-only: device boot scripts (Phase 1) read the real buttons. On an x86-64 PC, a USB stick with that label would open recovery too. That gives nobody anything (section 4), and it is written down as a VM limit.

**x86-64 has one try (GRUB).** One interrupted boot of the only good slot lands in recovery, where "Try again" fixes it. Both slots are good after any update, so this needs both to fail. It stays as it is; the target is a VM.

## 4. What recovery offers

The first screen says why it is there ("The system didn't start", "Recovery", or "Erasing…" for a reset request) and shows the version of each slot and of recovery.

| Choice | Needs | What it does |
| --- | --- | --- |
| **Try again** | nothing | Gives both slots fresh tries (`rauc status mark-good` on each) and restarts. It can't harm anything, so a kid may press it |
| **Reinstall the system** | adult PIN (none when no PIN is set) | Lists `*.raucb` in the card's top folder (name and size only). The chosen bundle is copied to `/run/forge-recovery/` (root's, in memory); `rauc info` checks the signature against the recovery keyring and the `compatible`. The version must be at least recovery's own (`min-bundle-version` in its `system.conf` is the factory version), so **going back to an older good version is allowed here, never below the factory one** (question 6). Then `rauc install`, `mark-active` on the slot it wrote (fresh tries), and Restart. Data is kept |
| **Factory reset** | adult PIN, or the recovery code (section 6) | Section 5 |
| **Last start's log** | adult PIN | The log lines `boot-failed` saved from the last failed starts (see below). View only |
| **Restart** | nothing | Restarts. A pending reset request is not cleared by this |

- Wrong PINs in recovery count in **the same lock** as the kid screen's, because recovery uses the guard's own record and PIN service. So recovery is no better a place to guess the PIN: 5 tries, then the lock, which also holds once the system is back. A test proves it.
- Reinstall and reset need 50% battery, unless on the charger (session 21's rule).
- Without the PIN or the code, the screen says the only way left is a full reinstall from a PC (Phase 1, `pnpm device:flash` in Maskrom mode), which erases everything.
- **Logs.** `boot-failed` already prints the shell's last lines on a dev image's serial port. It now also keeps the last 60 lines of each of its last 3 failures in `/data/forge/boot-log/` (root, 0700) on every variant. Nothing logs secrets (hard rule 4), but game titles could say something about the family, so the lines are behind the PIN.
- If `/data` won't mount even after fsck, the screen says so. Reset is then allowed **without** the PIN, after holding A for 3 seconds (question 3). Nothing is readable to protect or lose, and the kid's user can't damage the partition: the wall test proves it can't write raw disks or the guard's files. If `/data` mounts but the PIN record is damaged, the PIN can't be checked, so the recovery code or a PC is needed.

## 5. Factory reset

**Two ways in, one way it happens.**

- **From the launcher** (adult mode only): Settings → **Factory reset** → a screen listing what goes → the adult PIN (with no PIN set, hold A for 3 s instead) → the shell asks the guard `reset.factory {pin}`. The guard checks the PIN with the usual lock and starts `forge-factory-reset.service`. That is a fixed root unit like session 21's two, with no network and nothing passed to it. It writes `FORGE_RECOVERY=reset` (`fw_setenv` / `grub-editenv`) and reboots.
- **From recovery**: Factory reset → the PIN or the recovery code → the same request, written by the helper.

Recovery then wipes. Nothing has `/data` open there, so it is one plain step for both ways in, and the request survives a power cut part-way through:

1. Unmount `/data`, `blkdiscard` the partition (where the storage supports it; the VM's does), then `mkfs.ext4 -L data` with the image's options.
2. Clear `FORGE_RECOVERY`. Give both slots fresh tries. Restart.
3. The system boots. `prepare-data` makes the folders as on a new console. The guard finds no PIN and starts adult mode with no children: first setup.

**Wiped (the whole data partition):**
- The PIN, the recovery code, the mode, settings, approved lists, history and kid time.
- Every child's record, player PIN, games, saves, drawings and builds.
- The AI keys and the secret they are encrypted with.
- The home PC pairing.
- Art stamps, the budget and spend.
- The adult's games, saves, builds and covers.
- ROMs, BIOS files and the kid's ROM links.
- The app's own config and cache in both modes, Wi-Fi networks when the device has them.
- The update staging, its record, RAUC's slot records (`/data/rauc`) and the saved boot logs.

**Kept:**
- Both system slots as they are (the same version, so a reset is not a downgrade).
- The recovery partition.
- The bootloader and its slot choice.
- The image's update certificate.
- The built-in games, which live in the system.

**Kid mode.** A kid can't ask for a reset from the app:
- The launcher shows no entry in kid mode.
- The shell's `ACCESS` and the guard's `GUARD_ACCESS` list `reset.factory`, `recovery.code.*` and `recovery.log` for `adult` only.
- The kid's user can't start the unit: no D-Bus policy, and `systemctl start` as `forge-kid` is refused.
- The kid's user can't reach the boot partition (`umask=0077`, root only), so it can't write the request.

In recovery a kid has the buttons, as anyone holding the console does, but not the PIN or the code.

## 6. A forgotten PIN

Holding the buttons proves someone is holding the console. It doesn't prove that someone is an adult, so it can't replace the PIN. Recommended (question 2):

- **A recovery code**: 16 digits, made by the guard when an adult sets or changes the PIN, shown once ("write this down"), and kept as a PBKDF2 hash with its own lock (`recovery.code.make {pin}` makes a new one from Settings). It works **only in recovery**: it lets an adult **set a new PIN and keep everything**, or reset. It is digits so the PIN pad can type it.
- With neither the PIN nor the code, **a full reinstall from a PC**, as the owner's plan says. It needs a computer, a cable and the Maskrom button (Phase 1). It erases everything, so nothing of the adult's is exposed, and an adult sees at once that it happened.
- A console that already has a PIN has no code until the adult makes one. Settings shows "No recovery code yet" in adult mode.

## 7. Release and dev images

- **dev**: recovery has root on the serial console, like the system, and the socket test tool (`guardctl.mjs`, which already takes a socket path) for the VM tests.
- **release**: no console and no login in recovery either; no test tool. The recovery partition holds the release system, with the release certificate only.
- The `FORGEKEYS` stand-in is in the VM boot scripts of both variants, since both are VM images; device boot scripts read the buttons.
- `tests/os.test.ts` checks:
  - recovery's units have no network;
  - the screen's user can't reach `/data`;
  - `recovery` is not a RAUC slot;
  - both boot scripts end in recovery and not in a loop;
  - a release recovery has no console;
  - no key is in the tree.

## 8. What changes

- `os/`:
  - Both genimage layouts gain `recovery` as partition 4; `data` becomes partition 5 and is still found by label.
  - The squashfs build, `boot.cmd`, `grub.cfg` and the U-Boot fragment (`CONFIG_FS_SQUASHFS`, `CONFIG_CMD_BUTTON`).
  - New units: `forge-recovery.target`, the helper and its socket, the screen's `cage` unit, `forge-factory-reset.service`.
  - `boot-failed` saves its log; `prepare-data` makes `/data/forge/boot-log`.
  - `users.table` adds `forge-recovery`.
- `device/`:
  - `src/recovery/`: the helper's logic, with paths and commands passed in so it can be tested.
  - `helper/recovery.ts`: the root entry.
  - `recovery/`: the screen page, reusing the launcher's theme and PIN pad.
  - A dev page with a stand-in helper, for screenshots at 1280×720.
  - The build bundles both.
- `shell/`:
  - The guard's `reset.factory`, `recovery.code.make`, `recovery.log` and the code record.
  - `ACCESS` entries.
  - The Settings screens: Factory reset, and Recovery code.
- Docs in the same commits: CLAUDE.md, `decisions.md`, `design.md`, `os-image.md`, `install-and-recovery.md` (built, plus Select+L+R wired to SoC GPIO on the schematic checklist) and `architecture.md`.

Order of commits: the partition and bootloaders (recovery boots to a console) → helper and screen → guard, shell and the reset unit → saved boot logs → the VM test → docs.

## 9. Tests

**Unit (Vitest)**:
- The guard refuses `reset.factory`, `recovery.code.make` and `recovery.log` on the kid and AI sockets, and refuses a wrong PIN with the lock.
- The shell refuses them in kid mode.
- The helper:
  - shares the PIN lock;
  - accepts the code only in recovery;
  - refuses reinstall without the PIN when one is set;
  - refuses a version below the factory one, a wrong `compatible`, an unsigned or cut-short bundle, and a link in place of a file;
  - wipes on a reset request and clears it only once done;
  - allows a reset without the PIN only when `/data` won't mount.

**`pnpm os:test <target> recovery`** (new `test-recovery.sh`; it reuses the update test's bundles when they are there):

1. **Set up, as the adult**: a PIN and its recovery code, a made-up AI key, a pairing from the stand-in Forge Home, two games and two ROMs, a second child with a save, one approval each. Write marker strings into a game and a save.
2. **Kid refused**: in kid mode, the kid's and AI's guard sockets refuse every reset and recovery request, `systemctl start forge-factory-reset` as `forge-kid` is refused, `/boot/efi` can't be read, and the kid's Settings has no entry (screenshot).
3. **Buttons → recovery**: boot with `--hold`. The recovery screen is up (screenshot). The screen runs as `forge-recovery` with loopback only and no `/data`. The slots' tries are unchanged.
4. **The lock is shared**: 5 wrong PINs in recovery are refused and lock it. Back in the system, the guard reports the PIN locked.
5. **Bad bundles refused in recovery**, on screen by keyboard, from a card: wrong key, random bytes, cut short, older than the factory version. Both slots are unchanged (their checksums).
6. **Double-slot failure → recovery**:
   - In recovery (dev console), damage both slots' kernels. Restart without `--hold`.
   - The console tries each slot, runs out of tries and lands in recovery by itself, with "The system didn't start".
   - Reinstall the good bundle with the PIN. The system boots and is marked good, the PIN and markers are still there, and the other slot is still broken but out of the way.
7. **Factory reset from the launcher**, by keyboard with the PIN. The console reboots, recovery erases, the system boots to first setup: adult mode, no PIN, no children, no games, ROMs, key or pairing.
   - A scan of the raw data partition finds none of the marker strings.
   - Both slots and the version are unchanged.
8. **Forgotten PIN**: set up a PIN again and boot with `--hold`.
   - A wrong code is refused; the right one sets a new PIN with the data kept.
   - Then reset with the code reaches first setup.
   - With neither the PIN nor the code, reset is refused and the screen names the PC reinstall.

Then `boot`, `update` and `wall` again: the partition layout changed under them. Screenshots go to `~/forge-os/out/<target>/shots/recovery-*.png` and are copied to `.forge/shots/recovery/`, with the adult Settings screens from `pnpm launcher` and the recovery dev page.

x86-64 first. aarch64 after, if the time allows, since it is several times slower. One build or VM job at a time, below normal priority, at most 6 cores, and only with more than 4 GB of memory free. `pnpm check` with 2 workers.

## 10. Not this session

- Reinstall from a PC over USB-C, Maskrom, `rkdeveloptool`, SPI flash and real buttons: the dev board (Phase 1).
- Backup of games and saves to microSD (question 4).
- Updating recovery itself, or a recovery that trusts a rotated key. Recovery keeps the factory keyring, so if the factory key is ever retired, recovery can only reinstall bundles that the old key signed. Reflashing recovery is the PC tool's job.
- Verified boot (Phase 1).

## 11. Questions for the review

1. **Recovery as a squashfs copy of the factory system** (about 250 MB, the same code for the PIN, the look and RAUC)? Recommended yes. The other choice is a truly tiny kernel-and-initramfs system with a text screen in C, which needs a second PIN implementation and a second build.
2. **A forgotten PIN**: a 16-digit recovery code, shown once, usable only in recovery, plus a full PC reinstall as the last way? Recommended yes. The other choices: a PC reinstall only (the owner's text, strictest; a forgotten PIN loses everything), or holding the buttons with a waiting period (not recommended: a kid has the buttons and the time too).
3. **`/data` won't mount at all**: allow reset without the PIN after holding A? Recommended yes (nothing readable, and a kid can't cause it from software). The other choice: a PC reinstall only.
4. **Backup to microSD**: leave it for a later session that also restores? Recommended yes. A backup needs a restore that knows children, approvals and owners, or it gives false comfort. The other choice: backup only, now.
5. **The combo**: Select + L + R held at power-on? Recommended yes. On the board, those three need wiring to SoC GPIO so U-Boot can read them, and they must not clash with Rockchip's own ADC recovery key, which starts its USB download mode.
6. **Reinstall may go back to any signed version at or above the factory one, with the PIN**? Recommended yes. The other choice: never below the newest ever installed, which needs a record outside `/data` and blocks the "go back to the last good one" case.
7. **A reset from the launcher reboots and erases in recovery**, not in the running system? Recommended yes: one wipe path, nothing holds `/data`, and it survives a power cut part-way through.

## 12. Decided

All seven recommended answers in section 11 are accepted. The review added six rules:

1. **A wipe that really erases.** After `blkdiscard`, recovery reads the partition back in sampled places. If `blkdiscard` failed, isn't supported, or the discarded blocks don't read back as zeros, recovery zero-fills the whole partition before `mkfs`, which is slow but sure. The helper records which path ran, `discard` or `zero-fill`. The VM's raw-partition marker scan must pass on either path, and the test report names the path.
2. **Recovery changes only what was chosen.** Try again, reinstall and restart never touch the mode, settings, children or approved lists, so a console that was in kid mode comes back in kid mode. Setting a new PIN with the recovery code changes only the PIN record and its lock. A unit test compares every guard record before and after. A VM step checks that kid mode comes back after Try again.
3. **The recovery code is a secret.**
   - It is never logged, never printed on the serial console, never shown in a kid view and never written to the boot logs.
   - Only its PBKDF2 hash is kept.
   - It is shown once, in adult mode only, in the answer to the request that made it.
   - Its lock is stored like the PIN's and survives a restart.
4. **A `/data` that won't mount** is decided only after fsck was tried and the mount still failed. A one-off fsck repair after which the partition mounts counts as a normal mount, so the PIN still applies. A unit test pins that boundary.
5. **The saved boot logs** stay behind the PIN. `boot-failed` scrubs anything that looks like a key or token (`sk-…`, `xai-…`, long hex or base64 runs, `Bearer …`, `key=`/`token=` values) before saving. A test feeds a fake key through the scrubber.
6. **aarch64**: the recovery test runs there if it is practical; if not, the report says so plainly.

## 13. Built

Done on 2026-12-29: everything in sections 2 to 9 and the six rules of section 12. Where each part lives is in [os-image.md](../os-image.md#recovery-and-factory-reset-session-22) and [architecture.md](../architecture.md).

**Tests.**

- **Unit tests.** `device/src/recovery/` has 30: the fsck boundary, that only the chosen records change, the shared PIN lock, refused reinstalls, both erase paths, no answer before the data check, and that the code never appears in an answer or a log. The scrubber runs the image's own `sed` rules on a fake key. `shell/src/guard/reset.test.ts` and `shell/src/reset.test.ts` add 13 more. `tests/os.test.ts` checks the image's recovery rules.
- **x86-64.** `boot`, `wall`, `update` and `recovery` pass on the same final image. The factory reset took the **discard** path: discarded blocks read back as zeros, and no marker was left on the raw partition.
- **aarch64.** `boot`, `wall` and `update` pass, and U-Boot's three tries and rollback still work with the new `boot.cmd`. The recovery test passed sections 1 to 7 and started section 8, the factory reset. Recovery erased by **zero-fill**, because the VM's disk ignores discards. The console then came back at first setup. After that start the VM's serial console took no input, so the test could not go on, and the cause was not found. QEMU's own screenshot shows first setup. After a restart, a check by hand found `reset.json` saying `zero-fill`, no marker anywhere on the raw partition, and the test's files gone. Section 9, a data partition fsck can't save, did not run on aarch64; it passes on x86-64.

**Found on the way, and fixed.**

- The helper used to answer before its data check finished. A held reset sent during a slow fsck would then have been let through without the PIN. Now no request is answered until the check is done, and a unit test holds that.
- The recovery screen waited for Electron's `ready` at the top of its file. `main.mjs` waits for that file, so the screen never opened. Its window is now opened inside `main()`, as the launcher's is, and a test guards both.
- Buildroot doesn't rebuild GRUB or U-Boot when only their modules or fragment change, so the images had neither squashfs nor search. `build.sh` now starts the bootloader over when those change, as it already did for the kernel.
- The VM harness:
  - the keys disk is rewritten in place, so QEMU sees the change;
  - the keys disk gets a boot index, so the firmware connects it;
  - the recovery socket is stopped along with the helper;
  - a restart is not waited on for an answer.

**Still open.**

- Why the aarch64 serial console stopped taking input after the reset.
- The real buttons, battery and USB-C reinstall need the board (Phase 1).
- Backup to microSD before a reset comes later.
- The test's "other key" certificate warns that it expires within a month. It is only ever refused, but it should be remade with a longer life.
