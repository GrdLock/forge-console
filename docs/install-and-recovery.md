# Installing, updating and recovering the device

Written 2026-12-11. A plan, not built yet: how the system gets onto a handheld, how it is updated, wiped and reinstalled, and how a device is brought back when software breaks it. Today signed A/B updates with rollback and the Updates screen exist (see [os-image.md](os-image.md)); recovery and reset don't yet.

## The layers, and what can break

| Layer | Where it lives | Changed by | If it breaks |
| --- | --- | --- | --- |
| Boot ROM | Inside the RK3588 chip | Nothing, ever | Can't break. If it finds nothing it can start, or the Maskrom button is held, it waits for a PC over USB-C (Maskrom mode) |
| Bootloader (U-Boot) | A small SPI flash chip, separate from the main storage | Only the PC flashing tool or recovery, never a normal update | Maskrom from a PC |
| Recovery system | Its own small partition, read-only | Only the PC flashing tool | Maskrom from a PC |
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
3. **Both slots broken or the data damaged:** recovery mode. Hold a button combination while switching on. Recovery is a tiny separate system that offers:
   - reinstall the system from a microSD card or from a PC over USB-C;
   - back up games and saves to microSD first;
   - factory reset;
   - restart.
4. **Recovery or the bootloader broken:** Maskrom from a PC, which reinstalls everything.

## Wiping and reloading

- **Factory reset:** wipes `/data` only (games, saves, settings, PIN, AI keys). The system stays.
- **Full reflash:** everything, from a PC.

**Kid mode and resets.** A reset device starts in adult mode with no PIN, so a reset could be used to get out of kid mode. Factory reset therefore asks for the adult PIN. Without the PIN, the only way is a full reflash from a PC, which needs a computer and a cable, and it wipes everything, so nothing adult is exposed.

## Verified boot (Phase 1, later): a warning

Locking the chip to our signing key is done by burning the key into one-time memory inside the RK3588. That can't be undone. A wrong key, or a lost key, makes the device permanently unable to start any software. Do it last, on a spare test unit first, with the key backed up offline.

## What the custom board needs (add to the schematic checklist)

- A Maskrom button (or at least test pads), reachable without opening the shell if possible
- The USB-C port wired to the chip's USB port that Maskrom uses, with data lines, not charge-only
- An SPI flash chip for the bootloader
- The microSD slot (also used for recovery)
- A debug serial header

## What can be built before hardware

Recovery mode, factory reset, the backup step and reinstall from an image file can all be built and tested in the QEMU VMs (session 22). Maskrom, `rkdeveloptool` and SPI flash need the dev board.
