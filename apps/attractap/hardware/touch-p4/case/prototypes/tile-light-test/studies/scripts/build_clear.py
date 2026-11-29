"""Two-part test versions of the transparent tile variants C (lit outline), D (halo step), G (light panel) and
H (C + D + E), from the case's tile print file. The clear parts print in transparent PLA on the A1 mini; frame and
caps in ABS on the H2S. In transparent ABS they later become one print.

Print orientation of the tile: back on the plate at z 0, face at z 5.3, plinth top at z 7.1.

    python3 build_clear.py <attractap-tile.3mf> <outdir>
"""
import sys, os
import numpy as np, trimesh, manifold3d as mf
from shapely.geometry import box

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
G = dict(trimesh.load(SRC, force="scene").geometry)

def to_mf(m):
    return mf.Manifold(mf.Mesh(vert_properties=np.asarray(m.vertices, np.float32), tri_verts=np.asarray(m.faces, np.uint32)))

def to_tm(M):
    m = M.to_mesh()
    m = trimesh.Trimesh(np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts), process=True)
    keep = [p for p in m.split(only_watertight=False) if abs(p.volume) > 0.5]
    return trimesh.util.concatenate(keep)

def rrect(h, r):
    r = max(r, 0.05)
    return box(-h + r, -h + r, h - r, h - r).buffer(r, resolution=32)

def prism(poly, z0, z1):
    out = None
    for p in getattr(poly, "geoms", [poly]):
        m = trimesh.creation.extrude_polygon(p, z1 - z0); m.apply_translation([0, 0, z0])
        out = to_mf(m) if out is None else out + to_mf(m)
    return out

def slab(z0, z1):
    return prism(rrect(30, 1), z0, z1)

TILE, TOP, INLAY, KEY = (to_mf(G[n]) for n in ("Tile", "Tile top", "Tile inlay", "Tile keyhole"))
FACE, ROOF0, SKIN0 = 5.3, 4.1, 4.9
C = 0.15                                   # PLA insert to ABS frame, per side
ROOF_RING = rrect(21.8, 5.4).difference(rrect(15.0, 3.6))
OUTLINE = rrect(12.9, 2.6).difference(rrect(11.9, 1.6))
RIDGE = rrect(12.8, 2.5).difference(rrect(12.0, 1.7))          # outline window, 0.1 clearance per side
GROOVE = rrect(23, 5.4).difference(rrect(19.3, 3.0))           # LEDs (19.8-23 mm) and 0402s (22 mm) under the insert

def notches(n):
    cut = None
    for i in range(n):
        x = (i - (n - 1) / 2) * 2.5
        b = prism(box(x - 0.6, 22.3, x + 0.6, 24.0), -0.1, 0.9)
        cut = b if cut is None else cut + b
    return cut

def save(name, M):
    m = to_tm(M)
    m.export(os.path.join(OUT, f"{name}.stl"))
    print(f"{name:18s} vol {m.volume:8.1f} watertight {m.is_watertight} z {m.bounds[0][2]:.2f}-{m.bounds[1][2]:.2f} "
          f"xy {m.bounds[1][0]:.2f}")

filled = TILE + prism(ROOF_RING, ROOF0, FACE)

def mask(frame, name):
    s = slab(4.3, 4.5)
    save(f"{name}-frame-white", frame - s)
    save(f"{name}-frame-black", frame ^ s)

# ---- frames (H2S) ----
centre_all = prism(rrect(15.0, 3.6), -1, 8)
mask(filled - centre_all - notches(2), "D")
slots = None
for c, r in ((16.5, 3.0), (19.5, 4.2)):
    s = prism(rrect(c + 0.45, r + 0.45).difference(rrect(c - 0.45, r - 0.45)), ROOF0 - 0.1, SKIN0)
    slots = s if slots is None else slots + s
mask(filled - centre_all - slots - notches(3), "H")
mask(filled - prism(rrect(15.0, 3.6), -1, ROOF0) - prism(rrect(14.5, 4.0), ROOF0 - 0.01, 8) - prism(rrect(14.7, 4.2), FACE - 0.01, 8) - notches(1), "C")
gframe = filled - prism(ROOF_RING, -1, 4.5) - notches(4)
save("G-frame-white", gframe)

# ---- clear inserts (A1 mini, transparent PLA), printed as they sit: back down ----
lower = prism(rrect(21.8 - C, 5.4 - C), 0, ROOF0 - 0.1) - prism(GROOVE, -1, 0.8)
up_c = prism(rrect(14.5 - C, 4.0 - C), 0.0, FACE) + prism(rrect(13.6 - C, 3.1 - C), FACE, 6.3) + prism(RIDGE, 6.3, 6.7)
up_d = prism(rrect(15.0 - C, 3.6 - C), 0.0, FACE) + prism(rrect(14.5, 4.0), FACE, 6.3)
save("C-insert-clear", lower + up_c)
save("D-insert-clear", lower + up_d)
save("H-insert-clear", lower + up_d + prism(RIDGE, 6.3, 6.7))
save("G-insert-clear", prism(rrect(21.8 - C, 5.4 - C).difference(rrect(15.0 + C, 3.6 + C)), 0, 4.4) - prism(GROOVE, -1, 0.8))

# ---- caps (H2S), in tile position; the plate builder turns them face down ----
lit_top = TOP - prism(OUTLINE, 6.2, 7.2)
lit_skin = INLAY ^ slab(6.7, 7.3)
save("D-cap-black", TOP); save("D-cap-inlay-white", INLAY); save("D-cap-keyhole-white", KEY)
save("H-cap-black", lit_top); save("H-cap-skin-white", lit_skin); save("H-cap-keyhole-white", KEY)
skirt = prism(rrect(14.5, 4.0).difference(rrect(13.6, 3.1)), FACE, 6.3 + 0.01)
save("C-cap-black", lit_top + skirt); save("C-cap-skin-white", lit_skin); save("C-cap-keyhole-white", KEY)
save("G-plinth-black", TOP); save("G-inlay-white", INLAY); save("G-keyhole-white", KEY)
