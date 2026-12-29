# Installing, updating and recovering the device

Written 2026-12-11: how the system gets onto a handheld, how it is updated, wiped and reinstalled, and how a device is brought back when software breaks it. Signed A/B updates with rollback and the Updates screen (session 21), and recovery and factory reset (session 22), are built and proved in the VMs; see [os-image.md](os-image.md). Flashing from a PC, the real buttons and the backup step are still to come.

## The layers, and what can break

| Layer | Where it lives | Changed by | If it breaks |
| --- | --- | --- | --- |
| Boot ROM | Inside the RK3588 chip | Nothing, ever | Can't break. If it finds nothing it can start, or the Maskrom button is held, it waits for a PC over USB-C (Maskrom mode) |
| Bootloader (U-Boot) | A small SPI flash chip, separate from the main storage | Only the PC flashing tool or recovery, never a normal update | Maskrom from a PC |
| Recovery system | Its own small partition, read-only: the factory system as a squashfs (built, session 22) | Only the PC flashing tool | Maskrom from a PC |
| System | Slots A and B on the eMMC | Signed RAUC updates | The bootloader falls back to the other slot (exists today) |
| Data | `/data` on the eMMC | The app and the guard | Factory reset, or reflash |

The point of the layers: every one can be repaired by the one below it, and the bottom one can't be changed. A device can always be brought back with a PC and a USB-C cable, short of physical damage.

## First install

- **Dev board (Phase 1):** write the image to a microSD card with any image writer and boot from it. To install to the eMMC, use the board maker's method or Rockchip's `rkdeveloptool` in Maskrom mode. Check that the chosen board has an SPI flash chip and a Maskrom button before buying.
- **Custom board:** a `pnpm device:flash` script on the PC drives `rkdeveloptool`: put the device in Maskrom (hold the button, plug in USB-C), load Rockchip's loader, write U-Boot to SPI flash, write the whole disk image (both slots, recovery, empty data) to the eMMC, then write the device's own update certificate.

## Updates

- **System:** built (session 21). Signed bundles from the microSD card or Forge Home, written to the slot that isn't running, started only when an adult presses Restart, marked good only once the launcher answers, otherwise rolled back. An older version is refused; going back on purpose is recovery's job (session 22).
- **Bootloader:** rare, never automatic, and never by a normal update. Only through recovery or the PC tool, with a warning first.

## When software goes wrong

1. **The app crashes:** started again in the same mode (exists).
2. **A bad update:** the device returns to the old slot by itself (exists).
3. **Both slots broken or the data damaged:** recovery mode (built, session 22). It starts by itself when no slot has a try left, when Select, L and R are held while switching on, or to carry out a factory reset an adult asked for. Recovery is the factory system on its own read-only partition, and offers:
   - try again (both slots get fresh tries; nothing else changes);
   - reinstall the system from a signed update on a microSD card, at the factory version or newer (from a PC over USB-C: Phase 1);
   - a new PIN with the recovery code, when the PIN is forgotten;
   - the last failed start's log, scrubbed of keys and codes;
   - factory reset;
   - restart.

   Back up games and saves to microSD first: later, not built.
4. **Recovery or the bootloader broken:** Maskrom from a PC, which reinstalls everything.

## Wiping and reloading

- **Factory reset:** wipes `/data` only (games, saves, settings, PIN, AI keys). The system stays. Recovery erases so nothing can be read back: a discard that must read back as zeros, or zeros written over the whole partition (built, session 22).
- **Full reflash:** everything, from a PC.

**Kid mode and resets.** A reset device starts in adult mode with no PIN, so a reset could be used to get out of kid mode. Factory reset therefore asks for the adult PIN, or the recovery code the adult made in Settings (16 digits, shown once, kept only as a hash). Wrong tries count in the PIN's own lock, in the launcher and in recovery alike. Without either, the only way is a full reflash from a PC, which needs a computer and a cable, and it wipes everything, so nothing adult is exposed. The one exception: a data partition that can't be read even after a repair holds nothing to protect or check, so recovery erases it after A is held for 3 seconds. Nothing in recovery changes the mode, the settings, the children or the approved lists except a reset, so a console in kid mode comes back in kid mode.

## Verified boot (Phase 1, later): a warning

Locking the chip to our signing key is done by burning the key into one-time memory inside the RK3588. That can't be undone. A wrong key, or a lost key, makes the device permanently unable to start any software. Do it last, on a spare test unit first, with the key backed up offline.

## What the custom board needs (add to the schematic checklist)

- A Maskrom button (or at least test pads), reachable without opening the shell if possible
- The USB-C port wired to the chip's USB port that Maskrom uses, with data lines, not charge-only
- An SPI flash chip for the bootloader
- The microSD slot (also used for recovery)
- Select, L and R on GPIOs the bootloader can read at power-on, for recovery (session 22; the VMs use a stand-in disk)
- A debug serial header

## What can be built before hardware

Recovery mode, factory reset and reinstall from an update file were built and tested in the QEMU VMs in session 22 (see [plans/session-22.md](plans/session-22.md)). The backup step is later. Maskrom, `rkdeveloptool`, SPI flash and the real recovery buttons need the dev board.
