"""One-piece tap tile studies in three ABS colours: transparent, white and black. What used to be a separate clear
insert (or air) is printed in transparent ABS as part of the tile.

Notches tell the prints apart: the top flange edge (+y) counts the study, the bottom edge (-y) the variant.
  1 E2    lines, slots filled clear under the white skin     | +1 bottom: E2-c, the lines run clear through the face
  2 E2D   E2 lines plus D's halo                              | +1 bottom: E2D-c, clear lines through the face
                                                              | +2 bottom: E2D-h, channel in air, halo a 1.6 mm clear wall
  3 F     16 segments, clear windows under the white skin     | +1 bottom: F-wide, windows across the whole ring
  4 F3    F with 0.4 mm white ribs every 2 mm in the windows  | +1 bottom: F3-wide
  5 D     halo step: clear channel and plinth step
  6 G     light panel: clear channel under a 0.8 mm white skin
  7 M     millimetre paper: clear face from plinth to edge, black grid (0.4 mm every 2 mm, 0.8 mm every 10 mm)
The F family fills the channel clear between black septa, so each segment is its own light guide.

Parts per tile: <name>-white, <name>-black, <name>-clear, plus the plinth inlay and keyhole in white.
    python3 build_onepiece.py <attractap-tile.3mf> <outdir>
"""
import sys, os, math
import numpy as np, trimesh, manifold3d as mf
from shapely.geometry import box
from shapely.ops import unary_union
from shapely import affinity
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
G = dict(trimesh.load(SRC, force="scene").geometry)
def to_mf(m): return mf.Manifold(mf.Mesh(vert_properties=np.asarray(m.vertices, np.float32), tri_verts=np.asarray(m.faces, np.uint32)))
def save(name, M):
    m = M.to_mesh(); m = trimesh.Trimesh(np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts), process=True)
    m = trimesh.util.concatenate([p for p in m.split(only_watertight=False) if abs(p.volume) > 0.05])
    m.export(os.path.join(OUT, f"{name}.stl"))
    print(f"{name:16s} vol {m.volume:8.1f} watertight {m.is_watertight} z {m.bounds[0][2]:.2f}-{m.bounds[1][2]:.2f}")
def rrect(h, r): r = max(r, 0.05); return box(-h + r, -h + r, h - r, h - r).buffer(r, resolution=32)
def prism(poly, z0, z1):
    out = None
    for p in getattr(poly, "geoms", [poly]):
        if p.is_empty or p.area < 1e-4: continue
        m = trimesh.creation.extrude_polygon(p, z1 - z0); m.apply_translation([0, 0, z0])
        out = to_mf(m) if out is None else out + to_mf(m)
    return out
def slab(z0, z1): return prism(rrect(30, 1), z0, z1)
def notches(top, bottom=0):
    cut = None
    for n, s in ((top, 1), (bottom, -1)):
        for i in range(n):
            x = (i - (n - 1) / 2) * 2.5
            b = prism(box(x - 0.6, 22.3, x + 0.6, 24.0) if s > 0 else box(x - 0.6, -24.0, x + 0.6, -22.3), -0.1, 0.9)
            cut = b if cut is None else cut + b
    return cut
TILE, TOP = to_mf(G["Tile"]), to_mf(G["Tile top"])
FACE, ROOF0, SKIN0 = 5.3, 4.1, 4.9
ROOF_RING = rrect(21.8, 5.4).difference(rrect(15.0, 3.6))
filled = TILE + prism(ROOF_RING, ROOF0, FACE)
GROOVE = rrect(23, 5.4).difference(rrect(19.3, 3.0))             # LEDs and 0402s stay in air
GROOVE_CUT = prism(GROOVE, -1, 0.8)
CHANNEL = prism(rrect(21.8, 5.4), 0, ROOF0) - prism(rrect(15.0, 3.6), -1, 9) - GROOVE_CUT
D_CLEAR = (prism(rrect(21.8, 5.4), 0, ROOF0) - GROOVE_CUT) + prism(rrect(15.0, 3.6), 0, FACE) \
    + prism(rrect(14.5, 4.0), FACE, 6.3)
MASK = slab(4.3, 4.5)

def emit(name, body, clear, black_extra=None, mask=True, black_add=None):
    """body: the tile before colouring; clear is cut out of it. Mask layer and plinth top are black."""
    body = body - clear
    white = body - MASK if mask else body
    black = (body ^ MASK) + TOP if mask else TOP
    if black_extra is not None: white = white - black_extra; black = black + (body ^ black_extra)
    if black_add is not None: white = white - black_add; black = black + black_add
    save(f"{name}-white", white); save(f"{name}-black", black); save(f"{name}-clear", clear)

