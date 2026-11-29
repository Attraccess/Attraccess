"""Every reference designator's schematic sheet and position, and its board position (mm from the board's
top left corner), for the guide's viewers. Usage: positions.py <touch-p4 dir> <out.json>"""
import sys, os, json, glob
ROOT, OUT = sys.argv[1:3]
sys.path.insert(0, os.path.join(ROOT, 'scripts/bootstrap'))
import sexpr
K = os.path.join(ROOT, 'kicad')
SHEETS = {'power': 'Power', 'mcu': 'MCU', 'mcu_power': 'MCU_Power', 'wifi': 'WiFi', 'eth': 'Ethernet', 'nfc': 'NFC',
          'display': 'Display', 'ui': 'UI', 'mech': 'Mechanical'}
def prop(node, name):
    for p in sexpr.find(node, 'property'):
        if p[1] == name:
            return p[2]
sch = {}
for key, title in SHEETS.items():
    tree = sexpr.loads(open(os.path.join(K, 'attractap-touch-p4-%s.kicad_sch' % key)).read())
    for s in sexpr.find(tree, 'symbol'):
        ref = prop(s, 'Reference')
        at = sexpr.first(s, 'at')
        if not ref or ref.startswith('#') or at is None:
            continue
        sch.setdefault(ref, {'sheet': title, 'x': float(at[1]), 'y': float(at[2]), 'value': prop(s, 'Value')})
pcb = sexpr.loads(open(os.path.join(K, 'attractap-touch-p4.kicad_pcb')).read())
xs, ys = [], []
for g in sexpr.find(pcb, 'gr_line') + sexpr.find(pcb, 'gr_arc') + sexpr.find(pcb, 'gr_rect'):
    if sexpr.first(g, 'layer')[1] != 'Edge.Cuts':
        continue
    for tag in ('start', 'end', 'mid'):
        e = sexpr.first(g, tag)
        if e is not None:
            xs.append(float(e[1])); ys.append(float(e[2]))
ox, oy = min(xs), min(ys)
brd = {}
for f in sexpr.find(pcb, 'footprint'):
    ref = prop(f, 'Reference'); at = sexpr.first(f, 'at')
    if ref:
        brd[ref] = {'x': round(float(at[1]) - ox, 2), 'y': round(float(at[2]) - oy, 2), 'fp': str(f[1]).split(':')[-1]}
json.dump({'sch': sch, 'pcb': brd, 'origin': [ox, oy], 'size': [max(xs) - ox, max(ys) - oy]}, open(OUT, 'w'))
print('positions: %d symbols, %d footprints' % (len(sch), len(brd)))
