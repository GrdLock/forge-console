import cadquery as cq

W, H, T = 200.0, 90.0, 16.0  # width (X), height (Y), body thickness (Z); front face at Z = T/2

# Main body: rounded slab
body = (cq.Workplane("XY").box(W, H, T)
        .edges("|Z").fillet(30)
        .edges(">Z or <Z").fillet(4))

# Rear grips (rounded pads on the back, under each hand)
for sx in (-1, 1):
    grip = (cq.Workplane("XY").box(46, 74, 10)
            .edges("|Z").fillet(18)
            .edges("<Z").fillet(4.5)
            .translate((sx * 68, -4, -T / 2 - 3)))
    body = body.union(grip)

front = T / 2

# Screen recess
body = body.cut(cq.Workplane("XY").box(110, 66, 1.2).edges("|Z").fillet(4)
                .translate((0, 4, front - 0.6)))

# Speaker grille holes (right, below ABXY)
pts = [(72 + 5 * i, -29 + 5 * j) for i in range(3) for j in range(3)]
body = body.cut(cq.Workplane("XY").workplane(offset=front - 3).pushPoints(pts).circle(1.1).extrude(4))

# Top edge: USB-C port, headphone jack, rear vents
body = body.cut(cq.Workplane("XZ").workplane(offset=-H / 2 - 1).center(0, -1)
                .slot2D(9, 3.4).extrude(-8))
body = body.cut(cq.Workplane("XZ").workplane(offset=-H / 2 - 1).center(26, -1)
                .circle(1.8).extrude(-10))
vents = [(-12 + 4 * i, 18) for i in range(7)]
body = body.cut(cq.Workplane("XY").workplane(offset=-front - 1).pushPoints(vents)
                .slot2D(14, 1.6, angle=90).extrude(3))

# Screen (display glass), slightly below the bezel surface
screen = (cq.Workplane("XY").box(106, 62, 0.8).edges("|Z").fillet(3)
          .translate((0, 4, front - 0.8)))

# Controls
dpad = (cq.Workplane("XY").workplane(offset=front)
        .center(-77, 10).rect(24, 8).extrude(2.5)
        .union(cq.Workplane("XY").workplane(offset=front).center(-77, 10).rect(8, 24).extrude(2.5))
        .edges(">Z").fillet(0.8))
abxy = (cq.Workplane("XY").workplane(offset=front)
        .pushPoints([(77, 20), (77, 0), (67, 10), (87, 10)])
        .circle(4.3).extrude(2.2).edges(">Z").fillet(0.8))
talk = (cq.Workplane("XY").workplane(offset=front).center(-77, -24)
        .circle(7.5).extrude(2.4).edges(">Z").fillet(1.2))
startsel = (cq.Workplane("XY").workplane(offset=front)
            .pushPoints([(-14, -37), (14, -37)]).slot2D(11, 3.6).extrude(1.4))
# Shoulder buttons on the top edge, toward the back
shoulders = (cq.Workplane("XY")
             .pushPoints([(-64, H / 2 - 1), (64, H / 2 - 1)])
             .rect(34, 6).extrude(8).edges("|Y").fillet(2)
             .translate((0, 0, -6)))
power = cq.Workplane("XZ").workplane(offset=-H / 2 + 0.5).center(-24, -1).rect(8, 3).extrude(-1.5)

buttons = dpad.union(abxy).union(startsel).union(shoulders).union(power)

parts = {"body": body, "screen": screen, "buttons": buttons, "talk": talk}
for name, p in parts.items():
    cq.exporters.export(p, f"out/{name}.stl", tolerance=0.12, angularTolerance=0.25)

assy = cq.Assembly()
assy.add(body, name="body", color=cq.Color(0.82, 0.83, 0.85))
assy.add(screen, name="screen", color=cq.Color(0.05, 0.05, 0.07))
assy.add(buttons, name="buttons", color=cq.Color(0.25, 0.26, 0.29))
assy.add(talk, name="talk", color=cq.Color(0.15, 0.45, 0.95))
assy.save("out/AI-Handheld-concept.step")

allp = body.union(screen).union(buttons).union(talk)
opts = dict(showAxes=False, showHidden=False, strokeWidth=0.35, width=700, height=360,
            marginLeft=20, marginTop=20, strokeColor=(30, 30, 30))
cq.exporters.export(allp, "out/front.svg", opt={**opts, "projectionDir": (0, 0, 1)})
cq.exporters.export(allp, "out/top.svg", opt={**opts, "projectionDir": (0, 1, 0), "height": 140})
cq.exporters.export(allp, "out/side.svg", opt={**opts, "projectionDir": (1, 0, 0), "width": 200})
print("ok", allp.val().BoundingBox().xlen, allp.val().BoundingBox().ylen, allp.val().BoundingBox().zlen)
