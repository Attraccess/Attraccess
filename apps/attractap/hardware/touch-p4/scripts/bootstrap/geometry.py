"""Board geometry shared by the placement and the board builder.

Coordinates are millimetres in KiCad's top view of F.Cu: x to the right, y down.
F.Cu is the component side and faces the wall (product back). B.Cu carries the
NFC loop and faces the user; the display is taped onto that side.
"""

import math

BOARD_W = 86.0
BOARD_H = 145.5              # 143.5 until the NFC loop became the copy of the red PN532 module's (December 2026)
ORIGIN = (60.0, 30.0)          # where the board's top-left corner sits on the KiCad sheet

# Display (cover lens 84.3 x 84.3, centred on the board width)
LENS = (0.85, 7.0, 85.15, 91.3)            # x1, y1, x2, y2
LCM = (5.6, 12.8, 80.4, 89.4)              # metal-backed LCD module behind the lens

# Bare ground pads on the display side, behind the LCD module: for conductive tape or foam that ties
# the LCD's metal back to ground (centre x, y; each LCD_GROUND_PAD mm square). They are openings in
# the solder mask over the ground fill, placed where that fill has no track and no via.
# None lies under the folded display flex (FLEX_BEHIND_LCD).
LCD_GROUND_PADS = ((12.0, 23.5), (64.2, 37.2), (48.0, 17.0), (18.0, 36.5))
LCD_GROUND_PAD = 5.0

# The display flex (measured on a sample panel, 26 November 2026). It leaves the LCD module's lower edge
# and folds 180 degrees round that edge onto the module's metal back, where it lies flat; its stiff
# parts (touch controller, the joint of the touch tail, the tab of the main tail) end 13.5 mm from the
# lens edge. Past them only the plain contact strip continues, 20.4 mm wide: from 19.4 mm the
# stiffened contacts, its end 25.6 mm from the lens edge. The strip goes through SLOT behind the
# display in an S-bend onto the component side and into J601. The stiff part may not bend, so the old
# route (through a slot below the module edge and round onto the component side) does not work.
FLEX_STIFF_END = 13.5                      # from the lens edge, folded behind the module
FLEX_STRIP_W = 20.42
FLEX_END = 25.6
# Area on the display side the folded flex covers (the touch tail's stiff part at x 15 to 25, chip
# towards the board): no ground pad here
FLEX_BEHIND_LCD = (14.5, 72.5, 62.5, 89.4)
# Slot behind the display for the contact strip, centred on J601. It starts 1 mm from the connector's
# opening (y 72.3) and is 10.5 mm long, so the stiff part's end lies over it and the strip can run at a
# shallow angle straight into J601 (a 3 mm slot on the first print forced it in at an angle). The stiff
# part may lie over the slot; it rests on the metal back, not on the board.
SLOT = (33.05, 73.3, 54.65, 83.8)
# Cut-away corner that leaves room for the Ethernet plug and cable: 51 mm from the jack to the lower
# board edge, for a plug with its boot (30 mm) and the cable's bend into the wall behind it. That
# length puts the jack behind the lower right corner of the display. Its through-hole pins stand out
# of the display side of the board there (JACK_PIN_OUT), so the display has to keep its distance:
# see DISPLAY_GAP.
NOTCH_X = 69.5
NOTCH_Y = 92.5
JACK_Y = 79.5                              # footprint origin of the Ethernet jack J401; its pin rows: 73.0 and 75.55
JACK_X = 76.8
# Pins of the jack as offsets from its origin (x across the jack, y towards its opening), from the
# footprint: the two 48 V pins and everything that sticks out of the display side of the board.
JACK_PINS_48V = ((4.44, -6.49), (5.72, -3.95))                       # pin 9 (+) and pin 10 (-)
JACK_PINS_OTHER = tuple((-5.72 + 1.27 * k, -6.49 if k % 2 == 0 else -3.95) for k in range(8)) + (
    (-6.63, 6.49), (-4.09, 6.49), (4.09, 6.49), (6.63, 6.49),        # LED pins 11 to 14
    (-7.75, -0.65), (7.75, -0.65), (-5.7, 2.4), (5.7, 2.4))          # shield tabs, plastic posts
