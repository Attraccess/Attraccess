"""Fixed routes added after the outside design review (November 2026): the DC converter's input loop and enable,
the vias in the test pads, the core converter's sense line and power path, the touch ESD part's supply via. See
docs/en/hardware/touch-p4/design-notes.md, "Outside review"."""
import pcbnew

import geometry as G
from board import B_, F, IN2, unV


def dc_converter_routes(B):
    """The DC converter U104 (AP63205): input loop and enable. VIN (pin 3) and GND (pin 4) face each other across
    the package. C113 joins VIN and GND straight along the pad rows, C122 (100 nF) sits between them right at the
    pins. The EN divider stands above the converter at its EN pin (pin 2), away from the inductor and the switch
    node; R113's ground goes into the plane through its own via."""
    p = B.pad
    vin, en, gnd = p('U104', '3'), p('U104', '2'), p('U104', '4')
    c112, c113, c113g = p('C112', '1'), p('C113', '1'), p('C113', '2')
    c122, c122g = p('C122', '1'), p('C122', '2')
    B.track([c112, c113, (vin[0], c113[1]), vin], 'VDC', 0.6)
    B.track([c113g, (gnd[0], c113g[1]), gnd], 'GND', 0.6)
    B.track([c122, (c122[0], vin[1]), vin], 'VDC', 0.4)
    B.track([c122g, (c122g[0], gnd[1]), gnd], 'GND', 0.4)
    r103a, r103e, r113e, r113g = p('R103', '1'), p('R103', '2'), p('R113', '1'), p('R113', '2')
    B.track([r103a, (r103a[0], c113[1])], 'VDC', 0.6)
    B.track([r103e, r113e, (en[0], r113e[1]), en], 'DC_EN', 0.25)
    B.track([r113g, (r113g[0], r113g[1] - 0.7)], 'GND', 0.3)
    B.via(r113g[0], r113g[1] - 0.7, 'GND', size=0.6, drill=0.3)


def touch_esd_supply(B):
    """U604's supply pin (5, +3V3) into the 3.3 V plane through a via of its own right above it, between the
    touch lines (the routers did not always find one there)."""
    s = B.pad('U604', '5')
    v = (s[0], round(s[1] - 0.9, 3))
    B.track([s, v], '+3V3', 0.3)
    B.via(*v, '+3V3')


def tp_vias(B):
    """A via in every test pad (filled and capped like every via of this board), and a frame round the pad on
    the component side that no track may cross: each test point reaches its net through its via, so no track
    hangs on it as a stub. TP815 and TP803 are joined by fixed routes that go on through their vias
    (proximity_routes, core_sense_route)."""
    for ref in sorted(r for r in B.fp if r.startswith('TP')):
        pad = B.fp[ref].Pads()[0]
        x, y = unV(pad.GetPosition())
        big = pcbnew.ToMM(pad.GetSize(F).x) > 1.2
        B.via(x, y, pad.GetNetname(), size=0.6 if big else 0.5, drill=0.3 if big else 0.2)
        if ref in ('TP803', 'TP815'):
            continue
        h, w = pcbnew.ToMM(pad.GetSize(F).x) / 2 + 0.03, 0.25
        for x1, y1, x2, y2 in ((x - h - w, y - h - w, x + h + w, y - h), (x - h - w, y + h, x + h + w, y + h + w),
                               (x - h - w, y - h, x - h, y + h), (x + h, y - h, x + h + w, y + h)):
            B.keepout([(x1, y1), (x2, y1), (x2, y2), (x1, y2)], (F,), 'test point: reached through its via',
                      pours=False, tracks=True)


def shield_clip_vias(B):
    """Ground vias in each shield clip's pad (geometry.SHIELD_CLIPS), in the gaps between its paste windows:
    the clip reaches the ground planes straight down, not only through the component side's ground fill, which
    the tracks under the lid cut into pieces."""
    for x, y, along_x, offsets in G.SHIELD_CLIPS:
        for d in offsets:
            B.via(x + d if along_x else x, y if along_x else y + d, 'GND')


def core_sense_route(B):
    """The core converter's feedback divider senses VDD_HP at its first output capacitor C234: TP803 stands
    right above it, and from the via in TP803's pad the sense line runs on the back layer (over the In4 ground
    plane, away from the converter's input loop and switch node) to a via beside R204."""
    p = B.pad
    c234, tp, r204 = p('C234', '1'), p('TP803', '1'), p('R204', '1')
    B.track([c234, (c234[0], tp[1] + 1.0), tp], 'VDD_HP', 0.6)
    # The power path stays fixed, so the router never links an island of the rail through the sense line:
    # L201 to C234 through two vias and In2 (C5_EN_M runs between them on the component side; the session's link
    # there was a 0.22 mm loop round its via), and C221 into the core pour on the back layer through its own via.
    l2, c221 = p('L201', '2'), p('C221', '1')
    v1, v2 = (round(l2[0] - 0.4, 3), round(l2[1] - 0.9, 3)), (round(c234[0] - 1.15, 3), round(c234[1] + 1.15, 3))
    B.track([l2, v1], 'VDD_HP', 0.6)
    B.track([v1, v2], 'VDD_HP', 0.6, layer=IN2)
    B.track([v2, (c234[0] - 0.45, c234[1] + 0.7), c234], 'VDD_HP', 0.6)
    for v in (v1, v2):
        B.via(*v, 'VDD_HP', size=0.6, drill=0.3)
    v3 = (round(c221[0] - 0.1, 3), round(c221[1] + 1.17, 3))
    B.track([c221, (v3[0], c221[1] + 0.22), v3], 'VDD_HP', 0.4)
    B.via(*v3, 'VDD_HP', size=0.6, drill=0.3)
    vr = (r204[0], round(r204[1] - 1.15, 3))
    yk = vr[1] - (tp[0] - vr[0])
    B.track([tp, (tp[0], yk), vr], 'VDD_HP', 0.25, layer=B_)
    B.via(*vr, 'VDD_HP')
    B.track([vr, r204], 'VDD_HP', 0.25)


def dc_damping_route(B):
    """C120's minus pad to its damping resistor R120 (1 mm, the plug-in pulse peaks at about 40 A for a few
    microseconds), and R120's ground pad into the planes through two vias in the pad."""
    p = B.pad
    c, r, g = p('C120', '2'), p('R120', '1'), p('R120', '2')
    k = abs(r[1] - c[1])
    B.track([c, (r[0] - 1.2 - k, c[1]), (r[0] - 1.2, r[1]), r], 'VDC_DAMP', 1.0)
    for dx in (-0.8, 0.8):
        B.via(round(g[0] + dx, 3), g[1], 'GND', size=0.6, drill=0.3)
