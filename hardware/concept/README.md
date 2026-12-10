# Concept hardware files

Rough first concepts from 2026-12-09. Dimensions are placeholders.

| File | What it is |
| --- | --- |
| `Forge-concept.step` | 3D model of the shell, screen and buttons. Opens in Fusion 360 or Onshape |
| `Forge-drawing.pdf` / `.svg` / `.png` | Drawing sheet: top, front and right-side views, about 200 × 92 × 26.5 mm |
| `Forge-board-concept.pdf` / `.svg` / `.png` | Board placement sketch, front and back sides |
| `Forge-3d-viewer.html` | Open in a browser: rotate the model, change shell colour, "See inside" |
| `stl/` | STL meshes used by the viewer (shell parts and inside parts) |
| `source/` | Python scripts that generate everything above (CadQuery + cairosvg) |

Regenerate: `pip install cadquery cairosvg`, then from `source/` run `mkdir -p out && python model.py && python views.py && python pcb.py`.
