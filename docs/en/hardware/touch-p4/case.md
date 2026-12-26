# Case

<!-- llms-description: The 3D-printable wall and desk case of the Attractap Touch P4 reader: how it works, every print and CAD file, how to print and change it, and what is not yet verified. -->

A 3D-printable case for the [Attractap Touch P4 board](hardware/touch-p4/overview.md), for anyone
printing, assembling or changing it. It hangs on a wall or stands on a desk; the same reader fits
both. The current parts have not been printed yet: see [Not yet verified](#not-yet-verified).

| On the wall                                                                  | On the desk stand                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ![Reader on a wall](../../../_media/hardware/touch-p4/case/01-wall-hero.png) | ![Reader on the desk stand](../../../_media/hardware/touch-p4/case/04-desk-front.png) |

## How it works

- **Two parts, core and shell.** The reader's case is a functional core inside a design shell. Neither
  is finished without the other, and together they are no wider or deeper than the one-piece cap they
  replace.
  - **Core**: the printed inner part, always printed. It carries the display, the board and the tap tile, the
    hook and the lock bar that hold the reader on the dock, and the buzzer's chamber. Its front is a plain
    1.4 mm wall with ribs behind it, its sides are thin walls. It stays 0.2 mm inside the shell all round
    (`shell_gap`); only six small ribs on its sides touch the shell and keep it from rattling (`crush`). On a
    closed reader it is not seen, so it prints in any colour.
  - **Shell**: the 1 mm front and all four outer walls (2.4 mm) in one piece. It slides over the core from
    the front and is the only part a customer sees. One design serves for printing, wood and milled
    aluminium; logos are its own business (see [Shell interface](#shell-interface)).
  - **Held by four screws.** Four M3 × 8 screws go from the back of the core into inserts in four solid
    blocks of the shell, two at the top and two beside the tap tile's lower end. On the wall the dock covers
    them, and the heads of the two lock screws also stand in holes in the shell's bottom wall. The shell
    therefore comes off only after the reader is off its dock. The first version (December 2026) had two
    screws at the top only: nothing held the shell's bottom, because the countersunk lock screws ended
    before they reached it.
  - **Why not magnets.** Until December 2026 a 1 mm faceplate was held on the cap by five magnets. It came
    off by hand on the wall, so it was easy to steal.
- **Display frame**: a printed tray, 2.9 mm deep, between the board and the core's front wall. The display is
  taped into it over the whole metal back of the LCD, not by the glass border.
  - **Floor.** 1.5 mm thick, on the board. 0.2 mm double-sided tape on it (`back_tape_t`) holds the metal back,
    so the display rests on the floor when the screen is pressed. The glass front lies at floor + tape +
    `disp_t`, 0.1 mm under the shell's front.
  - **Openings in the floor.** A wide one for the folded display flex, open along the display's lower edge
    so the fold slides in (the flex area plus 1 mm, slot included); a 7 mm square hole over each of the
    board's four ground pads, so the conductive gaskets reach the metal back; reliefs over the Ethernet
    jack's pins and the USB-C socket's shell tabs, each 1 mm larger than the pads.
  - **Pocket.** Walls round the LCD module, 0.4 mm per side (as on the old frame, which fitted), locate it while it is taped. The pocket is
    open at the bottom, where the flex folds round.
  - **Rim.** It fits the core's screen window with 0.1 mm per side and locates the frame sideways. It
    carries no tape and stays 1.1 mm under the glass (`rim_gap`); its 77.3 mm opening clears the touch
    sensor's edges.
  - **No play in depth.** The frame is as deep as the space between the board and the core's front wall:
    the board, screwed onto its bosses, clamps it against the wall.
  - **Notches.** Four in its side edges, for the stops in the core that support the board's edges.
- **Tap tile**: the card target over the NFC antenna. Its white face, 44.8 mm wide and 48.5 mm tall, lies
  flush with the shell; a black centre 29 x 32.7 mm with a white keyhole stands 1.8 mm proud of it. Its
  flange sits behind the core's front wall, so it cannot be pried off from outside.
  - **Shape.** The tile follows the board's LED ring round the NFC loop copied from the red PN532 module
    (December 2026): a rectangle, 1.87 mm further from the centre above and below than at the sides. Every
    outline of the tile, its opening in core and shell, its light lines, halo and channel is that much
    taller than wide (`tile_dy`, 3.74 mm); the top edges stayed where they were, the centre moved 1.87 mm
    down to Y -69.72 (`tile_cy`, board point (43, 118.87)). Figures below are for the sides; add 1.87 mm
    for the top and bottom.
  - **Light.** The board's 16 LEDs form a rectangular ring 21.42 mm from the tile's centre at the sides and
    23.27 mm above and below, four per side, 10.7 mm apart along the top and bottom and 11.6 mm along the
    sides. The white ring round the black centre, 7.9 mm wide (14.5 to 22.4 mm from the centre), carries
    two lines of light: rings of transparent ABS, 1.4 mm wide (`tile_line_w`), 16.5 and 19.5 mm from
    the centre, their corners rounded to 3.0 and 4.2 mm. A halo of transparent ABS, 1.6 mm wide
    (`tile_halo_w`), lights the edge of the black centre: it runs round the white core from the tile's back
    up to the black top.
  - **Light channel.** The LEDs shine into an open channel in the tile's back that runs round the whole
    ring, 15 to 21.8 mm from the centre, under a roof 1.2 mm thick (`tile_roof_t`). The lines run through
    the roof to the face, and the halo forms the channel's inner wall. The face stays closed: the lines
    are solid plastic, flush with it, so there is no opening for dirt and moisture or towards the LEDs
    (electrostatic discharge). A black layer 0.2 mm thick lies in the roof, 0.8 mm under the face
    (`Tile mask`), so that light shows only in the lines and not through the white between them.
  - **Why these lines.** In white ABS+ (28 and 29 November 2026) light came through only where the roof
    was open, and a printed skin over openings either sagged (0.2 mm) or was dim (0.4 mm). Transparent ABS
    fills the openings instead of leaving them empty, and the whole tile prints in one piece in three
    colours. On 1 December 2026 eleven designs were printed this way: lines, windows, a light panel and a
    grid. Two lines running clear through to the face were the brightest and the best liked. Filling the
    channel with transparent ABS made them dimmer, because transparent ABS is not fully clear. The halo
    as a thin wall, with the channel left open, kept their brightness (printed 2 December 2026, chosen
    as the design).
  - **Tile core.** Inside the ring the tile stays white. In white plastic light scatters instead of being guided:
    a white core sends what strays inwards back towards the rim, while a black one would absorb it and
    dim the rim. The black top hides the core.
  - **Held by the board.** The tile is clamped between the core's front wall and the board, its back flat
    on the board round the NFC loop. The two lower board screws stand below the tile, one on each side,
    at X 27.5 and -28, Y -92.85 (board holes (15.5, 142) and (71, 142)); both bosses keep 4.8 mm or more
    from the flange's rounded corners, so the flange has no notch. Until 28 November 2026
    the fourth screw stood beside the tile and the tile's back was to hold the board's lower left corner
    (seen from the front) instead. On the first print it did not: that corner had no hold.
- **Dock**: the back plate, 13.9 mm from the board's component side. It is screwed to the wall (five
  holes; the lower pair matches the 60 mm spacing of a flush-mount box) or onto the stand. Under the
  Ethernet jack and the PoE module the plate has recesses 0.8 mm deep, and a window through it under
  the jack's two shield springs.
  - **Posts.** Six posts, each with a soft pad 1 mm thick (`pad_t`), end at the board's component side. A push
    on the screen or the tile goes through the board and these posts into the wall instead of bending the
    reader. No part of the board is under them.
  - **Rails.** One at each side, 0.15 mm from the shell's walls. They keep the walls from giving way when
    someone grabs the reader.
  - **Holes for the stand.** Four of their own, 3.4 mm, inside the four outer wall holes: pan heads in the
    countersunk wall holes would reach the DC terminal.
- **Dock sensing**: the board knows when it is taken off. A proximity sensor measures the infrared
  light the dock's plain inner face reflects, and a hall switch senses a 10 x 3 mm magnet held in a
  ring on that face.
- **Stand**: a hollow wedge for the desk. The reader leans back 35°.
- **Buzzer port**: the buzzer sounds through a labyrinth in the right side wall (seen from the
  front), not through straight holes. Four slots, 1.2 x 8.8 mm, go through the shell's wall into a chamber in the core
  (2.9 mm deep, 15.2 mm tall, 8.8 mm from back to front) behind a 0.8 mm baffle; the baffle is open only at
  the chamber's top, a 4 mm window 2.5 mm above the highest slot.
  - **No poking.** A wire through a slot hits the baffle: tilted as far as the slot allows, it still ends
    1 mm below the window. Nothing reaches the buzzer or the board in a straight line.
  - **Water drains.** The lowest slot's lower edge is level with the chamber's floor, and the slots run
    the chamber's whole depth. Water poured or sprayed into the slots runs down the chamber and out again;
    to reach the window it would have to rise 2.5 mm above the highest slot. On the desk stand (leaning back)
    the window still lies above the slots. Glue pressed into a slot has to fill the chamber up to the window,
    about 0.4 ml, while it can run out of the lower slots.
  - **Loudness.** By a lumped estimate (the chamber and slots are far smaller than the 127 mm wavelength
    of the 2.7 kHz tone, so they act as an acoustic mass in series with the case's air), the port lets out
    3 to 7 dB less than the nine straight 1.8 mm holes did. The chamber's own resonance lies near 10 kHz,
    far above the tone. The case's other openings (cable notches, seams) let sound out as before. Not
    measured: bring-up compares it with the case open.
  - **Core and shell.** The chamber's baffle, roof and floor are part of the core and stop 0.2 mm short of
    the shell's wall; the core's right side wall (X 43.5 to 44.8) carries them. Water in the chamber
    can therefore also run down that seam inside the shell's wall to its bottom, away from the board.
  - **Printing.** Slots and window are vertical in the print (core and shell print face down), the chamber's
    roof is a 45° slope and its floor a short bridge. The dock's right rail stops for
    20 mm under the chamber, which reaches down to the core's back edge.
- **Lock bar**: a straight bar, 6 mm thick, across the core's bottom. It takes the two lock screws. The board
  drops in past it, and a soldering iron of up to 4 mm radius reaches the inserts in the two lower PCB bosses
  beside it. The dock's tongue ends 0.2 mm from the bar, so the lock screws first pull the reader down and
  press its hook into the 45° cleat, and only then clamp the tongue. That takes the play out of both ends.
- The reader hooks onto a 45° cleat at the top of the dock, swings shut and is locked by two M3 screws
  from below. Plugs and cables end up enclosed between core and dock.
- **Hook**: a bar on the core that drops behind the dock's cleat. The cap's top wall used to carry it; that
  wall is now the shell's, so the hook is held at its ends by the core's top corner blocks and in between
  by three ribs to the core's top web, at X -15.5, 0 and 15.5. The ribs pass through 5 mm notches in the
  cleat, which is now four pieces.
- A cable either goes into the wall behind the dock or leaves through a notch at the bottom, where a
  cable tie on a saddle inside the core takes the pull off the jack.
- **Two kinds of screws.** M3 × 8 pan head for everything that is taken apart (four in the shell, two lock
  screws, four in the desk stand) and M3 × 4 pan head for the board. All go into M3 inserts, and one driver
  fits all. Only the wall screws differ.

## Stiffness and feel

A reader feels cheap when it gives, creaks or rattles under the hand. These are the places people touch and
how far the surface moves there. The values are calculated (finite elements with contact between the parts,
reader locked on its dock, dock on a flat wall), not measured.

| Touch                                            | Force | Printed shell (ABS) | Wooden shell     | Aluminium shell  |
| ------------------------------------------------ | ----- | ------------------- | ---------------- | ---------------- |
| Finger on the middle of the screen               | 10 N  | 0.01 mm             | 0.01 mm          | 0.01 mm          |
| Finger on a corner or the top edge of the screen | 10 N  | 0.03 mm             | 0.03 mm          | 0.03 mm          |
| Card or fist on the tap tile                     | 20 N  | 0.05 mm             | 0.05 mm          | 0.05 mm          |
| Thumb on the front beside the tile               | 20 N  | 0.09 mm             | 0.06 mm          | 0.03 mm          |
| Thumb on the strip between screen and tile       | 20 N  | 0.11 mm             | 0.10 mm          | 0.05 mm          |
| Thumb on a lower corner                          | 20 N  | 0.06 mm             | 0.04 mm          | 0.02 mm          |
| Both sides squeezed                              | 30 N  | 0.21 mm per side    | 0.16 mm per side | 0.06 mm per side |
| Pulling the shell's bottom edge off the wall     | 50 N  | 0.5 mm              | 0.3 mm           | 0.2 mm           |
| Pulling one side off the wall                    | 50 N  | 1.0 mm              | 0.5 mm           | 0.3 mm           |

- **For comparison.** Before the four shell screws, the ribs and the dock's posts, the same calculation gave a
  printed reader 0.5 mm at a corner of the screen, 0.9 mm on the strip and 9.9 mm at its bottom edge.
- **Where the force goes.** Screen and tile rest on the board, the board on the dock's posts, the posts on
  the wall. The shell's front lies on the core's ribs, its sides on the core's side walls and the dock's rails.
- **What it depends on.** The pads on the posts must be fitted and the dock must lie flat: on an uneven wall
  the plate bends first.
- **Touching metal or wood.** An aluminium shell is the stiffest and feels cold and solid. A printed one gains
  most from being bonded to the core (see below), because its thin front then cannot lift.

## Shell interface

What any shell needs to fit (printed, aluminium, wood or other). Positions are in mm from the centre of
the display, seen from the front: X to the right, Y up; depths are from the wall. The logo or artwork
is the shell's own business. The STEP file of the printed shell has every feature.

| Feature            | Size and position                                                                                                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outline            | 94.8 x 166.3 mm, corner radius 6 mm, centred at X 0, Y -26.1. 20.8 mm deep: the back edge is 3 mm from the wall, the front 23.8 mm. A 0.4 mm chamfer on the front edge is optional                                                                   |
| Walls              | 2.4 mm all round; inside 90 x 161.5 mm, inner corner radius 3.6 mm. The core keeps 0.2 mm from them. Nothing may stand into that space but the four screw blocks. Inner corners of the blocks have a radius of 1.5 mm                                |
| Front              | 1.0 mm. The display's glass lies 0.1 mm below the front; a thicker front leaves the glass sunk                                                                                                                                                       |
| Screen window      | 84.8 mm square, corner radius 1 mm, centred at X 0, Y 0                                                                                                                                                                                              |
| Tile opening       | 45.2 mm wide, 48.94 mm tall, corner radius 6.2 mm, centred at X 0, Y -69.72. The tap tile stands 1.8 mm proud of the front through it                                                                                                                |
| Stripe slit        | 2 mm wide (X -1 to 1), from the tile opening down to the bottom edge. Required on a metal shell (see below); a printed shell fills it with its white stripe                                                                                          |
| Upper screw blocks | Two, X ±34.7 to ±41.7, from Y 49.5 up into the top wall, from the front to 8.6 mm from the wall. Hole at X ±38.2, Y 52.9, 4.0 mm across, 6.6 mm deep. Behind each hole the top wall has a round recess of 3 mm radius for the screw's head           |
| Lower screw blocks | Two, from X ±37.5 out into the side walls, Y -96.8 to -89.2, from the front to 15.2 mm from the wall. Hole at X ±41, Y -93, 4.0 mm across, 6.2 mm deep                                                                                               |
| Lock screw holes   | In the bottom wall, 6.5 mm across, at X ±20, 12 mm from the wall. The lock screws' heads stand in them                                                                                                                                               |
| Cable notches      | In the bottom wall, 8 mm wide (X -37.8 to -29.8 and 32.8 to 40.8), open from the back edge to 11 mm from the wall                                                                                                                                    |
| Buzzer slots       | In the right wall (seen from the front): four, 1.2 mm tall with rounded ends (0.55 mm radius), lower edges at Y -11.7, -9.2, -6.7 and -4.2, from 4 to 12.8 mm from the wall                                                                          |
| Antenna window     | Metal shells only: an opening in the top wall from X 1 to 29 and from 5 to 20.8 mm from the wall, corner radius 1 mm, filled by the printed insert `attractap-antenna-window.3mf` (28 x 15.8 x 2.4 mm). A printed or wooden shell stays closed there |

- **Screws.** Four M3 × 8 pan head screws, from the back of the core. The 4.0 mm holes take a standard M3
  insert (5.7 mm long). The same model works for all three ways to make a shell:
  - **Printed**: press the inserts in with a soldering iron. The shell prints face down.
  - **Wood**: glue the inserts in with epoxy. The 1 mm front is the weak spot: use a dense, fine-grained wood or
    plywood, and bond the front to the core with thin double-sided tape (up to 0.1 mm).
  - **Aluminium, milled**: ask for M3 threads in the four blocks (2.5 mm core hole instead of 4.0 mm), or
    glue the inserts in. Everything inside is reached from the back with a 3 mm cutter, about 20 mm deep;
    the buzzer slots need a 1 mm cutter from the side. No undercuts.
- **Stiffness.** The core carries the shell all round and its four screws hold it. No hook or catch has to
  flex. How far each material gives is in [Stiffness and feel](#stiffness-and-feel).
- **Metal shells.** Around the tile opening a metal front is a closed ring right over the NFC loop. It
  would act as a shorted turn and take the reader's field, which is why the board's own copper round the
  loop is open in one place ([design notes](hardware/touch-p4/design-notes.md#nfc)). The stripe slit
  opens that ring; on a metal shell it has to run on through the bottom wall to its back edge, or the
  walls close the ring round the whole reader. Leave it open or fill it with something that does not
  conduct.
- **Wi-Fi through a metal shell.** In the full-wave model (27 November 2026, stand-in antenna) a 1 mm
  aluminium plate over the front only cost nothing at 2.4 GHz and 0.1 to 1.1 dB at 5 GHz. A metal shell
  also closes the walls round the antenna (behind the top right of the front, seen from the front), so it
  gets the antenna window in its top wall, right above the antenna. Do not cut a notch from the screen
  window open to the top edge: that spoiled the 2.4 GHz match in the model. A metal shell with walls is
  not simulated; check it with a range test on the real board.

The [installation manual](hardware/touch-p4/installation-manual.md) ([PDF](_media/hardware/touch-p4/attractap-installation-manual-en.pdf ':ignore'))
shows every step with figures: parts and hardware list, inserts, assembly, drilling template, cable
routes, desk stand and service.

## Files

All files are in [`apps/attractap/hardware/touch-p4/case/`](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/hardware/touch-p4/case). They are under the
[non-commercial hardware license](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/LICENSE.md): no selling the design or printed cases (see [License](hardware/touch-p4/overview.md#license)).

### Print files

Each 3MF already lies on its print face. Print them in ABS+ (see [Printing](#printing)).

| Part                               | Print file                                                                                                                                                                                                                                                                                                       | CAD                                                                                                                                                                                                                                                       | Qty | Colour                                                                                                                                                                                                                                                                     | Lies on        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Core                               | [`attractap-core.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-core.3mf)                                                                                                                                                                          | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-core.step)                                                                                                                                  | 1   | Any                                                                                                                                                                                                                                                                        | its front face |
| Shell                              | [`attractap-shell.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell.3mf), with the wordmark [`attractap-shell-logo.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell-logo.3mf) | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell.step), [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-shell-logo.step) | 1   | RAL 5021, stripe and wordmark white                                                                                                                                                                                                                                        | its front face |
| Antenna window (metal shells only) | [`attractap-antenna-window.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-antenna-window.3mf)                                                                                                                                                      | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-antenna-window.step)                                                                                                                        | 1   | To match the shell                                                                                                                                                                                                                                                         | its outer face |
| Tap tile                           | [`attractap-tile.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-tile.3mf)                                                                                                                                                                          | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-tile.step)                                                                                                                                  | 1   | Three colours: lines and halo transparent ABS, top and the layer in the roof black, keyhole, outline ring and body white. Supports in the light channel, from the build plate only, in white; none above 4.35 mm. 0.1 mm layers from 3.8 mm up, for the 0.2 mm black layer | its back       |
| Dock                               | [`attractap-dock.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-dock.3mf)                                                                                                                                                                          | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-dock.step)                                                                                                                                  | 1   | Marble white                                                                                                                                                                                                                                                               | its back       |
| Display frame                      | [`attractap-display-frame.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-display-frame.3mf)                                                                                                                                                        | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-display-frame.step)                                                                                                                         | 1   | Any                                                                                                                                                                                                                                                                        | its board side |
| Stand (desk only)                  | [`attractap-stand.3mf`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-stand.3mf)                                                                                                                                                                        | [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-stand.step)                                                                                                                                 | 1   | Marble white                                                                                                                                                                                                                                                               | its desk face  |

The hardware (heat-set inserts, screws, tape, cable ties, the dock's magnet) is listed in the
[installation manual](hardware/touch-p4/installation-manual.md).

### Design and reference files

| File                                                                                                                                                                                                                                                                                                                                                                                                                                                            | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`cad/attractap-touch-case.sc`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-touch-case.sc)                                                                                                                                                                                                                                                                                                           | The design, a SolidCraft document (saved with version 0.66.0; version 0.70.0 leaves pieces out of the tap tile, so do not export with it). Every print file is exported from it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| [`cad/attractap-assembly.step`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-assembly.step)                                                                                                                                                                                                                                                                                                           | The whole reader assembled, for other CAD tools.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Mock board: [3MF](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-pcb.3mf), [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-pcb.step), [STL](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-pcb.stl)                                                                | Printable stand-in for the board, with the bodies of all its components, to check the fit by eye and by hand before the real board is at hand. It is the Ethernet and PoE build (`lan`), which fits every part; the Wi-Fi build only leaves parts out. Print it at full scale on its back face (the display side), components up, with supports from the build plate: the end of the Wi-Fi module over the antenna cut-out and the USB-C socket in its notch overhang the board. The openings of the RJ45 jack and the DC jack print as bridges. The 3MF and STL files have the shapes of the component models, with the pins cut off at the back face and the space under the PoE module filled; the STEP file has a box round each part instead, to stay small. Made from the KiCad board by `cad/tools/mock_board.py`. |
| Mock display: [3MF](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-display.3mf), [STEP](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-display.step), [STL](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/cad/attractap-mock-display.stl)                                                  | Stand-in for the display, with the assumed display dimensions (see [Not yet verified](#not-yet-verified)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| [`board/attractap-touch-p4.step`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/board/attractap-touch-p4.step)                                                                                                                                                                                                                                                                                                       | The bare board (no parts) exported from the current layout. The design embeds this file, re-imported on 3 December 2026 for the board's outline, 2 mm longer at the bottom; import it again after a change to the board outline or holes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| [`logo/attraccess-wordmark.svg`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/logo/attraccess-wordmark.svg), [`attraccess-keyhole.svg`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/logo/attraccess-keyhole.svg), [`attraccess-logo-mono.svg`](https://github.com/Attraccess/Attraccess/blob/main/apps/attractap/hardware/touch-p4/case/logo/attraccess-logo-mono.svg) | Logo outlines for the inlays of the shell and the tap tile; the board's silkscreen logo is drawn from the same folder.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| [`manual/`](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/hardware/touch-p4/case/manual)                                                                                                                                                                                                                                                                                                                                                    | The scene file the manual's figures are rendered from, and the scripts that make the figures and the PDF (see [Changing the design](#changing-the-design)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## Printing

- Material: ABS+ on a filament printer. For a reader that is sold, the filament needs a data sheet
  stating its flammability class; whether plain ABS+ is enough is in the
  [compliance checklist](hardware/touch-p4/compliance.md).
- The tap tile prints in three colours on a printer with a filament changer: white and black ABS+ and
  transparent ABS (tested with Bambu Lab ABS transparent). The same data sheet question applies to the
  transparent filament.
- Every part has one flat face to lie on and is meant to print without supports: in CAD, no surface starts
  in mid-air and bridges are 8 mm or shorter (the tap tile's light channel is the exception, see above). The
  first version of the core did need support under its right rail; that rail is now a wall that grows from
  the front. The current parts have not been printed yet.

## Changing the design

- **Coordinates**: the origin is the centre of the display seen from the front; Z is 0 at the wall
  and the front face is at Z = `D`. A board point (x, y) in the board's own coordinates is at case
  X = 43 − x, Y = 49.15 − y; in KiCad coordinates (board corner at (60, 30)) at X = 103 − x,
  Y = 79.15 − y.
- **Parameters**: the depth stack is parametric (`plate_t`, `cav`, `pcb_t`, `disp_gap`, `disp_t`,
  `back_tape_t`, `lens_t`, `rim_gap`, `lens_recess`, `wall`, `pcb_ins_depth`). X and Y positions are plain numbers
  taken from the board. Each parameter's comment in the design says what it is. For the display:
  - `disp_gap`: board to the LCD's metal back, filled by the display frame's floor (`disp_gap` −
    `back_tape_t`) and the tape on it.
  - `disp_t`: the display from the front of the glass to the metal back, measured.
  - `back_tape_t`: the tape between the frame's floor and the metal back.
  - `lens_t`: the cover lens alone. It places only the reference bodies and the frame's rim.
  - `pad_t`: the soft pads on the dock's posts. The posts get shorter as it grows.
  - `crush`: how far the core's six side ribs press into the shell. Set it to 0 if the shell is too tight.
  - `rim_gap`: how far the frame's rim stays under the back of the glass; keep it at 0.3 mm or more.
- **Export**: after a change, run `cad/tools/export_parts.py`. It writes core,
  the shell (plain and with the wordmark), antenna window, tap tile, dock, display frame, desk stand, mock display and the assembly; the mock
  board is not exported by it. The mock board is made from the KiCad board: `bash tools/pcb.sh export-3d <folder>` where
  KiCad 10 is (or in the `kicad10-np` container), then `uv run case/cad/tools/mock_board.py <folder>`, both from
  `apps/attractap/hardware/touch-p4`. In SolidCraft 0.45.0 the option that lays parts on their print face
  has no effect, so the script turns each part with a temporary move before the export.
- **Manual scenes**: `manual/attractap-manual-scenes.sc` is a copy of the design with extra bodies
  for illustration; print files never come from it. After a change to the design, build it again with
  `manual/tools/scene_file.py`, then render the manual's figures with `manual/tools/scenes.py render all` and
  the renders on this page with `manual/tools/case_renders.py`. The drilling template (`manual/tools/drill.py`)
  is drawn from numbers in the script: change them by hand when the dock changes.

The scripts are plain Python without dependencies; run them with `python3 -I`. The exception is
`cad/tools/mock_board.py`, which needs numpy, scipy and manifold3d; `uv run` fetches them. They drive SolidCraft
through its command-line tool (the path at the top of each script is the macOS one) or write step
files for it, and use `rsvg-convert` for labels.

| Script                                                                      | What it makes                                                                                                                                                                 |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cad/tools/export_parts.py`                                                 | STEP, 3MF and STL files of core, shell, antenna window, tap tile, dock, display frame, desk stand, mock display and assembly                                                  |
| `cad/tools/mock_board.py`                                                   | STEP, 3MF and STL files of the mock board, from the board with its component models                                                                                           |
| `manual/tools/scene_file.py`                                                | The manual's scene file, from the design with the parts' colours and the illustration bodies                                                                                  |
| `manual/tools/gen_hardware.py`, `gen_strain_relief.py`, `gen_wall_route.py` | Step files that add screws, inserts, cables and cable ties to the manual's scene file; `scene_file.py` runs them                                                              |
| `manual/tools/scenes.py`, `scenelib.py`                                     | The manual's figures: scenes, cameras, renders and labels (`scenes.py render all`)                                                                                            |
| `manual/tools/case_renders.py`                                              | The renders on this page (`docs/_media/hardware/touch-p4/case/`) and the manual's figure 10, from the render setups saved in the design                                       |
| `manual/tools/drill.py`                                                     | The drilling template                                                                                                                                                         |
| `manual/tools/build_pdf.py`                                                 | The manual PDFs (`docs/_media/hardware/touch-p4/attractap-installation-manual-en.pdf` and `-de.pdf`) from the English and German manual pages; needs a Chromium-based browser |

## Not yet verified

- **The current parts have not been printed.** A first version of core and shell was printed in December 2026
  for a test fit. It showed that nothing held the shell's bottom and that a soldering iron touched the lock
  bar. The changes since then, fits, the swing-on motion and the strain relief are checked in CAD only.
- **Core and shell.** Checked in CAD: no interference between core, shell, dock, board, display, frame and
  tile, apart from the six side ribs that are meant to press.
  - How the shell slides over the core with 0.2 mm per side and the ribs 0.1 mm into it.
  - Whether the inserts in the upper blocks go in without marking the top wall, which is about 1.15 mm thick
    beside the recess.
  - How a wooden or a milled aluminium shell turns out. None has been made.
  - The stiffness values. They are calculated; press and pull on the first complete reader.
  - The hook: a bar held by the corner blocks and three ribs. Its top edge prints as a short bridge between
    the ribs (the core prints face down). Pull on the hung reader.
  - Every part except the tap tile has changed since the first print. Do not mix old and new parts.
  - The buzzer chamber, now on the core's side wall, and the seam between it and the shell's wall (see
    Buzzer port above).
  - A metal shell: the NFC field with the slit run through the bottom wall, and Wi-Fi with the antenna
    window. Neither is simulated or tried.

- **Display dimensions.** Measured on a sample panel (26 November 2026): glass 84.23 x 84.25 mm, 3.5 mm
  from the front of the glass to the metal back (`disp_t`; the drawing on the display's product page,
  AliExpress item 1005005675144653, says 3.14 mm). The display frame printed from the drawing's LCD
  outline fits the sample. Not measured: the cover lens alone (`lens_t`, 0.55 mm by the drawing) and the
  corner radius (at least 1 mm assumed). Measure the panel you buy; if it differs, set `disp_t` and export
  the parts again.
  - The glass height follows from `disp_t` and the tape under the metal back (`back_tape_t`, 0.2 mm), no
    longer from `lens_t` or a tape under the glass border. A tape of another thickness raises or lowers the
    glass by the difference: set `back_tape_t` to it.
  - The touch sensor behind the lens is 76.5 x 76.7 mm. The rim's opening, 77.3 mm, clears it on every
    side if the sensor is centred on the lens (assumed, not measured).
  - The sample's lens border carries its own tape (3M, with a liner; 0.175 mm 3M 9495 by the drawing,
    not measured). The frame does not use it; the rim stays 1.1 mm under the glass, by estimate clear of
    that tape with its liner on.
  - Until 28 November 2026 the frame held the display by 0.3 mm tape under the glass border alone. On the
    first print (27 November 2026) the glass stood about 0.7 mm proud, likely because the rim pressed on
    the sensor, which is wider than the old 75.6 mm opening. The display also flexed back into the gap
    behind it when the screen was pressed, and the frame had play in the cap. Hence the floor, the wider
    rim opening and the frame clamped in depth.
  - The new frame is checked in CAD only: no interference with the core, the display, the tile or the
    board, the floor's top 0.2 mm under the metal back. How well the tape holds and whether the pocket's
    0.4 mm suits a real print is open.
- **Display distance to the board.** The case holds the display 1.7 mm off the board (`disp_gap`): the
  display frame's 1.5 mm floor and 0.2 mm of tape.
  Details in the [design notes](hardware/touch-p4/design-notes.md#display-mounting-and-flex).
  - The display's flex folds flat onto the LCD's metal back and goes through a slot behind the display.
    The touch controller on it faces the board, 1.3 mm high; the board allows 1.5 to 2.0 mm, and 1.7 mm
    leaves room for print tolerance. The frame's floor is open over the whole flex and along the display's
    lower edge, where the fold lies.
  - On the lan version the Ethernet jack J401 has its solder pins behind the display: 16 pins, two
    shield tabs and two plastic posts, 11 of them behind the LCD's metal back, standing at least
    1.45 mm out of the board. They are clipped to 1 mm and that corner of the LCD gets polyimide tape
    (both steps are in the manual). The USB-C socket has its shell tabs under the edge of the glass.
  - The jack's two 48 V pins come out 0.5 mm beside the LCD's metal edge, inside the frame's relief
    for the pins. The frame cannot put a wall there (the nearer pin's pad ends 0.1 mm from the LCD's
    edge); the tape on the LCD is the insulation.
  - Turning the jack the other way does not work without a longer case: below the display its plug
    room shrinks from 51 to 32 mm, and a wall cable would need a plug ending 12 mm below the jack.
- **Tap tile and LED ring.** Changed on 27 November 2026 for the board's ring of 16 LEDs, on 2 December
  to two lines and a halo in transparent ABS, and on 3 December to the rectangular ring round the copied NFC
  loop (checked in CAD only: no interference with core, shell, board or bosses, 0.2 mm seam all round).
  - The light design was chosen from test prints lit by a phone standing in for the LEDs. How evenly and how
    brightly the lines light up over the real LEDs is not yet seen, the inner line (5 mm from the LEDs)
    against the outer one.
  - Whether the board sits on all four bosses with the tile clamped under it. The tile's back lies on
    the board with no gap in CAD. If a corner of the board then stands off its boss, sand the tile's back.
  - The board's lower left corner (seen from the front) is screwed since 28 November 2026: the fourth
    board screw moved from beside the tile to below it, into a tab of the board in the bottom of the
    Ethernet cut-away. Checked in CAD only. Check on the next print that the board no longer gives
    there, and that the screw head clears the Ethernet plug and cable. In CAD (December 2026, hole at
    (71, 142)): the M3 pan head (5.5 mm across) stands 14.5 to 16.9 mm from the wall with its edge at X
    -30.75. A 5.5 mm cable running straight down from the plug on its axis (X -33.8, 10.15 mm from the wall)
    keeps 2.6 mm from it (3.2 mm with the old hole): sideways they come within 0.3 mm, but the cable stays
    1.6 mm nearer the wall than the head, and the saddle below holds it at 11.2 mm or less. The plug's boot
    ends about 15 mm above the head.
- **Inserts close to the front face.** Only 2.9 mm lie between the board and the front wall. The
  insert holes of the four PCB bosses are 3.2 mm deep (`pcb_ins_depth`), reaching 0.3 mm into the
  core's 1.4 mm front wall (2.4 mm before the front was split off) and leaving 1.1 mm. Check on
  the first print that pressing the inserts in does not bulge the core's front against the shell.
- **Dock magnet.** The ring is at X 30.5, Y 10.95 (board point 12.5, 38.2); the magnet's face is
  10.3 mm from the hall switch, which by calculation gives 22 mT, four times what the switch needs.
  Check on the first board that the switch reads "on the dock" with the reader hung and "off" once it
  is lifted away. The pocket is 10.2 mm wide for a drop of glue; tune it for the magnets you buy.
- **Dock plate in front of the proximity sensor.** The sensor lights a patch of the dock's inner face
  around X 21.4, Y -2.1 (board point 21.6, 51.25), 9 mm left of and 13 mm below the magnet's ring
  seen from the front. Keep the plate flat there for 9 mm around and free of ribs, holes, cable clips
  and labels; a test checks that the dock's openings stay clear of it. The reading depends on the
  plate's colour: a reader has to store its reference again on a dock of another colour, and a black
  dock may reflect too little (not measured).
- **Ethernet jack and PoE module against the dock.** Checked against the board's 3D models only,
  at the makers' maximum heights: the jack body keeps 0.70 mm to its recess, its shield springs
  (15.21 ± 0.5 mm high) 1.14 mm to the wall behind the window and 1.0 mm to the window's sides, the
  PoE module (13.35 ± 0.5 mm, SDAPO's drawing) 0.80 mm, the DC terminal J103 0.70 mm to the plate.
  Check on the first print.
- **Buzzer labyrinth.** How loud the reader is through it, and that water poured at the slots runs out
  again, is estimated, not tried: check both on the first print (bring-up has the steps).
- **Shield lid.** The board's lid over the MCU stands 3.0 mm above the component side, which leaves 10.9 mm
  to the dock plate and 10.4 mm to the dock magnet's holder. Checked on 3 December 2026 with the mock board
  (every part's model, the lid included) placed in the design; it touches nothing but the bosses, ledges and
  frame it rests on. The mock's box round the RJ45 jack reaches the height of the jack's shield springs
  (15.2 mm) over its whole footprint and dips 1.3 mm into the dock plate beside the springs' window; the
  jack's own body keeps 0.85 mm ([Case fit](hardware/touch-p4/design-notes.md#case-fit)).
- **Outdoor use.** There are no seals, the buzzer's labyrinth and the cable notches are open, and ABS+ ages
  in sunlight: an indoor case. The board's 5 GHz Wi-Fi is restricted to indoor use as well
  ([compliance checklist](hardware/touch-p4/compliance.md)).

The installation manual ends with the [full list](hardware/touch-p4/installation-manual.md) of what
is not yet verified.
