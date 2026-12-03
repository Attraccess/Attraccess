"""Footprints this project draws itself for the shield over the ESP32-P4 (the clips and the lid), and attaching a
footprint's 3D model. make_lib.py writes them into kicad/lib/attractap.pretty."""
from sexpr import Sym, dumps
import geometry

MODEL_DIR = '${KIPRJMOD}/lib/attractap.3dshapes/'


def attach_model(tree, name):
    """The footprint's 3D model from kicad/lib/attractap.3dshapes, placed as lib_models.MODELS says."""
    import lib_models
    if name not in lib_models.MODELS:
        return
    _src, off, rot = lib_models.MODELS[name]
    tree[:] = [i for i in tree if not (isinstance(i, list) and i and i[0] == 'model')]
    tree.append([Sym('model'), MODEL_DIR + name + '.stpz', [Sym('offset'), [Sym('xyz')] + list(off)],
                 [Sym('scale'), [Sym('xyz'), 1, 1, 1]], [Sym('rotate'), [Sym('xyz')] + list(rot)]])


CLIP_NAME = 'ShieldClip_ICSRC6508'
LID_NAME = 'Shield_Lid_P4'


def _line(x1, y1, x2, y2, layer, width):
    S = Sym
    return [S('fp_line'), [S('start'), x1, y1], [S('end'), x2, y2],
            [S('stroke'), [S('width'), width], [S('type'), S('solid')]], [S('layer'), layer]]


def _box(x1, y1, x2, y2, layer, width):
    return [_line(a[0], a[1], b[0], b[1], layer, width) for a, b in (
        ((x1, y1), (x2, y1)), ((x2, y1), (x2, y2)), ((x2, y2), (x1, y2)), ((x1, y2), (x1, y1)))]


def clip_footprint():
    """The shield clip ICT ICSRC6508SFR (LCSC C238199): ICT's land pattern, one 6.7 x 0.9 mm pad, and its paste
    in three windows (1.1, 1.0 and 1.1 mm long, 0.8 mm wide, outer ends 6.4 mm apart). The gaps between the
    windows take the ground vias (geometry.SHIELD_CLIPS), so no via lies under paste."""
    S = Sym
    (pw, ph) = geometry.SHIELD_CLIP_PAD
    fp = [S('footprint'), CLIP_NAME, [S('version'), 20240108], [S('generator'), 'attractap_make_lib'],
          [S('layer'), 'F.Cu'],
          [S('descr'), 'RFI shield clip ICT ICSRC6508SFR, 6.5 x 0.8 mm, 1.21 mm high, for a 0.2 mm shield wall '
                       '(ICT drawing ICSRC6508SFR rev C)'],
          [S('tags'), 'shield clip RFI'],
          [S('property'), 'Reference', 'REF**', [S('at'), 0, -1.2, 0], [S('layer'), 'F.Fab'],
           [S('effects'), [S('font'), [S('size'), 0.5, 0.5], [S('thickness'), 0.08]]]],
          [S('property'), 'Value', CLIP_NAME, [S('at'), 0, 1.2, 0], [S('layer'), 'F.Fab'],
           [S('effects'), [S('font'), [S('size'), 0.5, 0.5], [S('thickness'), 0.08]]]],
          [S('attr'), S('smd')]]
    fp += _box(-3.25, -0.4, 3.25, 0.4, 'F.Fab', 0.05)
    fp += _box(-pw / 2 - 0.1, -ph / 2 - 0.1, pw / 2 + 0.1, ph / 2 + 0.1, 'F.CrtYd', 0.05)
    fp.append([S('pad'), '1', S('smd'), S('rect'), [S('at'), 0, 0], [S('size'), pw, ph],
               [S('layers'), 'F.Cu', 'F.Mask']])
    for x, w in ((-2.65, 1.1), (0.0, 1.0), (2.65, 1.1)):
        fp.append([S('pad'), '', S('smd'), S('rect'), [S('at'), x, 0], [S('size'), w, 0.8], [S('layers'), S('F.Paste')]])
    attach_model(fp, CLIP_NAME)
    return dumps(fp) + '\n'


def lid_footprint():
    """The shield lid over the ESP32-P4: no copper, its wall outline on the fabrication and user drawing layers and
    its 3D model, so that renders, the mock board and the case check see it. Origin: the centre of SHIELD_WALL."""
    S = Sym
    x1, y1, x2, y2 = geometry.SHIELD_WALL
    hw, hh = (x2 - x1) / 2, (y2 - y1) / 2
    fp = [S('footprint'), LID_NAME, [S('version'), 20240108], [S('generator'), 'attractap_make_lib'],
          [S('layer'), 'F.Cu'],
          [S('descr'), 'Snap-on shield lid over the ESP32-P4 block, 0.2 mm sheet, %.1f mm high; walls on the clip '
                       'lines (geometry.SHIELD_WALL). Fitted by hand after assembly' % geometry.SHIELD_LID_H],
          [S('property'), 'Reference', 'REF**', [S('at'), -hw + 3.0, -hh + 1.0, 0], [S('layer'), 'F.Fab'],
           [S('effects'), [S('font'), [S('size'), 0.8, 0.8], [S('thickness'), 0.12]]]],
          [S('property'), 'Value', LID_NAME, [S('at'), 0, hh + 1.0, 0], [S('layer'), 'Dwgs.User'],
           [S('effects'), [S('font'), [S('size'), 0.8, 0.8], [S('thickness'), 0.12]]]],
          [S('attr'), S('exclude_from_pos_files'), S('exclude_from_bom'), S('allow_missing_courtyard')]]
    fp += _box(-hw, -hh, hw, hh, 'Dwgs.User', 0.15)
    fp.append([S('fp_text'), S('user'), 'SHIELD LID', [S('at'), 0, hh - 1.0, 0], [S('layer'), 'Dwgs.User'],
               [S('effects'), [S('font'), [S('size'), 0.8, 0.8], [S('thickness'), 0.12]]]])
    attach_model(fp, LID_NAME)
    return dumps(fp) + '\n'


GENERATED = {CLIP_NAME: clip_footprint, LID_NAME: lid_footprint}
