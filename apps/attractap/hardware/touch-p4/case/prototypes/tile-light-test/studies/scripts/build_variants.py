"""Tap tile light-study variants A, A2, E, F from the case's tile print file (attractap-tile.3mf).

Print orientation: back on the plate at z 0, face at z 5.3, plinth top at z 7.1. Roof z 4.1-5.3 over the channel
(15 to 21.8 mm from the centre), dot holes z 4.1-4.9 under a 0.4 mm skin.

Each variant is written as separate meshes per colour: <variant>-white.stl and <variant>-black.stl, plus the
unchanged plinth parts (top black, inlay and keyhole white). Usage: python3 build_variants.py <tile.3mf> <outdir>
"""
import sys, os, math
import numpy as np, trimesh, manifold3d as mf
from shapely.geometry import box, Polygon
from shapely import affinity

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
scene = trimesh.load(SRC, force="scene")
G = {n: g for n, g in scene.geometry.items()}

def to_mf(m):
    return mf.Manifold(mf.Mesh(vert_properties=np.asarray(m.vertices, np.float32), tri_verts=np.asarray(m.faces, np.uint32)))

def to_tm(M):
    m = M.to_mesh()
    return trimesh.Trimesh(np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts), process=True)

def rrect(h, r):
    return box(-h + r, -h + r, h - r, h - r).buffer(r, resolution=32)

def prism(poly, z0, z1):
    out = None
    for p in getattr(poly, "geoms", [poly]):
        m = trimesh.creation.extrude_polygon(p, z1 - z0)
        m.apply_translation([0, 0, z0])
        M = to_mf(m)
        out = M if out is None else out + M
    return out

TILE = to_mf(G["Tile"])
FACE, ROOF0, SKIN0 = 5.3, 4.1, 4.9
CH_OUT, CH_IN = rrect(21.8, 5.4), rrect(15.0, 3.6)
ROOF_RING = CH_OUT.difference(CH_IN)

def slab(z0, z1):
    return prism(rrect(30, 1), z0, z1)

def notches(n):
    """n notches in the flange's top edge, cut from the back, to tell the prints apart."""
    cut = None
    for i in range(n):
        x = (i - (n - 1) / 2) * 2.5
        b = prism(box(x - 0.6, 22.3, x + 0.6, 24.0), -0.1, 0.9)
        cut = b if cut is None else cut + b
    return cut

def filled_roof(tile):
    """The tile with its dot holes filled: a solid roof z 4.1-5.3."""
    return tile + prism(ROOF_RING, ROOF0, FACE)

def save(name, parts):
    for colour, M in parts.items():
        m = to_tm(M)
        keep = [p for p in m.split(only_watertight=False) if abs(p.volume) > 0.5]
        m = trimesh.util.concatenate(keep)
        m.export(os.path.join(OUT, f"{name}-{colour}.stl"))
        print(name, colour, "vol %.1f" % m.volume, "watertight", m.is_watertight, m.bounds.round(2).tolist())

def mask_split(body, z0, z1):
    s = slab(z0, z1)
    return body - s, body ^ s

# A: today's dots, black mask z 4.3-4.5 (white reflector z 4.1-4.3 below it)
t = TILE - notches(1)
w, k = mask_split(t, 4.3, 4.5)
save("A", {"white": w, "black": k})

# A2: mask directly on the channel ceiling, z 4.1-4.3
t = TILE - notches(2)
w, k = mask_split(t, 4.1, 4.3)
save("A2", {"white": w, "black": k})

# E: two continuous lines (0.9 mm slots) at 16.5 and 19.5 mm, corner radius 3.0 and 4.2, mask z 4.3-4.5
t = filled_roof(TILE) - notches(3)
for c, r in ((16.5, 3.0), (19.5, 4.2)):
    t = t - prism(rrect(c + 0.45, r + 0.45).difference(rrect(c - 0.45, r - 0.45)), ROOF0 - 0.1, SKIN0)
w, k = mask_split(t, 4.3, 4.5)
save("E", {"white": w, "black": k})

# F: 16 windows (band 15.6-20.4 mm), split by 1.2 mm walls at 0 and +-10.7 mm along each side and on the corner
# diagonals; the walls continue down through the channel as septa (to 21.0 mm out, clear of the 0402s at 22 mm).
walls2d = []
for ang in (0, 90, 180, 270):
    for a in (0.0, 10.7, -10.7):
        walls2d.append(affinity.rotate(box(a - 0.6, 14.0, a + 0.6, 21.0), ang, origin=(0, 0)))
for ang in (45, 135, 225, 315):
    walls2d.append(affinity.rotate(box(-0.6, 14.0 * math.sqrt(2), 0.6, 21.0 * math.sqrt(2)), ang - 90, origin=(0, 0)))
from shapely.ops import unary_union
WALLS = unary_union(walls2d)
band = rrect(20.4, 2.0).difference(rrect(15.6, 1.0))
windows = band.difference(WALLS)
t = filled_roof(TILE) - notches(4)
t = t - prism(windows, ROOF0 - 0.1, SKIN0)
septa = prism(WALLS.intersection(ROOF_RING), 0.0, ROOF0 + 0.05)
t = t + septa
low = slab(-1, ROOF0)
white = t - low
black_low = t ^ low
w, k = mask_split(white, 4.3, 4.5)
save("F", {"white": w, "black": k, "black-low": black_low})

# plinth parts, unchanged
for n, key in (("Tile top", "plinth-black"), ("Tile inlay", "inlay-white"), ("Tile keyhole", "keyhole-white")):
    G[n].export(os.path.join(OUT, f"{key}.stl"))
