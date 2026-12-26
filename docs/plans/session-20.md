# Session 20 plan: getting games and ROMs onto the device

Written 2026-12-25. Built as planned; where the build differs, the text below says so. Row 20 of [../game-quality-plan.md](../game-quality-plan.md). Kid mode stays the strict default: only an adult can import, and whatever is imported is in no child's approved list.

## 1. What exists

- **ROMs** live in `<roms>/<system>/`; the folder names the console (`emulator/src/systems.ts`, `scan.ts`: symlinks skipped, extensions only, no look at content). On the device that is `/data/forge/roms`, owned by `forge-adult`, 0700. In the simulator it is `FORGE_ROMS` or `emulator/roms/`. Today files are copied there by hand.
- **Approval** of a ROM is by id (`system/path`), per child, in the guard. On approval the guard hard-links the file into `/data/forge/kid-roms` (`device/src/rom-mirror.ts`).
- **Game packages** travel as one JSON file, `forge-bundle/1` (`pnpm make` writes `<id>.forge.json`). `checkPackage` checks shape, limits, hashes, data schemas, pictures, models, text and code; the shell runs it when storing and on every load (`shell/src/library.ts`). `createPackage` gives a new random id.
- **The device rule**: nothing on the device listens. The AI service (`forge-ai`) is the only program with a network, and it can't see `/data`. The adult app has `/data` and no network.
- **The pinned channel** (`home-link/`): the handheld calls Forge Home over TLS 1.3 with its token; the pairing is kept by the guard.

## 2. What can be imported

| Kind | What is accepted | Where it lands |
| --- | --- | --- |
| ROM | A single game file of a known console; or a PlayStation `.cue` with all the track files it names | `<roms>/<system>/<name>` |
| Forge game | One `.forge.json` bundle | The adult store, as an adult game |
| Zip | A container for the two above. It is **unpacked on import** and never stored | As its contents |

