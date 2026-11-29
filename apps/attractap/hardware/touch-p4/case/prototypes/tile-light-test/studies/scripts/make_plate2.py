# H2S plate 2: frames C, D, H, G (+ G's plinth) and caps C, D, H printed face down. Filament 1 = black, 2 = white.
import zipfile, sys, os, trimesh, numpy as np
src, out = sys.argv[1], sys.argv[2]
B, W = 1, 2
SUP = {"enable_support": "1", "support_type": "normal(auto)", "support_style": "snug", "support_on_build_plate_only": "1",
       "support_top_z_distance": "0.2", "support_interface_top_layers": "2", "bridge_no_support": "0",
       "sparse_infill_density": "100%", "support_filament": "2", "support_interface_filament": "2"}
NOSUP = {"enable_support": "0", "sparse_infill_density": "100%"}
RANGES = [(3.8, 4.9, 0.1), (4.9, 5.3, 0.2), (5.3, 7.1, 0.1)]
OBJ = [  # name, (x, y), parts [(file, filament)], options, blocker z or None, flip
    ("frame-C", (141.4, 157.2), [("C-frame-white", W), ("C-frame-black", B)], SUP, 4.35, False),
    ("frame-D", (198.6, 157.2), [("D-frame-white", W), ("D-frame-black", B)], SUP, 4.35, False),
    ("frame-H", (141.4, 100.0), [("H-frame-white", W), ("H-frame-black", B)], SUP, 4.35, False),
    ("tile-G", (198.6, 100.0), [("G-frame-white", W), ("G-plinth-black", B), ("G-inlay-white", W), ("G-keyhole-white", W)], SUP, 4.65, False),
    ("cap-C", (120.0, 214.0), [("C-cap-black", B), ("C-cap-skin-white", W), ("C-cap-keyhole-white", W)], NOSUP, None, True),
    ("cap-D", (170.0, 214.0), [("D-cap-black", B), ("D-cap-inlay-white", W), ("D-cap-keyhole-white", W)], NOSUP, None, True),
    ("cap-H", (220.0, 214.0), [("H-cap-black", B), ("H-cap-skin-white", W), ("H-cap-keyhole-white", W)], NOSUP, None, True),
]
def mesh_xml(m):
    v = '\n'.join(f'<vertex x="{a:.5f}" y="{b:.5f}" z="{c:.5f}"/>' for a, b, c in m.vertices)
    t = '\n'.join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in m.faces)
    return f'<mesh>\n<vertices>\n{v}\n</vertices>\n<triangles>\n{t}\n</triangles>\n</mesh>'
res, items, settings, ranges = [], [], [], []
nid = 1
for idx, (name, (cx, cy), pl, opts, blk, flip) in enumerate(OBJ, 1):
    parts = []
    for fn, ex in pl:
        m = trimesh.load(f"{src}/{fn}.stl")
        if flip:  # half a turn about X, face on the plate: (x, y, z) -> (x, -y, 7.1 - z)
            v = m.vertices.copy(); v[:, 1] *= -1; v[:, 2] = 7.1 - v[:, 2]; m = trimesh.Trimesh(v, m.faces, process=False)
        res.append(f'  <object id="{nid}" type="model">\n{mesh_xml(m)}\n  </object>'); parts.append((nid, fn, "normal_part", ex)); nid += 1
    if blk is not None:
        bx = trimesh.creation.box(bounds=[[-25, -25, blk], [25, 25, 7.3]])
        res.append(f'  <object id="{nid}" type="model">\n{mesh_xml(bx)}\n  </object>'); parts.append((nid, "Support blocker above roof", "support_blocker", None)); nid += 1
    comp = '\n'.join(f'    <component objectid="{p}"/>' for p, *_ in parts)
    res.append(f'  <object id="{nid}" type="model">\n   <components>\n{comp}\n   </components>\n  </object>')
    items.append(f'  <item objectid="{nid}" transform="1 0 0 0 1 0 0 0 1 {cx} {cy} 0" printable="1"/>')
    ps = [f'    <part id="{p}" subtype="{st}">\n      <metadata key="name" value="{n}"/>' + (f'\n      <metadata key="extruder" value="{ex}"/>' if ex else '') + '\n    </part>' for p, n, st, ex in parts]
    o = ''.join(f'\n    <metadata key="{k}" value="{v}"/>' for k, v in opts.items())
    settings.append(f'  <object id="{nid}">\n    <metadata key="name" value="{name}"/>\n    <metadata key="extruder" value="{W}"/>{o}\n' + '\n'.join(ps) + '\n  </object>')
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