JACK_PIN_OUT = (1.45, 1.9)     # how far they stand out of a 1.6 mm board: 3.05 mm is the datasheet's minimum length
# Distance between the display side of the board and the LCD module's metal back. The folded flex with
# the touch controller lies in it, chip towards the board: 1.3 mm from the flex's underside to the
# chip's top (measured). The lower limit leaves that 0.2 mm, and the jack's pins, clipped to 1 mm after
# soldering, clear the metal back by 0.5 mm; unclipped they may touch it. The upper limit comes from the
# flex's length: the S-bend through SLOT needs more of it the farther the board is. The case holds the
# display at DISPLAY_GAP_SET, inside the range with room for print tolerance.
FLEX_CHIP_H = 1.3
DISPLAY_GAP = (1.5, 2.0)
DISPLAY_GAP_SET = 1.7
JACK_PIN_CLIPPED = 1.0
# Second cut-away in the other bottom corner, for the DC plug: everything with x < POCKET_X and
# y > POCKET_Y is cut away. The DC jack sits above it and opens into it.
POCKET_X = 12.0
POCKET_Y = 107.5

# Area on the component side the display flex covers, from SLOT into J601: no tall parts here
FLEX_KEEPOUT = [(32.5, 66.0, 55.5, 84.5)]

# The tap tile on the front: a raised square on the case's centre line, over the NFC loop. Loop, LED ring
# and tile share this centre. The ring's top row stays where it was before the loop grew (y 95.6, below the
# PN532 block and the LED supply's strip), so the tile's centre moved down with the larger ring.
TILE_C = (43.0, 118.87)
# NFC loop antenna centre (footprint ANT501): a copy of the loop on the red PN532 module (Elechouse "NFC
# MODULE V3", 42.7 x 40.2 mm board), measured on a sample in December 2026: 3 turns of 0.95 mm track, the
# outer copper 0.73 mm from the module's edge, 45 degree corners whose inner edge on the innermost turn is
# 2.48 mm long (calipers); the turns' spacing from a straight-on photo, scaled to the board's outline (about
# 1.0 mm between the gaps; 1.1 mm pitch leaves 0.15 mm between tracks). Turned by 90 degrees against the
# module (its long side runs down the board) so the antenna feeds fit between the loop and the LED ring's
# left side. ANT_W, ANT_H: the outer turn's centre line.
ANT_C = TILE_C
ANT_TURNS, ANT_TRACK, ANT_PITCH = 3, 0.95, 1.1
ANT_COPPER_W, ANT_COPPER_H = 40.2 - 2 * 0.73, 42.7 - 2 * 0.73     # outer edges of the outer turn
ANT_W, ANT_H = ANT_COPPER_W - ANT_TRACK, ANT_COPPER_H - ANT_TRACK
ANT_INNER_CHAMFER = 2.48                    # inner edge of the innermost turn's 45 degree corners
# The loop's two ends on its left side, relative to its centre: the outer turn starts at ANT_FEED_OUT, the
# inner turn ends at ANT_FEED_IN, above it, where the feed to it crosses the turns on the front layer
ANT_FEED_OUT, ANT_FEED_IN = -10.5, -12.0
# Leg of the outer turn's corner cut on its centre line. A 45 degree cut on a line offset by d towards the
# inside is shorter by d (2 - sqrt 2) per leg.
ANT_CHAMFER = (ANT_INNER_CHAMFER / math.sqrt(2) + (ANT_TRACK / 2 + (ANT_TURNS - 1) * ANT_PITCH) * (2 - math.sqrt(2)))

# Addressable LEDs (reverse mount, shine through the board into the tile's white body): a ring round the
# loop, LED_RING_X from the centre on the left and right, LED_RING_Y above and below, so the tile's rim band
# lies straight over them. The ring follows the loop's outline (copper half a track beyond ANT_W / 2 and
# ANT_H / 2; a cut-out 1.62 mm from the LED's centre). Above and below, each cut-out keeps 1.03 mm from the
# loop's copper; at the sides only 0.43 mm: with more, the upper left LED would run into the DC terminal
# J103 (courtyards touch now, as they did before the loop grew). The antenna feeds run over the loop's
# outer turn on the front layer there. The tile stays as wide as it was and grew 3.7 mm in height. 16
# LEDs, four per side, evenly spaced along each side and half that side's pitch from each corner: 10.7 mm
# apart on the top and bottom, 11.6 mm on the sides, 11.2 mm round the corners.
LED_RING_X = ANT_COPPER_W / 2 + 0.43 + 1.62
LED_RING_Y = ANT_COPPER_H / 2 + 1.03 + 1.62
LED_COUNT = 16
LED_PITCH_X, LED_PITCH_Y = 2 * LED_RING_X / 4, 2 * LED_RING_Y / 4    # along the top and bottom, the sides
LED_WINDOW = (3.4, 3.0)                     # cut-out per LED; it is part of the LED footprint
LED_CUTOUT = (3.64, 3.24)                   # the same including the corner reliefs: what is really milled away