**Not imported:** recipes (nothing outside this repo writes them, and a recipe counts as `rated` with Strict levels without declaring anything, so outside recipes would get a trust they haven't earned), BIOS files, saves and states, anything else.

### 2.1 Type by content

A new pure module, `shell/src/import/sniff.ts`, reads magic numbers. The extension only breaks a tie and never overrides the content.

| Console | Proof in the file |
| --- | --- |
| NES | `NES\x1a` header |
| Game Boy, Game Boy Color | Header logo at 0x104; the colour flag at 0x143 picks `gb` or `gbc` |
| Game Boy Advance | Logo at 0x04 and the fixed byte at 0xB2 |
| Mega Drive | `SEGA` at 0x100 (or the interleaved `.smd` header) |
| Master System, Game Gear | `TMR SEGA` header; its region code separates the two |
| Super NES | A header whose checksum and complement agree (0x7FC0 or 0xFFC0, with or without the 512-byte copier header) |
| Nintendo 64 | The three byte-order magics |
| PlayStation, Dreamcast, PSP | `MComprHD` (chd), PBP magic, ISO 9660 `CD001`, GDI/CUE text. Where one container serves two consoles, the adult picks |
| PC Engine, and SMS or SNES files with no header | **No proof exists.** Accepted only with a known extension and a plausible size, and the screen asks the adult to confirm the console |

A file whose content says one console and whose name says another goes to the console the content says, and the screen shows that. A file that proves nothing and has no known extension is listed as "not a game file".

A bundle is anything that parses as JSON with `format: "forge-bundle/1"` and passes `checkPackage`. A newer library version than ours is refused with "made for a newer Forge".

### 2.2 Limits

| What | Cap |
| --- | --- |
| Cartridge ROMs | NES 4 MB, SNES 8, GB/GBC 8, GBA 32, Mega Drive 16, SMS/GG 4, PC Engine 4, N64 64 |
| Disc images | PlayStation 900 MB, Dreamcast 1.2 GB, PSP 2 GB |
| Bundle | 32 MB (`PACKAGE_LIMITS.bundleBytes`) |
| Zip | 2 GB on disk, 200 entries, 2 GB unpacked |
| One import | 500 items listed |
| Free space | The file plus 200 MB must be free (`fs.statfs`), checked before each item |

### 2.3 Zips

Our own small reader (`shell/src/import/zip.ts`, `node:zlib` only), reading the central directory:

- Only stored and deflate. Encrypted, zip64 and multi-disk archives are refused.
- A whole archive is refused when any entry has an absolute path, `..`, a backslash, a drive letter, a NUL or control character, or is a symlink or other special file (Unix mode bits), or when entries overlap.
- **An entry's path never becomes a destination.** Only its last name is used, cleaned (below).
- Bombs: the declared sizes are summed against the caps first; each entry is inflated with `maxOutputLength` set to its declared size, and its length and CRC-32 are checked; a ratio over 100 on anything above 1 MB is refused; a zip inside a zip is not opened.

**Names.** Printable characters only; no leading dot; no `<>:"/\|?*`; at most 120 characters; a Windows reserved name gets a suffix; the extension is rewritten to the one the content proves.

### 2.4 Duplicates

- **ROM, same name and same bytes:** "Already here", nothing happens.
- **ROM, same name, different bytes:** saved as `Name (2)`. **An import never overwrites a file.** An approved ROM therefore can't change under a child.
- **Game, same bundle** (hash of the canonical JSON without `madeIn`, recorded as `imports/<hash>` in the adult store while that game exists): "Already here". The same title with different content is a second game.

### 2.5 No half files

Staging is one folder, `<roms>/.staging/` (not a console folder, so the catalog never lists it). It has to be inside the ROM folder: on the device each `ReadWritePaths` entry is its own mount, so a rename from the adult's folder into the ROM folder would fail.

1. Copy or download into `.staging/<sha256 or random>.part`, streaming, stopping at the cap.
2. Check the whole file (content, size, hash where one was offered).
3. Make sure the destination id is in no child's approved list (section 4).
4. `fsync`, then `rename` to the final name. A bundle is stored through `library.createPackage` and its staging file removed.

Any error deletes the `.part`. Start-up sweeps `.staging/`: card copies always, downloads older than 7 days (they can be resumed until then).

## 3. microSD

### 3.1 On the device: systemd mounts, no Forge code as root

The guard stays as it is: it has no right to mount and doesn't get one.

- A udev rule picks a partition (or a whole card with no partition table) on an **SD** device (`ATTRS{type}=="SD"`, which the eMMC, type `MMC`, never is) with a `vfat` or `exfat` file system, not one of the system's own partitions, and starts `forge-card@<dev>.service`.
- The unit runs `mount -o ro,noexec,nosuid,nodev,uid=forge-adult,gid=forge-adult,dmask=0077,fmask=0177` on `/run/forge-card/sd`. It is `BindsTo=` the device, so pulling the card stops it and unmounts. One card at a time.
- `/run/forge-card` is made by tmpfiles at boot. `forge-kid` can't open it (ownership), and `forge-shell@kid` also lists it in `InaccessiblePaths`. The AI service already sees nothing of it that it could open.
- **Only FAT32 and exFAT.** They have no symlinks, device files or setuid bits, and ownership comes from the mount options. ext4 and NTFS cards are not mounted; the screen says "format the card as exFAT or FAT32 on your computer".
- Kernel: add `EXFAT_FS`, `NLS_UTF8`, `MMC`, `MMC_BLOCK`, `MMC_SDHCI` and `MMC_SDHCI_PCI` (the VMs' card reader) to `linux.fragment`.
- What remains: the kernel parses a file system from an unknown card. That is true of any device with a card slot; the small set of file systems keeps it small. Recorded in `os-image.md`.

Mounted read-only, the card can be pulled at any time without harming it.

### 3.2 In the shell, simulator and PC runs

`Platform` gains `card()`: the folder of the inserted card, or nothing. Linux reads `/proc/mounts` for `/run/forge-card/sd`. The simulator's frame gains an **SD card** switch; its card is the folder `.forge/simulator/sdcard/` (or `FORGE_CARD`). `pnpm device` and `pnpm launcher` take `FORGE_CARD`.

The card is scanned to depth 5, at most 3000 entries, skipping hidden files, `System Volume Information` and links. No folder layout is required.

## 4. Kid mode

- **Only adults.** New shell requests `import.sources`, `import.scan`, `import.start`, `import.status`, `import.cancel` are `adult` in `ACCESS` (kid mode is default-deny). The launcher draws no way to the screen in kid mode.
- **The AI service refuses** `home.files`, `home.piece` and `home.fileDone` on the kid socket, whatever the message claims, as it does `home.*`.
- **The card** is unreadable to the kid's Linux user.
- **Unapproved, for every child.** Packages get a new id. For a ROM, before the file appears, the importer removes its id from **every** child's approved list: otherwise a game approved once, deleted and imported again under the same name would arrive already approved, with different bytes. If the guard can't be reached, the item fails.
- **Switching to kid mode cancels** a running import (on the device the session stops anyway; the `.part` is swept).
- **Content levels.** A bundle's seven axes are its maker's word. The existing rules apply unchanged: approval never beats levels, and a game that doesn't declare all seven can't be given to a child. Two additions for imported games only, both stricter:
  - approving one for a child runs the built-in text filter (`ai-service/src/safety/filter.ts`, exported as `@forge/ai-service/safety`) over all its player text at that child's language level; a finding refuses the approval;
  - the approve screen says "Its ratings and pictures were not checked by Forge. Play it first."
- **ROMs** stay under the approval list, the guard's hard links and the single-file rule.
- **Pictures** in an imported game are seen by a child only after an adult approves it, as with any adult-made game. The kid art check and its stamps are not involved.

Every point has a test (section 7).

## 5. Forge Home over Wi-Fi

The handheld always calls; the helper only answers.

```
adult app (no network)            AI service (network, no /data)         Forge Home
  import.scan  ── home.files   ──▶  GET /v1/files            ──────────▶ offered list
  import.start ── home.piece   ──▶  GET /v1/files/<id>?offset&length ──▶ bytes
  writes .staging, hashes            (keeps nothing)
  done         ── home.fileDone ──▶  POST /v1/files/<id>/done ──────────▶ "Received"
```

The AI service is only a pipe: one piece in memory at a time, base64 over its socket (well under the 8 MB line cap). The shell writes the file, so no new program gets both a network and `/data`.

### 5.1 `home-link/` additions

- `PATHS.files`; `OfferedFile { id, name, size, sha256 }` (name up to 120 printable characters); `parseFileList` (at most 200 files, 64 KB); piece size at most 1 MiB; `listFiles`, `readPiece`, `reportDone` on the pinned channel.
- A helper without the route answers 404: "Update Forge Home on the PC".
- **Resume:** the `.part` is named by the offered hash; the next piece starts at its size. **Hash:** the finished file's SHA-256 must equal the offer's, else it is deleted. **Progress:** bytes written over bytes offered, per file and in total, polled with `import.status`.
- A file changed on the PC since it was offered answers 409: "That file changed on the PC. Add it again."
- A dropped connection retries a piece 3 times, then pauses the item with **Try again**, keeping the `.part`.

The pairing comes from the guard as it does for builds, whether or not "make games on the home PC" is on. The transfer works with that switch off.

### 5.2 Forge Home

- The server gains the three routes, for paired handhelds only, with the same token check and log (path, sizes and time; never a file name).
- The offered list is kept in the helper's data: id, path, name, size, hash, mtime. The handheld only ever sends an id, never a path. Only regular files the user added are offered; removing one from the list stops it at once. The list is offered to every paired handheld.
- The window gets a **Send** page in the rail: a drop zone, **Add files…**, and the list (name, size, "Waiting", "Sending 40%", "Received"). Dropped files get their paths through `webUtils.getPathForFile` in the preload; the renderer stays sandboxed.
- The helper doesn't judge what a file is. The handheld does, and its answer comes back with `done` ("Received", or "Not accepted").

Session 24's Forge Studio sends a finished game by adding it to this list.

## 6. Screens

Both in the existing look (`shell/ui/theme.css`; Forge Home's `helper.css`). Controller first: A picks, B back, Start adds the picked items, touch works too.

**Handheld** (`shell/ui/import.ts`, reached from the adult menu as **Add games**):

1. **Source:** two large cards, *microSD card* ("Card in, 12 games" / "No card") and *Home PC* (name, "Ready" / "Not reachable" / "Pair a home PC", which opens the Home PC screen).
2. **List:** name, console or "Forge game", size, state (New / Already here / Choose a console / why not). New ones start picked. A console chooser for the ambiguous ones.
3. **Progress:** the current item, two bars, Stop.
4. **Result:** "Added 5 games. They are not in kid mode until you approve them", any failures with reasons, and a button to the approved lists.

**Forge Home:** the Send page (empty, with files, one sending).

**1280 × 720 screenshots**, into `.forge/shots/import/` and sent with the report: handheld source, card list with mixed states, console chooser, progress, result, no card; Forge Home empty, with files, sending (extending `pc-helper/scripts/shots.ts`); and the launcher's import list and result from the x86-64 VM (kept in `docs/images/`).

Out of scope: deleting a ROM from the handheld, USB sticks, sending from the handheld to the PC, BIOS files.

## 7. Tests and proof

**Unit tests** (rule 3 ones marked **(kid)**):

- `import/sniff`: a tiny made-up file for every console; wrong extensions; headerless files; junk.
- `import/zip`, hostile archives built in the test: `../x`, absolute and drive paths, backslashes, symlink entries, a huge declared size, a lying small declared size, a high ratio, overlapping entries, too many entries, encrypted, zip64, truncated, a bad CRC, a nested zip.
- `import/copy` with a fake card: pulled mid-copy (read error) leaves no `.part` and no final file; over the cap; disk full; cancel; the start-up sweep; duplicates; never overwrites; `.staging` is never listed by the ROM catalog.
- Bundles: a good one lands adult-made and unapproved; a tampered hash, banned code, unscreened data string, newer library and oversize are refused; `madeIn: "kid"` in the file is ignored.
- **(kid)** every `import.*` request is refused in kid mode; a ROM id already approved for a child is removed from all children's lists before the file appears, and the item fails if the guard does; an imported game is invisible to every child; approving one with bad words is refused; one without all seven axes is never visible to a child; switching to kid mode cancels; `home.files`, `home.piece` and `home.fileDone` is refused on the kid socket even when the message claims adult. The shell ones also run in `paired.test.ts`.
- `home-link` and helper server: no token, wrong token, unknown id, a path in the id, offset past the end, oversize piece, a changed file, a removed file; resume from a half `.part`; a wrong hash is thrown away; a certificate other than the pinned one.
- `tests/os.test.ts`: the card unit's mount options; the udev rule's `SD` and file system conditions; the kid session can't reach `/run/forge-card`; the guard's capabilities are unchanged; the AI service bundle still opens nothing that listens. `tests/architecture.test.ts`: `shell` may use `@forge/ai-service/safety`.

**End to end, simulator** (`scripts/import-e2e.ts`, Playwright, muted): a card folder holding test ROMs the script writes itself, a built game bundle and a zip; and a headless Forge Home on loopback offering files. Import both ways through the real screens with button presses, interrupt one download and resume it, then check kid mode shows none of it.

**End to end, x86-64 VM** (`pnpm os:test x86_64 wall`, new step):

- QEMU gets an SD card (`sdhci-pci` + `sd-card`); the card image is made on the host with the tools Buildroot already built. No downloads.
- Card mounted `ro,noexec,nosuid,nodev`; the kid's user can't list it; the adult imports from it by keyboard through the launcher.
- The card is pulled during a large copy (QMP medium removal; if QEMU's card can't, the driver is unbound in the guest): nothing half-written remains.
- The stand-in helper in `vm.py` gains the file routes; the adult imports over the network; the kid socket is refused `home.files`, `home.piece` and `home.fileDone`.
- Imported ROMs are not in `kid-roms`; kid mode lists none; the device still listens on nothing.

Then `pnpm check` (2 Vitest workers). The image is rebuilt once (the kernel config changes), alone and at low priority. Heavy jobs run one at a time on at most 6 cores with more than 4 GB free; only processes this session started are stopped.

## 8. Docs and commits

Docs change in the same commit as what they describe: `os-image.md` (card mounting, staging, the not-done list), `architecture.md` (module table, shell and AI service contracts, the transfer), `decisions.md` and `design.md` (import sources, what is accepted), `CLAUDE.md` (decisions, repo map, commands).

1. `docs: session 20 plan` (this file).
2. `feat(shell): know game files by content and unpack zips safely`
3. `feat(shell): import from a folder, with adult-only requests and unapproved arrivals`
4. `feat(home-link): offered files over the pinned channel` and `feat(pc-helper): offer files to handhelds`
5. `feat(ai-service): fetch offered files for the adult app`
6. `feat(ui): the Add games screen` and `feat(pc-helper): the Send page`
7. `feat(device): the microSD card in the simulator and the device app`
8. `feat(os): mount the card read-only`, then `test(os): import in the VM`
9. `docs: session 20 results` (row 20 and its checklist box ticked).

## 9. Open questions

Each has the answer the build will take unless told otherwise.

1. **Recipes:** not imported.
2. **The extra gate on approving imported games** (text filter, a warning): yes. It blocks only imports, not games made on the console.
3. **PlayStation `.cue` + `.bin` sets:** imported when complete; adult mode only, as kid mode plays single files.
4. **Consoles the image can't play yet** (N64, Dreamcast, PSP): imported, shown as "can't play on this device yet".
5. **Deleting a ROM from the handheld:** not in this session. There is no screen for it today; a follow-up.
6. **USB sticks:** not mounted. microSD only, as the row says.
7. **VM proof:** x86-64 only; the aarch64 image is not rebuilt in this session.
