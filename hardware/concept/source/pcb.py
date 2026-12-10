"""PCB concept: 2D layout render (front + back side) and simple 3D parts for the viewer."""
import math
import cadquery as cq

BW, BH, BR = 194.0, 84.0, 27.0      # board outline (mm), sits inside the shell
S = 3.4                              # px per mm on the sheet

# ---------- parts list (real board coordinates, x right / y up as seen from the FRONT) ----------
FRONT = [  # (ref, label, x, y, w, h, kind)
    ("J1", "Display FPC", 38, -35, 22, 5, "conn"),
    ("J2", "Touch", -36, -35, 12, 4, "conn"),
    ("U5", "Audio codec", 50, -14, 6, 6, "ic"),
    ("U6", "Amp", 58, -24, 4, 4, "ic"),
    ("J3", "Speaker", 84, -14, 6, 4, "conn"),
    ("U7", "IMU", -62, -2, 3.5, 3.5, "ic"),
    ("J6", "Rumble", -56, -12, 6, 4, "conn"),
    ("M1", "Mic", -56, -36, 3.5, 3, "ic"),
    ("M2", "Mic", 58, -36, 3.5, 3, "ic"),
    ("D1", "LED", -30, 36, 2, 1.2, "led"),
]
PADS = [(-77, 17.5, 3.2), (-77, 2.5, 3.2), (-84.5, 10, 3.2), (-69.5, 10, 3.2),   # D-pad
        (77, 20, 3.6), (77, 0, 3.6), (67, 10, 3.6), (87, 10, 3.6),             # A B X Y
        (-77, -24, 6.2),                                                        # talk
        (-14, -37, 2.6), (14, -37, 2.6)]                                       # start / select
PAD_LABELS = [("D-PAD", -77, 27), ("ABXY", 77, 30), ("TALK", -77, -34), ("SEL", -14, -31.5), ("START", 14, -31.5)]
BACK = [
    ("U1", "RK3588S compute module", 0, 2, 62, 40, "som"),
    ("U2", "PMIC", 40, 10, 8, 8, "ic"),
    ("U3", "Charger", 40, -6, 6, 6, "ic"),
    ("U4", "Fuel gauge", 40, -19, 4, 4, "ic"),
    ("J4", "USB-C", 0, 40.5, 9.5, 7, "usb"),
    ("J5", "Headphone", 26, 38.5, 7, 12, "conn"),
    ("SW1", "Power", -24, 40, 6, 4, "sw"),
    ("SW2", "L", -72, 39, 7, 4, "sw"),
    ("SW3", "R", 72, 39, 7, 4, "sw"),
    ("J7", "microSD", -42, -34, 14, 13, "conn"),
    ("J8", "Fan", -40, 12, 6, 3.5, "conn"),
    ("J9", "Battery L", -60, -10, 7, 5, "conn"),
    ("J10", "Battery R", 60, -10, 7, 5, "conn"),
    ("J11", "Debug UART", 40, -32, 9, 3, "conn"),
    ("F1", "Fuse", -40, -2, 3, 1.6, "led"),
]
HOLES = [(-92, 0), (92, 0), (-58, 37), (58, 37), (0, -38)]


def outline_path(ox, oy, mirror=False):
    # rounded rectangle in sheet px; ox, oy = board centre on sheet
    w, h, r = BW * S, BH * S, BR * S
    x0, y0 = ox - w / 2, oy - h / 2
    return (f"M{x0 + r},{y0} H{x0 + w - r} A{r},{r} 0 0 1 {x0 + w},{y0 + r} V{y0 + h - r} "
            f"A{r},{r} 0 0 1 {x0 + w - r},{y0 + h} H{x0 + r} A{r},{r} 0 0 1 {x0},{y0 + h - r} "
            f"V{y0 + r} A{r},{r} 0 0 1 {x0 + r},{y0} Z")


