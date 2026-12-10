import re, cadquery as cq
exec(open("model.py").read().split("parts = {")[0])  # rebuild geometry (body, screen, buttons, talk)

allp = body.union(screen).union(buttons).union(talk)
views = {
    "front": allp,
    "top": allp.rotate((0, 0, 0), (1, 0, 0), 90),
    "side": allp.rotate((0, 0, 0), (0, 1, 0), -90),
}
S = 3.0  # px per mm


def paths(shape, name):
    cq.exporters.export(shape, f"out/_{name}.svg", opt={"projectionDir": (0, 0, 1), "showAxes": False,
                                                       "showHidden": False, "width": 800, "height": 800})
    txt = open(f"out/_{name}.svg").read()
    solid = txt.split("<!-- solid lines -->")[1]
    ds = re.findall(r'd="([^"]+)"', solid)
    nums = [float(v) for d in ds for v in re.findall(r"-?\d+\.?\d*(?:e-?\d+)?", d)]
    xs, ys = nums[0::2], nums[1::2]
    return ds, (min(xs), max(xs), min(ys), max(ys))


def place(ds, bb, ox, oy):
    # ox, oy = sheet position of the view's bounding-box top-left
    x0, x1, y0, y1 = bb
    tx, ty = ox - x0 * S, oy + y1 * S
    body = "".join(f'<path d="{d}"/>' for d in ds)
    return (f'<g transform="translate({tx:.2f},{ty:.2f}) scale({S},{-S})" fill="none" '
            f'stroke="#1d2430" stroke-width="{0.9 / S:.3f}" stroke-linejoin="round">{body}</g>')


fd, fbb = paths(views["front"], "front")
td, tbb = paths(views["top"], "top")
sd, sbb = paths(views["side"], "side")
fw, fh = (fbb[1] - fbb[0]) * S, (fbb[3] - fbb[2]) * S
tw, th = (tbb[1] - tbb[0]) * S, (tbb[3] - tbb[2]) * S
sw, sh = (sbb[1] - sbb[0]) * S, (sbb[3] - sbb[2]) * S

FX, FY = 150, 290          # front view top-left
TX, TY = FX, FY - 70 - th  # top view above (third-angle)
SX, SY = FX + fw + 90, FY  # right side view to the right

W, H = 1190, 842
ink, dim = "#1d2430", "#2f6fdb"


def hdim(x1, x2, y, label, ext_from):
    return (f'<line x1="{x1}" y1="{ext_from}" x2="{x1}" y2="{y - 6}" stroke="{dim}" stroke-width="0.6"/>'
            f'<line x1="{x2}" y1="{ext_from}" x2="{x2}" y2="{y - 6}" stroke="{dim}" stroke-width="0.6"/>'
            f'<line x1="{x1}" y1="{y}" x2="{x2}" y2="{y}" stroke="{dim}" stroke-width="0.8" '
            f'marker-start="url(#a)" marker-end="url(#a)"/>'
            f'<text x="{(x1 + x2) / 2}" y="{y - 6}" text-anchor="middle" fill="{dim}">{label}</text>')


def vdim(y1, y2, x, label, ext_from):
    return (f'<line x1="{ext_from}" y1="{y1}" x2="{x + 6}" y2="{y1}" stroke="{dim}" stroke-width="0.6"/>'
            f'<line x1="{ext_from}" y1="{y2}" x2="{x + 6}" y2="{y2}" stroke="{dim}" stroke-width="0.6"/>'
            f'<line x1="{x}" y1="{y1}" x2="{x}" y2="{y2}" stroke="{dim}" stroke-width="0.8" '
            f'marker-start="url(#a)" marker-end="url(#a)"/>'
            f'<text x="{x - 8}" y="{(y1 + y2) / 2}" text-anchor="middle" fill="{dim}" '
            f'transform="rotate(-90 {x - 8} {(y1 + y2) / 2})">{label}</text>')


# screen position on front view (screen is 106 x 62 centred at (0, 4))
scx0 = FX + (-53 - fbb[0]) * S
scx1 = FX + (53 - fbb[0]) * S
scy0 = FY + (fbb[3] - (4 + 31)) * S
scy1 = FY + (fbb[3] - (4 - 31)) * S

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Helvetica, Arial, sans-serif" font-size="13">
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
<path d="M0 1L10 5L0 9z" fill="{dim}"/></marker></defs>
<rect x="0" y="0" width="{W}" height="{H}" fill="#fff"/>
<rect x="16" y="16" width="{W - 32}" height="{H - 32}" fill="none" stroke="{ink}" stroke-width="1.5"/>
<rect x="24" y="24" width="{W - 48}" height="{H - 48}" fill="none" stroke="{ink}" stroke-width="0.6"/>
{place(td, tbb, TX, TY)}
{place(fd, fbb, FX, FY)}
{place(sd, sbb, SX, SY)}
<g font-size="12" fill="{ink}" font-weight="bold" letter-spacing="1">
<text x="{TX}" y="{TY - 14}">TOP VIEW</text>
<text x="{FX}" y="{FY + fh + 64}">FRONT VIEW</text>
<text x="{SX - 10}" y="{SY + sh + 64}">RIGHT SIDE</text></g>
{hdim(FX, FX + fw, FY + fh + 36, f"{fbb[1] - fbb[0]:.0f}", FY + fh + 4)}
{vdim(FY, FY + fh, FX - 40, f"{fbb[3] - fbb[2]:.0f}", FX - 4)}
{hdim(SX, SX + sw, SY - 20, f"{sbb[1] - sbb[0]:.1f}", SY - 4)}
{hdim(scx0, scx1, scy0 + 34, "106 (screen)", scy0)}
<g transform="translate({W - 24 - 420},{H - 24 - 130})" fill="{ink}">
<rect width="420" height="130" fill="none" stroke="{ink}" stroke-width="1"/>
<line x1="0" y1="44" x2="420" y2="44" stroke="{ink}" stroke-width="0.6"/>
<line x1="0" y1="87" x2="420" y2="87" stroke="{ink}" stroke-width="0.6"/>
<line x1="210" y1="44" x2="210" y2="130" stroke="{ink}" stroke-width="0.6"/>
<text x="12" y="28" font-size="17" font-weight="bold">AI Game-Maker Handheld: concept shell</text>
<text x="12" y="62" font-size="10" fill="#667">UNITS</text><text x="12" y="78">mm, third-angle projection</text>
<text x="222" y="62" font-size="10" fill="#667">SCALE</text><text x="222" y="78">Not to scale, concept only</text>
<text x="12" y="105" font-size="10" fill="#667">DATE</text><text x="12" y="121">2026-12-09</text>
<text x="222" y="105" font-size="10" fill="#667">REVISION</text><text x="222" y="121">A, first sketch</text>
</g>
<g transform="translate(40,{H - 24 - 110})" font-size="12" fill="{ink}">
<text font-weight="bold" letter-spacing="1">NOTES</text>
<text y="20">1. Body corners R30, edges R4. Grips add 10 mm on the back.</text>
<text y="38">2. Screen 106 x 62 (about 4.8 in). Talk button 15 mm, lower left.</text>
<text y="56">3. Top edge: L/R shoulder buttons, power, USB-C, headphone jack.</text>
<text y="74">4. Back: vent slots over the fan; dimensions are placeholders.</text>
</g>
</svg>'''
open("out/AI-Handheld-drawing.svg", "w").write(svg)
print(fbb, tbb, sbb)
