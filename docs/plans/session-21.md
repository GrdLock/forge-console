# Session 21 plan: the updates screen

Written 2026-12-28. **Approved the same day with the recommended answers** (section 10). Row 21 of [../game-quality-plan.md](../game-quality-plan.md). This is the one path from the network to a root install, so it adds as little as it can.

## 1. What exists

- RAUC 1.15.2, signed `verity` bundles, A/B slots, mark-good only once the launcher answers, rollback (`pnpm os:test <target> update`).
- RAUC is built **without** its D-Bus service (`BR2_PACKAGE_RAUC_DBUS` unset): no bus name, no policy, so only root can install. It stays that way.
- The adult app has `/data/forge/adult` and no network. `forge-ai` has the network and nothing under `/data`. The guard is root with two capabilities, a read-only system and no raw disks: it **cannot** run `rauc install` itself, but it already runs `systemctl` with fixed unit names.
- A bundle is about 240 MB.

## 2. Who does each step

| Step | Who | How |
| --- | --- | --- |
| Find and fetch | `forge-ai` | As session 20's import: the adult app asks for the offered list and for pieces of at most 1 MiB (`home.files`, `home.piece`). The AI service keeps nothing and gains nothing |
| Store | adult app, `forge-adult` | `/data/forge/adult/updates/bundle.raucb.part`, resumable, renamed when whole. In a 0700 folder the kid's user can't open and its session can't see |
| Verify and install | root, `forge-update-install.service` (new, oneshot) | Started by the guard on the adult's request. No network |
| Activate and restart | root, `forge-update-restart.service` (new, oneshot) | Started by the guard on the adult's request |

`forge-update-install` runs a small Node helper (`device/helper/update.ts`) with **no arguments**: every path is fixed.

1. Opens the adult's file with `O_NOFOLLOW`, checks it is a regular file under the size cap and that there is room, and copies it to `/data/forge/update/staged.raucb` (root, 0700). The adult's copy is deleted. **What is verified is what is installed**: nothing but root can change it.
2. `rauc info` on the copy: signature against the image's keyring, `compatible`, version, description. Any failure deletes the copy.
3. Refuses a version that is not newer than the running one.
4. `rauc install`, then deletes the copy and records the result.

No new setuid program, D-Bus policy, socket or listener: the guard's three sockets are the only way in, and it passes nothing to the units but their names. A broken-into adult app can at most ask for a **signed, newer** bundle to be installed and the device to restart. A broken-into AI service can at most feed bytes that fail verification.

**The slot is not made active by installing** (`activate-installed=false`). Only **Restart** runs `rauc status mark-active other` and reboots. Switching off, a flat battery or a crash before that starts the old system, so the new one starts only when an adult says.

### Caller tables

- Guard (`GUARD_ACCESS`): `update.status`, `update.install`, `update.restart`, all adult only; kid and ai refused. None takes a field. `mode.enterKid` is refused while an install runs.
- Shell (`ACCESS`): `update.state`, `update.check`, `update.download`, `update.cancel`, `update.install`, `update.restart`, all `adult`.
- AI service: no new op (`home.*` is already refused on the kid socket).

## 3. Signature, versions, keys

- RAUC checks the signature **before anything is written to a slot**. Nothing from a download, a file name or a list is trusted: version and notes are read from the signed manifest (`[update] version`, `description`).
- **Downgrades are refused twice**: by the helper (must be newer), and by RAUC itself (`min-bundle-version=<running version>` in `system.conf`, which also covers a hand-typed `rauc install`). There is no "allow downgrade" on the device; going back is recovery's job (session 22). Versions are `MAJOR.MINOR.PATCH`; the update test's `0.9.0-update` becomes `0.9.1`.
- `use-bundle-signing-time=true`: an offline device with a wrong clock must not refuse a good bundle.
- **Keys.** An image trusts only the certificate it was built with, so a dev image refuses release-signed bundles and the other way round. The keys stay outside the repo. `build.sh` gets `--keys <folder>`; a `release` build needs one and refuses the development certificate. Rotating a key is an update whose keyring holds old and new. Making the real release key is Phase 1.

## 4. Where updates come from

All three end as the same staged file and go through the same checks.

1. **Forge Home** (built): the owner adds the `.raucb` on the Send page, which already serves any file. No helper change. Before download the screen can show only its name and size; the signed version and notes appear after.
2. **microSD** (built, cheap): `*.raucb` in the card's top folder, through the adult's read-only mount.
3. **An update server** (**recommended: not this session**, see question 1): nothing publishes bundles yet, and there is no release key. When there is, the shape is an adult-only `updateUrl` setting, HTTPS only, a small `latest.json` fetched by `forge-ai`, and the same pieces, staging and checks.