def board_svg(ox, oy, side):
    m = -1 if side == "back" else 1          # back view is mirrored left-right
    P = lambda x, y: (ox + m * x * S, oy - y * S)
    out = [f'<path d="{outline_path(ox, oy)}" fill="#1f6b45" stroke="#0f3a25" stroke-width="2"/>',
           f'<path d="{outline_path(ox, oy)}" fill="none" stroke="#e8e4c9" stroke-width="0.8" '
           f'stroke-dasharray="1 0" transform="translate({ox},{oy}) scale(0.985) translate({-ox},{-oy})" opacity="0.5"/>']
    # mounting holes
    for x, y in HOLES:
        cx, cy = P(x, y)
        out.append(f'<circle cx="{cx}" cy="{cy}" r="{3.2 * S}" fill="#d9b45a"/><circle cx="{cx}" cy="{cy}" r="{1.6 * S}" fill="#111"/>')
    if side == "front":
        # screen keep-out
        x0, y0 = P(-53, 35)
        out.append(f'<rect x="{x0}" y="{y0}" width="{106 * S}" height="{62 * S}" rx="8" fill="none" '
                   f'stroke="#e8e4c9" stroke-width="1.2" stroke-dasharray="7 6" opacity="0.8"/>')
        cx, cy = P(0, 6)
        out.append(f'<text x="{cx}" y="{cy}" text-anchor="middle" fill="#e8e4c9" font-size="15" opacity="0.85">DISPLAY MOUNTS HERE</text>')
        out.append(f'<text x="{cx}" y="{cy + 20}" text-anchor="middle" fill="#e8e4c9" font-size="11" opacity="0.7">foam pad, FPC folds down to J1</text>')
        # traces (decorative routing from the board-to-board area to front parts)
        tr = [[(-77, 10), (-62, 10), (-46, -6), (-20, -6)], [(77, 10), (62, 10), (52, -2), (20, -2)],
              [(-77, -24), (-62, -24), (-52, -14), (-20, -14)], [(-14, -37), (-14, -26)], [(14, -37), (14, -26)],
              [(38, -35), (38, -26)], [(50, -14), (30, -14)], [(-62, -2), (-58, -2), (-50, 4)]]
        for t in tr:
            pts = " ".join(f"{P(x, y)[0]:.1f},{P(x, y)[1]:.1f}" for x, y in t)
            out.append(f'<polyline points="{pts}" fill="none" stroke="#3f9a68" stroke-width="2.4" stroke-linejoin="round" opacity="0.9"/>')
        for x, y, r in PADS:
            cx, cy = P(x, y)
            out.append(f'<circle cx="{cx}" cy="{cy}" r="{r * S}" fill="#d9b45a"/>'
                       f'<circle cx="{cx}" cy="{cy}" r="{r * S * 0.62}" fill="#1f6b45"/>'
                       f'<circle cx="{cx}" cy="{cy}" r="{r * S * 0.42}" fill="#d9b45a"/>')
        for t, x, y in PAD_LABELS:
            cx, cy = P(x, y)
            out.append(f'<text x="{cx}" y="{cy}" text-anchor="middle" fill="#f1efe2" font-size="11" font-weight="bold">{t}</text>')
        parts = FRONT
    else:
        # batteries live in the grips, on the shell (shown dashed), fan over the module
        for x in (-68, 68):
            x0, y0 = P(x - m * 19 * m, 26)
            bx = P(x, 0)[0] - 19 * S
            out.append(f'<rect x="{bx}" y="{P(0, 26)[1]}" width="{38 * S}" height="{60 * S}" rx="6" fill="none" '
                       f'stroke="#f0a44b" stroke-width="1.4" stroke-dasharray="6 5"/>')
            out.append(f'<text x="{P(x, 0)[0]}" y="{P(0, -28)[1]}" text-anchor="middle" fill="#f6c27c" font-size="10.5">cell in grip</text>')
        tr = [[(0, -16), (0, -24), (36, -24), (40, -30)], [(-31, 0), (-42, -10), (-42, -26)],
              [(31, 10), (36, 10)], [(0, 22), (0, 37)], [(40, -6), (40, 6)], [(31, -6), (37, -6)], [(-31, 20), (-62, 28), (-72, 37)],
              [(31, 20), (62, 28), (72, 37)], [(-24, 38), (-24, 22)], [(-40, 12), (-31, 12)], [(-60, -10), (-42, 0), (-31, 0)], [(60, -10), (44, -10), (40, -9)]]
        for t in tr:
            pts = " ".join(f"{P(x, y)[0]:.1f},{P(x, y)[1]:.1f}" for x, y in t)
            out.append(f'<polyline points="{pts}" fill="none" stroke="#3f9a68" stroke-width="2.4" stroke-linejoin="round" opacity="0.9"/>')
        parts = BACK
    for ref, label, x, y, w, h, kind in parts:
        cx, cy = P(x, y)
        rx, ry, pw, ph = cx - w * S / 2, cy - h * S / 2, w * S, h * S
        if kind == "som":
            out.append(f'<rect x="{rx}" y="{ry}" width="{pw}" height="{ph}" rx="5" fill="#1b1d22" stroke="#9aa0aa" stroke-width="1.2"/>')
            out.append(f'<rect x="{cx - 9 * S}" y="{cy - 9 * S}" width="{18 * S}" height="{18 * S}" rx="3" fill="#3a3d44" stroke="#c9ccd2" stroke-width="0.8"/>')
            for dx in (-22, 22):
                out.append(f'<rect x="{cx + dx * S - 3 * S}" y="{cy - 16 * S}" width="{6 * S}" height="{32 * S}" rx="2" fill="#2a2c31" stroke="#6b707a"/>')
            for dx in (-12, 12):
                out.append(f'<rect x="{cx + dx * S - 4 * S}" y="{cy + 12 * S}" width="{8 * S}" height="{7 * S}" rx="1.5" fill="#2a2c31" stroke="#6b707a"/>')
            out.append(f'<circle cx="{cx}" cy="{P(0, 2)[1]}" r="{18 * S}" fill="none" stroke="#7fb7ff" stroke-width="1.4" stroke-dasharray="7 5"/>')
            out.append(f'<text x="{cx}" y="{cy - 2}" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">U1  RK3588S</text>')
            out.append(f'<text x="{cx}" y="{cy + 14}" text-anchor="middle" fill="#c9ccd2" font-size="10.5">compute module</text>')
            continue
        fill = {"ic": "#17181c", "conn": "#e9e6dc", "usb": "#c8ccd3", "sw": "#2c2e33", "led": "#f2f2f2"}[kind]
        stroke = {"ic": "#8b9099", "conn": "#8d8a7c", "usb": "#6d727b", "sw": "#9a9fa8", "led": "#999"}[kind]
        out.append(f'<rect x="{rx}" y="{ry}" width="{pw}" height="{ph}" rx="1.5" fill="{fill}" stroke="{stroke}" stroke-width="1"/>')
        if kind == "ic":   # pins
            for i in range(4):
                for sx in (-1, 1):
                    yy = ry + (i + 1) * ph / 5
                    out.append(f'<rect x="{cx + sx * (pw / 2 + 1.5) - 1.5}" y="{yy - 1}" width="3" height="2" fill="#d9b45a"/>')
        ly = ry + ph + 13 if y >= 34 else ry - 5
        out.append(f'<text x="{cx}" y="{ly}" text-anchor="middle" fill="#f1efe2" font-size="10.5">{ref} · {label}</text>')
    return "\n".join(out)