def led_ring():
    """(x, y, rotation) of each LED in the order the data line passes them: the top side from left to right,
    then clockwise in this (component side) view, so counter-clockwise for the user in front. Each LED's long
    axis lies along the ring, its data input towards the LED before it and its supply and input pads on the
    outer side."""
    cx, cy = TILE_C
    sx, sy = LED_RING_X, LED_RING_Y
    across = [k * LED_PITCH_X for k in (-1.5, -0.5, 0.5, 1.5)]
    down = [k * LED_PITCH_Y for k in (-1.5, -0.5, 0.5, 1.5)]
    top = [(cx + a, cy - sy, 0) for a in across]
    right = [(cx + sx, cy + a, 270) for a in down]
    bottom = [(cx - a, cy + sy, 180) for a in across]
    left = [(cx - sx, cy - a, 90) for a in down]
    return top + right + bottom + left


LEDS = led_ring()


def led_cutouts(grow=0.0):
    """(x1, y1, x2, y2) of the milled LED cut-outs, each enlarged by grow on every side."""
    out = []
    for x, y, rot in LEDS:
        w, h = LED_CUTOUT if rot in (0, 180) else LED_CUTOUT[::-1]
        out.append((x - w / 2 - grow, y - h / 2 - grow, x + w / 2 + grow, y + h / 2 + grow))
    return out

# Wi-Fi module ESP32-C5-MINI-1 (datasheet v1.4, fig. 11-1): 15.4 mm wide, 21.3 mm long; its pads centred
# 7.7 mm above its lower edge, its antenna area the 5.85 mm at the other end. Placed antenna up at the top
# edge: (x, y) of the pad centre, the body's top 0.3 mm inside the board edge.
WIFI_MODULE = (27.8, 13.9)
WIFI_W, WIFI_TOP, WIFI_BOTTOM, WIFI_ANT = 15.4, 13.6, 7.7, 7.75   # width; top, bottom, antenna boundary from the centre
# ESP32-C5 HDG 1.4.7: the antenna beyond the board edge, or, where it cannot be, the board cut away on both
# sides of the antenna and below it, the antenna's ground point (its right end) close to the board edge. The
# case keeps the antenna inside the board outline, so the board is cut: x1, x2 and depth of the cut in the
# top edge. Its floor lies 0.15 mm above the antenna's lower boundary (fig. 23: at most 1 mm away); it
# reaches 2 mm beyond the module on the right ("Max 2") and 11.5 mm on the left, the open end's side,
# where fig. 23 asks for 15 mm and the upper left mounting hole stops it.
WIFI_NOTCH = (8.6, 37.5, 6.0)
# No copper on any layer here: the antenna area and 15 mm beside it on both sides, down to 0.2 mm above
# the module's top row of pads (6.5).
WIFI_KEEPOUT = (0.0, 0.0, 50.5, 6.3)

# PoE primary side (48 V, isolated from everything else): no secondary copper in here, on any layer. The
# second rectangle ends 3.1 mm above the 48 V pad of C102, the first 3.1 mm left of the filtered 48 V track
# beside the module, as far as the 3 mm isolation rule keeps copper on one layer: the pours of the other
# layers lie above and below that copper, and the clearance rule only looks at copper on one layer.
POE_PRIMARY = [(77.3, 35.0, 86.0, 78.0), (79.0, 27.8, 86.0, 35.0),
               (77.3, 33.0, 79.0, 35.0)]       # the step between them, 3 mm from the module's pin 8 corner
# The barrier capacitor C102 is a Y2 safety capacitor in the 2211 case (Murata GA352, 5.7 x 2.8 mm, at
# least 4.0 mm between its terminations). Its land pattern keeps the 4.5 mm gap of Murata's test board:
# pads 1.2 x 3.0 mm, centres 2.85 mm either side of the part's origin.
BARRIER_CAP_PAD = (1.2, 3.0)
BARRIER_CAP_PAD_X = 2.85
# Under the PoE module the isolation barrier does not run at the pin row but under the module body:
# 2.3 mm from the output pin row at the pin 1/2 end, 5.3 mm at the pin 3/4 end (Silvertel Ag9900
# datasheet, figure 23). No copper from that line to the 48 V pins. Corner points, clockwise.
POE_UNDER_MODULE = [(71.8, 34.0), (77.9, 34.0), (77.9, 57.0), (74.8, 57.0)]
# Silvertel's keep-out for the module (Ag9900 datasheet V3.5, figure 23) is a 3 mm band that also dips
# into the output row between pins 2 and 3. No copper in that whole gap either: a superset of the band.
POE_BARRIER_DIP = (67.4, 39.3, 71.8, 51.5)
# Behind the jack: its metal shell reaches up to y = 71.0 (longest body, furthest back). No 48 V
# copper, no part and no Ethernet pair on the component side beyond this line: the 48 V nets pass
# under the rear wall of the shell on an inner layer, the Ethernet pairs on the back layer. (The
# centre-tap, LED and shield tracks do run under the shell on the component side; a contact between
# them and the shell would do no harm.)
JACK_REAR_CLEAR_Y = 70.0
# Where the autorouter must not go (the hand-routed 48 V tracks live here)
POE_ROUTER_KEEPOUT = [(77.35, 35.0, 86.0, 71.4), (79.0, 30.6, 86.0, 35.0), (79.6, 71.4, 86.0, 78.6)]

