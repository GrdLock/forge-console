# Testing without hardware

Everything except real speed, battery and the custom board can be tested on a PC first.

## 1. Device simulator (day-to-day work)

A desktop app (`simulator/`) that looks and acts like the handheld:

- A 1280×720 window at the screen's real size, with on-screen buttons
- Any USB or Xbox controller mapped to the D-pad and buttons; the PC mic as the talk button
- Fake battery level, temperature and Wi-Fi status, to test low-battery and offline screens
- Runs the real launcher, adult and kid modes, AI pipeline, game kit and Babylon games at full speed

About 90% of building and testing happens here.

## 2. The full OS in a virtual machine

The same Linux image the device will use (`os/`), built for two targets and run in QEMU inside WSL2 (session 9, done; see [os-image.md](os-image.md)):

- **ARM64:** the device's chip type, with the device's bootloader (U-Boot). Emulated, so slow, but it proves the real image boots, updates and rolls back, and that the lockdown works.
- **x86-64:** the same OS for the PC's own processor, with KVM; much faster, for whole-system testing. The screen is drawn in software, so 3D games are slow there too.

`pnpm os:build <target>`, `pnpm os:run <target>`, `pnpm os:test <target>`. The packaged app can also be tried without a VM: `pnpm device`.

## 3. What can't be emulated

- Real 3D speed on the RK3588's Mali GPU
- The local AI model on the NPU
- Heat, fan noise and battery life
- Drivers for the real screen, touch, audio and buttons on the custom board
- Waydroid (Android) at real speed

That's what the RK3588 dev board (about $150 to $200) is for, before any custom board is ordered.

## Order of work

1. Build everything in the simulator
2. Check the OS image boots and updates in the VMs
3. Buy the dev board to test real speed
4. Only then order the custom board