W, H = 1190, 920
cx = 160 + BW * S / 2
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Helvetica, Arial, sans-serif">
<rect width="{W}" height="{H}" fill="#fff"/>
<rect x="16" y="16" width="{W - 32}" height="{H - 32}" fill="none" stroke="#1d2430" stroke-width="1.5"/>
<text x="40" y="58" font-size="22" font-weight="bold" fill="#1d2430">Main board concept: one board, two sides</text>
<text x="40" y="82" font-size="13" fill="#5b6270">194 x 84 mm, 4-layer, 1.6 mm thick. Placement sketch only: real layout comes from the KiCad schematic.</text>
<text x="40" y="126" font-size="13" font-weight="bold" letter-spacing="1" fill="#1d2430">FRONT SIDE (faces the screen and buttons)</text>
{board_svg(cx, 132 + BH * S / 2, "front")}
<text x="40" y="{132 + BH * S + 70}" font-size="13" font-weight="bold" letter-spacing="1" fill="#1d2430">BACK SIDE (faces the back shell, seen from behind, so left and right swap)</text>
{board_svg(cx, 132 + BH * S + 96 + BH * S / 2, "back")}
<g transform="translate({W - 340},{132})" font-size="12" fill="#1d2430">
<text font-weight="bold" letter-spacing="1" font-size="13">KEY</text>
<circle cx="8" cy="22" r="7" fill="#d9b45a"/><circle cx="8" cy="22" r="4" fill="#1f6b45"/><circle cx="8" cy="22" r="2.6" fill="#d9b45a"/><text x="24" y="26">Button contact pad (rubber dome above)</text>
<rect x="1" y="40" width="14" height="10" rx="1.5" fill="#17181c"/><text x="24" y="49">Chip (U)</text>
<rect x="1" y="62" width="14" height="10" rx="1.5" fill="#e9e6dc" stroke="#8d8a7c"/><text x="24" y="71">Connector (J)</text>
<rect x="1" y="84" width="14" height="10" rx="1.5" fill="#2c2e33"/><text x="24" y="93">Switch (SW)</text>
<circle cx="8" cy="111" r="6" fill="#d9b45a"/><circle cx="8" cy="111" r="3" fill="#111"/><text x="24" y="115">Mounting hole, screws to shell</text>
<line x1="0" y1="133" x2="16" y2="133" stroke="#f0a44b" stroke-width="1.6" stroke-dasharray="4 3"/><text x="24" y="137">Battery cell, glued in the grip</text>
<line x1="0" y1="155" x2="16" y2="155" stroke="#7fb7ff" stroke-width="1.6" stroke-dasharray="4 3"/><text x="24" y="159">Fan footprint over the chip</text>
<text y="196" font-weight="bold" letter-spacing="1" font-size="13">HOW IT FITS</text>
<text y="218">1. Front side: just button pads and small</text><text y="234" x="14">parts, so the screen lies flat on it.</text>
<text y="256">2. Back side: the module, power parts and</text><text y="272" x="14">every port on the top edge.</text>
<text y="294">3. Fan blows out through the back vents.</text>
<text y="316">4. Two cells sit in the grips and plug</text><text y="332" x="14">into J9 and J10.</text>
<text y="354">5. J11 is a debug port for first boot.</text>
</g>
</svg>'''
open("out/AI-Handheld-board.svg", "w").write(svg)

# ---------- 3D parts for the viewer ----------
FRONT_Z = 8.0
bz0, bz1 = 1.6, 3.2   # board back / front surface
board = (cq.Workplane("XY").box(BW, BH, bz1 - bz0).edges("|Z").fillet(BR)
         .translate((0, 0, (bz0 + bz1) / 2)))
board = board.cut(cq.Workplane("XY").pushPoints(HOLES).circle(1.6).extrude(10, both=True))
som = cq.Workplane("XY").box(62, 40, 4).translate((0, 2, bz0 - 2)).edges("|Z").fillet(2)
fan = (cq.Workplane("XY").box(44, 44, 1).translate((0, 2, bz0 - 4.5))
       .union(cq.Workplane("XY").circle(18).circle(5).extrude(4).translate((0, 2, bz0 - 9))))
cells = (cq.Workplane("XY").pushPoints([(-68, -4), (68, -4)]).rect(36, 58).extrude(8)
         .edges("|Z").fillet(4).translate((0, 0, -17)))
small = cq.Workplane("XY")
for ref, label, x, y, w, h, kind in BACK[1:]:
    small = small.union(cq.Workplane("XY").box(w, h, 2.5).translate((x, y, bz0 - 1.25)))
for ref, label, x, y, w, h, kind in FRONT:
    small = small.union(cq.Workplane("XY").box(w, h, 1.5).translate((x, y, bz1 + 0.75)))
pads = cq.Workplane("XY").pushPoints([(x, y) for x, y, r in PADS]).circle(3).extrude(0.2).translate((0, 0, bz1))
inside = {"board": board, "som": som, "fan": fan, "cells": cells, "small": small, "pads": pads}
for k, v in inside.items():
    cq.exporters.export(v, f"out/in_{k}.stl", tolerance=0.12, angularTolerance=0.25)
print("ok")