# The fourth hole stood in the gap of the copper round the NFC loop, at (66.3, 117), until the tap tile grew.
# The case puts a boss of radius TILE_BOSS_R round each hole, and the tile's body (the LED ring plus
# TILE_BODY_MARGIN, corners rounded with up to TILE_BODY_CORNER) must keep TILE_BOSS_GAP from it. Between the
# tile and the Ethernet cut-away there is no room for that, nor between the tile and the display. Left of the
# tile, at (16, 122), the hole left the board's lower right quarter without a screw, and the tile's back did
# not hold it (first print, 28 November 2026). So the two lower holes stand below the tile's corners, each
# MOUNT_WEB from the lower board edge: the third as close to the DC cut-away as its web allows, the fourth in a
# tab of board in the bottom of the Ethernet cut-away (ETH_TAB), past the plug and its boot. The fourth stays
# MOUNT_KEEPOUT_R from the lower right LED's 5 V via; the third keeps 0.65 mm between its edge and the LED
# rail's corner on In2. With the copied loop (December 2026) the ring reaches 3.7 mm further down, and both
# holes moved 2 mm down with the board's lower edge and outwards, clear of the tile's lower corners.
MOUNT_HOLES = ((4.0, 3.5), (82.0, 3.5), (15.5, 142.0), (71.0, 142.0))
MOUNT_HOLE_R = 1.6
TILE_BOSS_R, TILE_BOSS_GAP, TILE_BODY_MARGIN, TILE_BODY_CORNER = 3.7, 0.3, 0.8, 6.0
MOUNT_WEB = 1.9                             # board material round a hole: what the upper holes have to the top edge
# The tab in the bottom of the Ethernet cut-away round the fourth hole: MOUNT_WEB of board round the hole (a
# circle of ETH_TAB_R about it) down to the lower board edge, its inside corner with the cut-away's edge
# rounded with ETH_TAB_FILLET, its outer lower corner with the board's 2 mm. Above it the cut-away stays open
# from NOTCH_Y to ETH_TAB_TOP for the plug and its boot (the screw head on the component side stands
# 14.5 to 16.9 mm from the wall, behind the board: see the design notes).
ETH_TAB_HOLE = MOUNT_HOLES[3]
ETH_TAB_R = MOUNT_HOLE_R + MOUNT_WEB
ETH_TAB_FILLET = 1.0
ETH_TAB_X = ETH_TAB_HOLE[0] + ETH_TAB_R      # the tab's right edge
ETH_TAB_TOP = ETH_TAB_HOLE[1] - math.sqrt((ETH_TAB_R + ETH_TAB_FILLET) ** 2 - (NOTCH_X + ETH_TAB_FILLET - ETH_TAB_HOLE[0]) ** 2)
# The copper round the NFC loop (pours of every layer, the LED ring's 5 V rail) is open in one place, between
# the loop's right edge and the Ethernet cut-away, between the two right-hand LEDs next to the loop's centre
# line: closed, it would be a shorted turn (simulated: 1.25 uH become 1.08 uH). x1, y1, x2, y2.
NFC_GAP = (ANT_C[0] + ANT_W / 2 - 1.0, ANT_C[1] - 1.25, NOTCH_X, ANT_C[1] + 1.25)
# Hall switch U703 that senses the magnet in the dock: the magnet sits in front of this point, on the
# component side. Free board area away from the buzzer (15 mm) and the inductors (22 mm and more).
HALL = (12.5, 38.2)
MAGNET_RING_R = 6.5                         # the dock's holder around the magnet, 3.2 mm high
# Proximity sensor U704: centre of the part. It looks at the dock's plate, which is flat for 9 mm around this
# point: past the magnet's holder, the screw holes and the cables. Emitter and detector lie on the part's long
# axis, which runs up the board; the offsets are from the datasheet's package drawing.
PROX = (21.6, 52.4)
PROX_EMITTER_DY, PROX_DETECTOR_DY = -1.15, 1.45
PROX_BEAM_DEG = 30                          # the emitter's light ends about 30 degrees off its axis
DOCK_PLATE = 13.9                           # component side to the dock's plate, from the case design
# Where the dock's plate is cut back (board coordinates, from the case design): recesses 0.8 mm deep under the
# Ethernet jack and the PoE module, and a window through the plate for the jack's two shield springs
DOCK_OPENINGS = ((68.0, 70.4, 85.6, 93.6), (68.5, 33.8, 84.5, 57.0))
MOUNT_KEEPOUT_R = 3.3                       # screw head / standoff: no tracks on the outer layers
# Shield over the ESP32-P4 (second outside review, point 1): nine SMD shield clips (ICT ICSRC6508SFR, 6.5 x 0.8 mm,
# 1.21 mm high, for a 0.2 mm wall) hold a snap-on lid of 0.2 mm tin-plated steel. The block under it: the P4, its
# decoupling, crystal Y201, flash U203 and the core converter U202 with L201. The lid's walls stand on the centre
# lines of SHIELD_WALL (x1, y1, x2, y2); each clip sits on a wall line, its slot on that line. A soldered frame
# would have cut 36 to 40 tracks on the component side; between the clips the tracks pass under the lid's wall,
# which is cut back there to SHIELD_RELIEF above the board and touches the board only at the clips.
# Clip spots: free of other nets' copper and of parts on the component side. The lower wall has none: the display
# bus, I2C and 3.3 V tracks leave the block there side by side, on fixed routes.
SHIELD_WALL = (26.0, 32.5, 62.5, 58.0)
SHIELD_LID_H = 3.0                          # board to the top of the lid
SHIELD_RELIEF = 1.6                         # the wall's lower edge between the clips, above the board
SHIELD_LID_T = 0.2                          # the clip takes a 0.2 (+0.02) mm wall
SHIELD_CLIP_PAD = (6.7, 0.9)                # ICT's land pattern; paste in three windows, 1.1 / 1.0 / 1.1 mm
# clip centre x, y; True where the clip runs along x; the offsets of its ground vias along the clip, in the
# gaps between the paste windows (0.5 to 2.1 mm from the centre), clear of the fixed tracks on every layer. The
# upper right clip has one: its other gap lies within 2.8 mm of the display ground pad at (64.2, 37.2), which
# stays free of vias (board_setup.check_display_ground_pads).
SHIELD_CLIPS = [
    (41.0, 32.5, True, (-1.3, 1.3)), (48.0, 32.5, True, (-1.3, 1.3)), (55.0, 32.5, True, (-1.85, 1.3)),
    (62.5, 40.45, False, (1.3,)), (62.5, 47.4, False, (-1.3, 1.3)), (62.5, 54.35, False, (-1.3, 1.3)),
    (26.0, 36.5, False, (-1.3, 1.3)), (26.0, 43.5, False, (-1.3, 1.3)), (26.0, 50.5, False, (-1.3, 1.85)),
]

