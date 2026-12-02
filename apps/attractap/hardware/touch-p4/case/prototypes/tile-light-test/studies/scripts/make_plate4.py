# Plate 4: one-piece tiles (E2, E2D, F, F3, D, G, M) in transparent, white and black ABS (from build_onepiece.py).
# make_plate4.py <stldir> <out.3mf> [tile ...]: with tile names, a plate of just those (plate 5: E2D-h).
# Filament 1 = black, 2 = white, 3 = transparent.
import zipfile, sys, os, trimesh
src, out = sys.argv[1], sys.argv[2]
B, W, T = 1, 2, 3
TILES = [("E2-w", (92.0, 204.0)), ("E2-c", (144.0, 204.0)), ("E2D-w", (196.0, 204.0)), ("E2D-c", (248.0, 204.0)), ("F", (92.0, 152.0)), ("F-wide", (144.0, 152.0)), ("F3", (196.0, 152.0)), ("F3-wide", (248.0, 152.0)), ("D", (92.0, 100.0)), ("G", (144.0, 100.0)), ("M", (196.0, 100.0))]
if len(sys.argv) > 3:                    # only the named tiles, in a row at the plate centre (plate 5: E2D-h)
    TILES = [(n, (170.0 + 52.0 * (i - (len(sys.argv) - 4) / 2), 160.0)) for i, n in enumerate(sys.argv[3:])]
COMMON = [("inlay-white", W), ("keyhole-white", W)]
SUPPORT = {"enable_support": "1", "support_type": "normal(auto)", "support_style": "snug", "support_on_build_plate_only": "1",
           "support_top_z_distance": "0.2", "support_interface_top_layers": "2", "bridge_no_support": "0",
           "sparse_infill_density": "100%", "support_filament": "2", "support_interface_filament": "2"}
RANGES = [(3.8, 4.9, 0.1), (4.9, 5.3, 0.2), (5.3, 7.1, 0.1)]
def mesh_xml(m):
    v = '\n'.join(f'<vertex x="{a:.5f}" y="{b:.5f}" z="{c:.5f}"/>' for a, b, c in m.vertices)
    t = '\n'.join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in m.faces)
    return f'<mesh>\n<vertices>\n{v}\n</vertices>\n<triangles>\n{t}\n</triangles>\n</mesh>'
def box(x0, y0, z0, x1, y1, z1):
    return trimesh.creation.box(bounds=[[x0, y0, z0], [x1, y1, z1]])
res, items, settings, ranges = [], [], [], []
nid = 1
for idx, (name, (cx, cy)) in enumerate(TILES, 1):
    pl = [(f"{name}-white", W), (f"{name}-black", B), (f"{name}-clear", T)] + COMMON
    parts = []
    for fn, ex in pl:
        res.append(f'  <object id="{nid}" type="model">\n{mesh_xml(trimesh.load(f"{src}/{fn}.stl"))}\n  </object>'); parts.append((nid, fn, "normal_part", ex)); nid += 1
    res.append(f'  <object id="{nid}" type="model">\n{mesh_xml(box(-25, -25, 4.35, 25, 25, 7.3))}\n  </object>'); parts.append((nid, "Support blocker above roof", "support_blocker", None)); nid += 1
    comp = '\n'.join(f'    <component objectid="{p}"/>' for p, *_ in parts)
    res.append(f'  <object id="{nid}" type="model">\n   <components>\n{comp}\n   </components>\n  </object>')
    items.append(f'  <item objectid="{nid}" transform="1 0 0 0 1 0 0 0 1 {cx} {cy} 0" printable="1"/>')
    ps = []
    for p, n, st, ex in parts:
        e = f'\n      <metadata key="extruder" value="{ex}"/>' if ex else ''
        ps.append(f'    <part id="{p}" subtype="{st}">\n      <metadata key="name" value="{n}"/>{e}\n    </part>')
    opts = ''.join(f'\n    <metadata key="{k}" value="{v}"/>' for k, v in SUPPORT.items())
    settings.append(f'  <object id="{nid}">\n    <metadata key="name" value="tile-{name}"/>\n    <metadata key="extruder" value="{W}"/>{opts}\n' + '\n'.join(ps) + '\n  </object>')
    rr = ''.join(f'\n  <range min_z="{a}" max_z="{b}">\n   <option opt_key="layer_height">{h}</option>\n  </range>' for a, b, h in RANGES)
    ranges.append(f' <object id="{idx}">{rr}\n </object>')
    nid += 1
model = ('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">\n'
         ' <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n' + '\n'.join(res) + '\n </resources>\n <build>\n' + '\n'.join(items) + '\n </build>\n</model>\n')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="config" ContentType="text/xml"/>\n <Default Extension="xml" ContentType="text/xml"/>\n</Types>\n')
    z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n')
    z.writestr('3D/3dmodel.model', model)
    z.writestr('Metadata/model_settings.config', '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n' + '\n'.join(settings) + '\n</config>\n')
    z.writestr('Metadata/layer_config_ranges.xml', '<?xml version="1.0" encoding="utf-8"?>\n<objects>\n' + '\n'.join(ranges) + '\n</objects>\n')
print('ok', out)