The Add games screen stops listing `.raucb` files.

## 5. The adult screen

**Updates**, in the adult menu, in the 17b launcher style.

| State | Shows | Buttons |
| --- | --- | --- |
| Idle | Current version | Check |
| Found | Name, size, source | Get it |
| Getting it | Progress, can be left | Cancel |
| Ready to install | Size | Install |
| Installing | Progress, "keep it plugged in" | none (the screen stays) |
| Ready to restart | New version, notes | Restart now, Later |
| After the restart | "Updated to X" | OK |
| After a rollback | "X didn't start. Still on Y; nothing was lost." | OK |
| Refused | One plain reason (not signed by Forge, older, for another device, damaged, no room) | OK |

The result is worked out from a record the helper keeps (from, to, phase) and the version running now.

## 6. Rules

- **Never during play.** The shell refuses every `update.*` action but `state` while a game or retro game is active, and the launcher shows no notice or prompt then. A download already running pauses. While installing, starting a game is refused. Nothing checks by itself.
- **Battery** (not charging): a download pauses under 20%; install and restart need 50%.
- **Kid mode** sees nothing and can trigger nothing: no menu entry, shell and guard both refuse, and the kid's user can't reach the files or ask systemd. Since a restart is only ever pressed in adult mode, no kid notice is needed.
- A build in progress carries on after the restart from its checkpoint; the Restart button says so.

## 7. What changes

- `shell/`: `src/updates.ts` (state machine, sources, rules) behind a host `Updater` interface; `ui/updates.ts`; the guard requests.
- `device/`: `helper/update.ts`, the Linux `Updater`; a stand-in one for `pnpm launcher` and the simulator.
- `os/`: two units, `/data/forge/update` in `prepare-data`, `InaccessiblePaths` for the kid, the three `system.conf` lines, `build.sh --keys`.
- Docs in the same commits: CLAUDE.md, `decisions.md`, `design.md`, `os-image.md` (the manual install now ends with `rauc status mark-active other`), `install-and-recovery.md`, `architecture.md`.

## 8. Tests and proof

- **Unit:** kid refusals (shell, guard, AI socket); refused during a game and a retro game; battery; a truncated or changed download; bad signature, wrong `compatible`, older and equal versions, a symlink in place of the bundle, no room (the helper with a stand-in `rauc`); the rollback record.
- **`tests/os.test.ts`:** the new units have fixed paths and no network; RAUC has no D-Bus service; the three `system.conf` lines; no key in the tree.
- **`os:test x86_64 update`, through the real screen, by keyboard:** a good update from the fake Forge Home (restart only after Restart; a reboot before it stays on the old slot); one from a card; wrong key, garbage, truncated and older bundles refused on the screen; a broken build rolling back and the screen saying so; kid and AI sockets refused. Then `boot` and `wall`.
- **Screenshots** at 1280×720: the adult screen's states, and kid mode's menu with nothing there.
- `pnpm check`. Build jobs one at a time, at most 6 cores, below normal priority.

## 9. Questions for the review

1. **No update server this session?** Recommended: Forge Home and microSD only, until there is somewhere to publish and a release key. The other choice is to build the URL source now.
2. **New slot active only on Restart?** Recommended yes. The other choice (RAUC's default) starts the new system at the next power-on.
3. **Release builds refuse the development key** unless `--dev-key`? Recommended yes.
4. **Battery limits** 20% to download, 50% to install: all right?

## 10. Decided

1. **No update server this session.** Forge Home and microSD only. **Open:** the URL source, for when there is somewhere to publish and a release key. `UpdateSource` is the interface it implements.
2. The new system starts only when an adult presses Restart.
3. Release images carry only the release certificate. There is no override, at build time or in the running system.
4. 20% to download, 50% to install or restart, unless on the charger.

The restart itself shows a neutral "Updating" screen to whoever is holding the console.

## 11. Built

Built 2026-12-28. `pnpm os:test x86_64 update` drives the screen by keyboard from a card and a stand-in Forge Home; boot and wall still pass. aarch64 was not run.

Differences from the plan:

- The shell code is `shell/src/updates/` behind an `UpdateHost`; the root helper's logic is `device/src/update-install.ts`.
- The "Updating" screen shows only for the moment before the console reboots; the PC hosts' stand-in holds it long enough to look at.
- A console that has a PIN and has never switched modes starts in kid mode (session 9b's rule), so after Restart the result waits until an adult switches back.

Not proved in the VM, covered by unit tests only: the refusals while a game runs, the battery limits, a broken-off download, a wrong `compatible`, a link in place of the bundle and no room.