# The 3.3 V plane covers the display area down to this line (the NFC chip sits above it now)
PLANE_3V3_Y = 89.0

# Copper layers. With 6 every signal layer lies next to an unbroken plane:
#   F.Cu signals and parts / In1 ground / In2 signals / In3 3.3 V / In4 ground / B.Cu signals, core rail, antenna
# With 4 (the first layout) the 3.3 V pour shares In2 with the signal tracks, which cut it apart, and
# B.Cu has that cut pour as its reference:
#   F.Cu / In1 ground / In2 signals and 3.3 V / B.Cu
# The routing is the same in both: tracks only on F.Cu, In2 and B.Cu.
COPPER_LAYERS = 6
# Stack-ups to order, top to bottom: (kind, thickness mm, material, relative permittivity). The
# thicknesses of the six-layer stack-up are the ones JLCPCB's order form shows for it (November 2026);
# those of the four-layer stack-up are nominal values, not compared with the form.
STACKUP = {
    4: ('JLC04161H-7628', [('prepreg', 0.2104, '7628', 4.4), ('core', 1.065, 'FR4', 4.6), ('prepreg', 0.2104, '7628', 4.4)]),
    6: ('JLC06161H-3313', [('prepreg', 0.0994, '3313', 4.1), ('core', 0.55, 'FR4', 4.6), ('prepreg', 0.1088, '2116', 4.16),
                           ('core', 0.55, 'FR4', 4.6), ('prepreg', 0.0994, '3313', 4.1)]),
}
COPPER_OUTER, COPPER_INNER = 0.035, 0.0152
