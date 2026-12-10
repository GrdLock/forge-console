# Board fabrication process

## 1. Design files

Made in KiCad:

- **Schematic:** every part and how it's connected
- **Board layout:** where parts sit and how traces are routed
- **Gerber and drill files:** what the factory uses to make the bare board
- **BOM (bill of materials):** every part's exact model number and quantity
- **Placement (CPL) file:** where the machines put each part

Start from the compute module maker's published reference carrier board and adapt it, rather than drawing from scratch. The module's high-speed connections (screen, USB 3, SD) need careful, impedance-controlled routing.

## 2. Who makes it

Online board makers such as JLCPCB, PCBWay or Seeed: upload the files, they run automatic checks, you pay, they ship. Roughly 1 to 3 weeks, mostly shipping. Minimum is about 5 bare boards, fewer assembled if wanted.

## 3. What they assemble

Their assembly service solders the small chips (power, charging, audio, sensors), connectors, switches and passives from parts they stock. Parts they don't stock can be ordered through them or shipped to them.

## 4. Bought separately, plugged in at home

| Part | How it connects |
| --- | --- |
| RK3588S compute module (e.g. Radxa) | Clicks into two board-to-board connectors; the main chip is never soldered by you |
| 5 inch MIPI touchscreen | Ribbon cable into the display connector (J1) and touch connector (J2) |
| Two protected Li-ion cells with leads | Battery connectors J9 and J10 |
| Fan, speaker, rumble motor, heat plate | Plug-in connectors |

## 5. Shell and buttons

- **Shell:** 3D-printed. Home printer for test fits, then a resin or nylon print from JLC or PCBWay once it fits. Print-ready files come from the CAD model.
- **Buttons:** 3D-printed caps over rubber dome membranes. Off-the-shelf handheld replacement membranes early on; custom silicone later. Shoulder buttons press tactile switches on the board.

## 6. Assembly

At home: screw the board into the shell, click in the module, plug in the screen, batteries, fan and speaker, close the shell. First boot goes through the debug UART (J11).

## Verifying before ordering

### In KiCad

- **ERC:** unconnected pins, conflicting outputs, missing power
- **DRC** with the board maker's own rule set
- **Footprints vs datasheets:** a wrong pinout or footprint is the most common hobby mistake

### Simulation

- Charger and regulators in KiCad's simulator (ngspice) or LTspice: voltages, start-up, ripple
- Board maker's impedance calculator for screen and USB trace widths; KiCad length matching for differential pairs

### Physical checks

- **3D fit check:** export the board as STEP and place it in the shell model (ports line up, nothing hits, buttons over pads)
- **1:1 paper print** with real parts laid on it

### Reviews

- Claude review of the schematic against each datasheet, every net, and the BOM
- r/PrintedCircuitBoard community review
- The board maker's automatic manufacturability check at upload

### Prove circuits first

- Test the charger, audio amp and power circuits as cheap breakout modules wired to the dev board
- Reuse reference designs from the module maker and chip datasheets

### Design board v1 to be fixable

- Test points on every power rail
- Zero-ohm links between sections
- First power-up on a current-limited bench supply, one section at a time

Plan on board v1 needing fixes; that's what board v2 in the roadmap is for.
