"""E2 (two 1.4 mm light lines) as a one-piece white + black tile, and E2+D as D's two-part frame with the same slots
(reuses D's clear insert and D's cap). Notches: E2 = 5, E2+D frame = 6.
    python3 build_e2.py <attractap-tile.3mf> <outdir>
"""
import sys, os
import numpy as np, trimesh, manifold3d as mf
from shapely.geometry import box
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
G = dict(trimesh.load(SRC, force="scene").geometry)
def to_mf(m): return mf.Manifold(mf.Mesh(vert_properties=np.asarray(m.vertices, np.float32), tri_verts=np.asarray(m.faces, np.uint32)))
def save(name, M):
    m = M.to_mesh(); m = trimesh.Trimesh(np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts), process=True)
    m = trimesh.util.concatenate([p for p in m.split(only_watertight=False) if abs(p.volume) > 0.5])
    m.export(os.path.join(OUT, f"{name}.stl"))
    print(f"{name:14s} vol {m.volume:8.1f} watertight {m.is_watertight} z {m.bounds[0][2]:.2f}-{m.bounds[1][2]:.2f}")
def rrect(h, r): r = max(r, 0.05); return box(-h + r, -h + r, h - r, h - r).buffer(r, resolution=32)
def prism(poly, z0, z1):
    out = None
    for p in getattr(poly, "geoms", [poly]):
        m = trimesh.creation.extrude_polygon(p, z1 - z0); m.apply_translation([0, 0, z0])
        out = to_mf(m) if out is None else out + to_mf(m)
    return out
def slab(z0, z1): return prism(rrect(30, 1), z0, z1)
def notches(n):
    cut = None
    for i in range(n):
        x = (i - (n - 1) / 2) * 2.5
        b = prism(box(x - 0.6, 22.3, x + 0.6, 24.0), -0.1, 0.9); cut = b if cut is None else cut + b
    return cut
TILE = to_mf(G["Tile"]); FACE, ROOF0, SKIN0 = 5.3, 4.1, 4.9
filled = TILE + prism(rrect(21.8, 5.4).difference(rrect(15.0, 3.6)), ROOF0, FACE)
HW = 0.7
slots = None
for c, r in ((16.5, 3.0), (19.5, 4.2)):
    s = prism(rrect(c + HW, r + HW).difference(rrect(c - HW, r - HW)), ROOF0 - 0.1, SKIN0); slots = s if slots is None else slots + s
def split(body, name):
    m = slab(4.3, 4.5); save(f"{name}-white", body - m); save(f"{name}-black", body ^ m)
split(filled - slots - notches(5), "E2")
split(filled - prism(rrect(15.0, 3.6), -1, 8) - slots - notches(6), "E2D")
for n, key in (("Tile top", "plinth-black"), ("Tile inlay", "inlay-white"), ("Tile keyhole", "keyhole-white")):
    G[n].export(os.path.join(OUT, f"{key}.stl"))