# ---- E2 and E2D ----
LINES = None
for c, r in ((16.5, 3.0), (19.5, 4.2)):
    s = rrect(c + 0.7, r + 0.7).difference(rrect(c - 0.7, r - 0.7)); LINES = s if LINES is None else LINES.union(s)
for skin_clear, nb, suffix in ((False, 0, "w"), (True, 1, "c")):
    lines = prism(LINES, ROOF0, FACE if skin_clear else SKIN0)
    emit(f"E2-{suffix}", filled - notches(1, nb), lines)
    emit(f"E2D-{suffix}", filled - notches(2, nb), lines + D_CLEAR)
# E2D-h: E2D-c with the channel left in air, as in E2. The halo is a 1.6 mm clear wall around the plinth core,
# from the back up to the plinth's top; the core inside it stays white and reflects.
HALO = prism(rrect(15.0, 3.6).difference(rrect(13.4, 2.0)), 0, FACE) \
    + prism(rrect(14.5, 4.0).difference(rrect(12.9, 2.4)), FACE, 6.3)
emit("E2D-h", filled - notches(2, 2), prism(LINES, ROOF0, FACE) + HALO)

# ---- F and F3: walls at 0 and +-10.7 mm along each side and on the diagonals, black below the roof ----
walls2d = []
for ang in (0, 90, 180, 270):
    for a in (0.0, 10.7, -10.7):
        walls2d.append(affinity.rotate(box(a - 0.6, 14.0, a + 0.6, 21.0), ang, origin=(0, 0)))
for ang in (45, 135, 225, 315):
    walls2d.append(affinity.rotate(box(-0.6, 14.0 * math.sqrt(2), 0.6, 21.0 * math.sqrt(2)), ang - 90, origin=(0, 0)))
WALLS = unary_union(walls2d)
SEPTA = prism(WALLS.intersection(ROOF_RING), 0.0, ROOF0 + 0.05)
ribs2d = []                                                       # 0.4 mm ribs at odd mm, across the band
for k in range(-23, 24, 2):
    ribs2d.append(box(k - 0.2, 0, k + 0.2, 25))
SIDE = unary_union(ribs2d)
from shapely.geometry import Polygon
wedge = Polygon([(0, 0), (-30, 30), (30, 30)])
RIBS = unary_union([affinity.rotate(SIDE.intersection(wedge), a, origin=(0, 0)) for a in (0, 90, 180, 270)])
LOW = slab(-1, ROOF0)
for top, ribs in ((3, False), (4, True)):
    for wide, nb in ((False, 0), (True, 1)):
        band = ROOF_RING if wide else rrect(20.4, 2.0).difference(rrect(15.6, 1.0))
        win = band.difference(WALLS)
        if ribs: win = win.difference(RIBS)
        clear = (prism(win, ROOF0 - 0.05, SKIN0) + CHANNEL) - SEPTA
        body = filled + SEPTA - notches(top, nb)
        name = ("F3" if ribs else "F") + ("-wide" if wide else "")
        emit(name, body, clear, black_extra=LOW)

# ---- D halo, G light panel ----
emit("D", filled - notches(5), D_CLEAR)
emit("G", filled - notches(6), prism(ROOF_RING, 0, 4.5) - GROOVE_CUT, mask=False)

# ---- M millimetre paper ----
plinth = TILE ^ slab(5.6, 6.0)
plinth_fp = mf.Manifold.extrude(plinth.project(), 10).translate([0, 0, -1])
face = (filled ^ slab(4.5, FACE)) - plinth_fp
grid = []
for k in range(-24, 25, 2):
    w = 0.4 if k % 10 else 0.8
    grid += [box(k - w / 2, -25, k + w / 2, 25), box(-25, k - w / 2, 25, k + w / 2)]
GRID = prism(unary_union(grid), 4.9, FACE + 0.01) ^ face
clear = (face - GRID) + (prism(ROOF_RING, 0, 4.5) - GROOVE_CUT)
body = filled - notches(7)
emit("M", body, clear, mask=False, black_add=GRID)

for n, key in (("Tile inlay", "inlay-white"), ("Tile keyhole", "keyhole-white")):
    G[n].export(os.path.join(OUT, f"{key}.stl"))
