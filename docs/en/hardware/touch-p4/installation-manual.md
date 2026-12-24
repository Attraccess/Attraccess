# Attractap Touch P4 installation manual

<!-- llms-description: How to assemble the Attractap Touch P4 reader in its printed case and mount it on a wall or a desk stand. -->

## At a glance

The reader is a printed **core** inside a **shell**. The core carries the display and the PCB; nobody sees it once the reader is closed. The shell is the blue front with all four side walls: it slides over the core from the front and is held by four screws from the back. The **dock** is the white back plate that is screwed to the wall or onto the desk stand.

The reader hooks onto a 45° cleat at the top of the dock, swings shut, and is locked by two M3 screws from below. Plugs and cables end up enclosed between reader and dock. The dock then covers the shell's four screws, and the heads of the lock screws stand in holes in the shell's bottom wall as a second hold: the shell comes off only once the reader is off the wall.

![Exploded view: wall, dock with wall screws, reader and two lock screws](../../../_media/hardware/touch-p4/manual/01-overview.png)

From back to front: the wall, the dock with its wall screws, the reader, and the two lock screws that go in from below.

This manual describes the CAD design, revision 3 (core and shell, December 2026). A first version of it was printed for a test fit; the parts have changed since then and the current ones have not been printed yet. Fits and screw lengths are untested until the list at the end is checked.

## Parts, hardware and tools

One reader needs five printed parts for the wall, six for the desk. The print files are in [`case/cad/`](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/hardware/touch-p4/case/cad); each 3MF already lies on its print face.

| Printed part                 | File                                                                   | Qty | Colour                                                                                                                                                                                                                         | Prints lying on |
| ---------------------------- | ---------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| Core (inner part)            | `attractap-core.3mf`                                                   | 1   | Any                                                                                                                                                                                                                            | its front face  |
| Shell (front and side walls) | `attractap-shell.3mf`, or `attractap-shell-logo.3mf` with the wordmark | 1   | RAL 5021, stripe and wordmark white                                                                                                                                                                                            | its front face  |
| Tap tile                     | `attractap-tile.3mf`                                                   | 1   | Three colours: light lines and halo transparent ABS, top and a layer in the roof black, keyhole, outline ring and body white. Supports in the light channel, from the build plate only, in white; 0.1 mm layers from 3.8 mm up | its back        |
| Dock (back plate)            | `attractap-dock.3mf`                                                   | 1   | Marble white                                                                                                                                                                                                                   | its back        |
| Display frame                | `attractap-display-frame.3mf`                                          | 1   | Any                                                                                                                                                                                                                            | its PCB side    |
| Stand (desk only)            | `attractap-stand.3mf`                                                  | 1   | Marble white                                                                                                                                                                                                                   | its desk face   |

A shell of aluminium or another metal also needs the antenna window, `attractap-antenna-window.3mf`, glued into the opening in its top wall. All shells use the same screws. An aluminium shell can have M3 threads instead of inserts, and in a wooden one the inserts are glued in with epoxy; see the [shell interface](hardware/touch-p4/case.md#shell-interface).

| Hardware                                                                                                | Qty                          | Where it goes                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M3 heat-set insert, short (3 mm long)                                                                   | 4                            | PCB bosses in the core                                                                                                                                                                 |
| M3 heat-set insert, standard (5.7 mm long)                                                              | 6, plus 4 for the desk stand | Two in the core's lock bar, four in the shell, four in the stand (desk only)                                                                                                           |
| M3 × 4 pan head screw (ISO 14583), Torx                                                                 | 4                            | PCB to core                                                                                                                                                                            |
| M3 × 8 pan head screw (ISO 14583), ideally Torx with pin                                                | 6, plus 4 for the desk stand | Four hold the shell on the core, two lock the reader from below, four hold the dock on the stand (desk only)                                                                           |
| Double-sided tape, thin and strong, about 0.2 mm thick (for example tesa 4965 or 3M 9495LE), 25 mm wide | about 250 mm                 | Floor of the display frame to the display's metal back                                                                                                                                 |
| Polyimide tape (Kapton), 25 mm wide                                                                     | 30 mm, plus 80 mm            | Back of the display, over the Ethernet jack's solder pins (Ethernet version); over the display's flex where it leaves the display                                                      |
| Conductive gasket, fabric over foam, 5 × 5 mm, about 2 mm thick, self-adhesive                          | 2 to 4                       | On the bare square ground pads on the PCB's display side, against the display's metal back. It ties the metal back to ground, which the reader needs to pass the static-discharge test |
| Neodymium disc magnet, 10 mm across, 3 mm thick (N42 or stronger)                                       | 1                            | In the ring on the dock's inner face: the reader senses it and knows when it is taken off the dock                                                                                     |
| Self-adhesive silicone or rubber pad, 6 mm across, 1 mm thick                                           | 6                            | On the dock's six posts, where they support the PCB                                                                                                                                    |
| Superglue gel or two-part epoxy                                                                         | a drop                       | Magnet into the dock                                                                                                                                                                   |
| Countersunk wall screw, 4 mm shank, head up to 8.6 mm, with plugs                                       | 3 to 5                       | Dock to wall                                                                                                                                                                           |
| Cable tie, 2.5 mm wide, about 100 mm long                                                               | 1 per cable                  | Strain relief, only for a cable that leaves through the bottom notch or on the desk stand                                                                                              |

Tools: soldering iron with a tip slimmer than 6 mm and at least 10 mm long, one driver for all M3 screws (T10; with a hole for the pin if you use such screws), side cutters, flush cutters for the jack's pins (Ethernet version), and a drill for the wall.

There are only two kinds of screws besides the wall screws. Do not use countersunk screws as lock screws: their heads end before they reach the shell. The PCB screws are M3 × 4. Earlier parts lists said M3 × 6, but since the screen went flush the insert holes in the bosses are only 3.2 mm deep, and a 6 mm screw bottoms out before it clamps the board.

## Prepare the printed parts

Six inserts go into the core, four into the shell, a magnet and six pads onto the dock, then the tap tile into the core. Do all hot work before any electronics are on the bench, and keep the magnet away from the soldering iron and the loose inserts.

![Core lying face-down with four short inserts above the PCB bosses, the tap tile above its opening, two standard inserts in front of the lock bar, and the two saddles for cable ties marked](../../../_media/hardware/touch-p4/manual/02-inserts.png)

The short inserts go straight down into the bosses. The two standard ones go into the outer face of the lock bar. The two saddles at the bottom take no insert; they hold a cable tie later. The tap tile goes in after the inserts.

1. Lay the core face-down on a soft cloth, inside facing up.
2. Heat the soldering iron to about 250 °C.
3. Press one short insert into each of the four PCB bosses, flush with the top of the boss or 0.2 mm below. A proud insert lifts the PCB and loosens the display behind it. These holes end 1.1 mm behind the core's front: take the iron away as soon as the insert is flush, or the front can bulge and the shell no longer sits flat on it.
4. Stand the core on its top edge, lock bar up. Press a standard insert into each of the two round holes in the lock bar's outer face until it is flush.
5. Check that nothing sticks out of the lock bar's outer face. With the shell on, the dock's tongue slides in between it and the shell's bottom wall.
6. Lay the shell face-down on the cloth. Press a standard insert into each of the four blocks at its corners until it is flush with the block. At the two upper blocks the iron passes the recess in the top wall: keep it upright and off the wall.
7. Let everything cool, then run an M3 screw through each insert once.
8. Put a drop of superglue into the ring on the dock's inner face and press the magnet in, either side up. It must not stand above the ring.
9. Stick a soft pad onto the end of each of the dock's six posts. The pads carry the PCB when someone presses on the screen; without them the reader gives under the finger.
10. Push the tap tile into the core from behind, black top first, through the square opening below the display window. Turn it so the keyhole on its black top stands upright seen from the front, round end up; the channel in its back then faces you. Its flange stops against the inside of the front wall. The tile stays loose until the PCB holds it.

## Assemble the reader

Everything drops into the face-down core from behind, in this order: display on its frame, PCB, four screws. On the Ethernet version the PCB and the display each get one preparation step first.

![Exploded stack: core with the tap tile in it, display, tape, display frame, PCB and four screws](../../../_media/hardware/touch-p4/manual/03-reader-stack.png)

Everything is shown lifted out of the core in the order it goes in, lowest first. The tape is drawn apart from the frame; it is stuck onto the frame's floor.

1. Ethernet version only: turn the PCB so the side without components faces you. The Ethernet jack's solder pins stand out of it in one corner: 16 pins, two wider shield tabs and two plastic posts. Clip every one of them to 1 mm with flush cutters. Cut above the solder cone, not through it.
2. Ethernet version only: lay the display glass-down, flex cable toward you. Stick a 25 × 30 mm piece of polyimide tape onto the metal back in the corner at the lower right, flush with the lower edge, and fold 2 mm of it round the right side edge of the metal. That is the corner that will lie over the clipped pins; two of them carry 48 V.
3. Cover the floor of the display frame with the double-sided tape, on the side with the raised rim: three strips across the floor, then short pieces beside the wide opening at the open side. Do not overlap the strips. Cut the tape away over the four square holes and the openings with a sharp knife.
4. Lay the display glass-down on a clean cloth, flex cable toward you. Peel the liner off the tape. Hold the frame rim-down over the display, open side over the flex cable, and lower it so the display's metal back drops into the frame's pocket. Centre it in the pocket before it touches the tape, then press the floor firmly onto the metal back all over.
5. Fold the flex cable over the lower edge of the display into the wide opening in the frame's floor, so it lies flat on the metal back with the small chip facing away from the display. Fold round the edge without creasing it. Then lay a strip of polyimide tape across the fold, over the frame's open side, and fold its ends onto the frame. It covers the flex's traces behind the gap round the glass, where a static discharge on the glass edge would otherwise land on them.
6. Put display and frame into the core at an angle: first the edge on the side of the buzzer's chamber, the small box at the core's side wall, under that chamber, then lower the other edge. The glass drops into the window and the frame's rim sits in it. Keep the core face-down from now on: the frame is loose until the PCB clamps it.
7. Stick a conductive gasket onto at least two of the four bare square pads on the PCB's side without components (the gold squares behind where the display will lie), two far apart from each other. When the PCB goes in, the gaskets reach the display's metal back through the four square holes in the frame's floor.
8. Lift the end of the flex, the narrow strip with the contacts, off the metal back. Hold the PCB with its components facing you and the Ethernet jack toward the bottom of the core. Thread the flex's end through the slot in the middle of the PCB from the side without components, then put the PCB in at an angle like the display, first the edge under the buzzer's chamber, and lower it onto the four bosses. The part with the chip stays flat on the display's back; only the narrow strip bends through the slot.
9. Plug the flex into its connector on the PCB and close the latch.
10. Fasten the PCB with the four M3 × 4 screws. Hand-tight is enough; the inserts sit in plastic. The PCB now lies flat on the back of the tap tile and clamps it. If a corner of the PCB stands off its boss, the tile's back is too thick: sand it flat and try again.
11. Power the board over USB-C and check display, touch, LEDs and buzzer before the reader goes on the wall. USB-C, reset and boot are only reachable while the reader is off the dock.

## Put the shell on

The shell slides over the core from the front. Four screws from the back hold it; once the reader hangs on its dock, they are behind the dock plate.

![Shell lying face-down, the assembled core face-down above it, and four screws above the holes at the core's corners](../../../_media/hardware/touch-p4/manual/15-shell.png)

The core with display and PCB is shown lifted out of the shell; the screws go in from the back of the core, two at its top corners and two beside the lower end of the tap tile.

1. Lay the shell face-down on a soft cloth.
2. Hold the core face-down above it, top over top, and lower it in. The tap tile and the glass drop into their openings and the core slides inside the shell's walls. Push it down until its front lies on the shell's front all over. The last part goes with light pressure, because six small ribs on the core's sides press against the shell and keep it from rattling; do not force it. For a wooden shell, and for the most solid feel with a printed one, first stick thin double-sided tape (up to 0.1 mm) on the core's front. The shell then no longer comes off without damage.
3. Drive the four M3 × 8 screws through the holes in the core into the shell's inserts. Start all four before you tighten any, then tighten hand-tight until the heads sit on the core.
4. Turn the reader over and check from the front that the glass sits flush with the shell, with an even gap all round, and that the tap tile stands evenly in its opening.

## Mount the dock on a wall

The dock takes three to five countersunk screws, and the reader later covers every screw head. Decide the cable route before drilling.

Indoors only. The case is not sealed, and in the EU the reader's Wi-Fi may use its 5 GHz channels 36 to 64 inside buildings only. The Wi-Fi antenna sits behind the reader's top left corner: keep metal objects away from it. A metal wall behind the reader weakens Wi-Fi a little (by estimate 1 to 2 dB at 2.4 GHz).

- **Cable through the wall:** drill a 20 mm hole 32 mm left of the dock's centre line, level with the single lower screw hole. That is the lower left corner of the dock's opening, right below the Ethernet plug, and the dock covers it. Leave both break-off tabs in place. The route is shown under "Where the cables run behind the reader" below.
- **Cable along the wall from below:** snip a tab off the dock's bottom edge with side cutters. The left tab is for Ethernet, the right one for a power cable. Each frees an 8 mm wide notch. This cable is tied down inside the reader before the reader is hung; see the next section.

![Dock seen from the front with screw hole positions, the cable opening, the hole for a cable from the wall, break-off tabs and dimensions in millimetres](../../../_media/hardware/touch-p4/manual/04-drilling-template.png)

The drawing is not to scale on screen. Use the printed dock itself as the drilling template. The dashed circle is the hole for a cable that comes out of the wall.

1. Hold the dock on the wall with the angled cleat at the top and level it. The middle of the display ends up 36 mm below the upper pair of holes.
2. Mark the holes. Use both upper holes and at least one lower hole.
3. Drill and plug. On a flush-mount box, the lower pair matches the box's 60 mm screw spacing; read the note on boxes under "Where the cables run behind the reader" first.
4. Screw the dock on. Every screw head must sit flush with the plate or below it. Keep the two shallow recesses on the left of the plate free, and the small window in the lower one: the Ethernet jack and the PoE module stand over them, and the jack's two shield springs reach into the window.

## Connect, hang and lock the reader

The reader goes on in one motion: plug in, hook the top over the cleat, swing the bottom shut. Two screws from below then lock it.

![Side view: reader tilted away from the dock at the bottom, cable running from the wall into the reader, arrows for hooking on and swinging shut](../../../_media/hardware/touch-p4/manual/05-plug-and-hook.png)

Seen from the left. The reader is drawn tilted further out than it has to be.

1. Hold the reader in front of the dock with its bottom edge tilted toward you. Push the Ethernet plug up into the jack until the latch clicks. Connect power the same way if you use it.
2. Only if the cable leaves through the bottom notch: tie it onto its saddle now, as described under "Tie the cable down at the bottom exit" below. A cable that comes out of the wall behind the dock needs no tie.
3. Set the reader's top edge against the dock about 6 mm above its final position and let it slide down. Its hook drops behind the dock's 45° cleat.
4. Swing the bottom toward the wall. Feed the cable slack back into the wall, or lay the cable into the bottom notch. The dock's tongue slides into the slot between the reader's bottom wall and its lock bar.
5. From below, drive the two M3 × 8 lock screws through the round holes in the bottom wall until snug. They first pull the reader down, so its hook sits tight behind the cleat, and then clamp the tongue. Their heads end up recessed in the shell's bottom wall.
6. Tug the reader. It must not lift, tilt or rattle.

![Cutaway of the top edge: the core's hook sits behind the dock's cleat](../../../_media/hardware/touch-p4/manual/06-cleat-cutaway.png)

Cut through the top edge, beside one of the hook's ribs. The core's hook sits behind the dock's cleat, so the reader cannot be pulled straight off the wall. Three ribs tie the hook to the rest of the core; they pass through notches in the cleat.

![Cutaway of the bottom edge: lock screw through bottom wall and dock tongue into the brass insert in the lock bar](../../../_media/hardware/touch-p4/manual/07-lock-cutaway.png)

Cut through one lock screw. It passes through the bottom wall and the dock's tongue into the insert in the lock bar. The screw's head stands in the hole in the shell's bottom wall.

![View from below: two lock screws under their access holes and a cable leaving through the bottom notch](../../../_media/hardware/touch-p4/manual/08-lock-from-below.png)

The view from below, with the lock screws drawn out of their holes and a cable leaving through the bottom notch.

Once locked, plugs and jacks are enclosed. A cable that comes out of the wall behind the dock cannot be reached from outside and needs nothing more.

### Where the cables run behind the reader

Both jacks point down and sit about 10 mm in front of the wall. A cable from the wall therefore leaves the wall below its plug and turns upward into it. Part of that turn happens inside the wall, which is why the hole is 20 mm wide.

![Section through the Ethernet jack: the cable comes out of a hole in the wall below the plug, bends upward and enters the plug from below; break-off tab and tie saddle unused](../../../_media/hardware/touch-p4/manual/13-cable-into-wall.png)

Cut through the Ethernet jack, seen from the left with the wall on the left. The cable comes out of the hole, bends upward and enters the plug from below. The break-off tab and the tie saddle stay unused.

![Reader on the wall with front, display and board removed: Ethernet plug and cable on the left going into the hole in the wall, barrel plug on the right with its lead running above the lock bar to the same hole](../../../_media/hardware/touch-p4/manual/14-cable-route-front.png)

The reader on the wall with its front, display and board left out. Ethernet is on the left. On the right, a barrel plug sits in the DC jack and its lead runs above the lock bar to the same hole.

- **Bend.** The Ethernet cable makes a quarter turn with a radius of about 18 to 20 mm. Use a flexible patch cable; stiff installation cable does not make this turn.
- **Plug length.** The drawing assumes that plug and boot end 30 mm below the jack. A longer boot pushes the bend down and makes it tighter. A straight barrel plug may be at most 10 mm thick, and its stiff part may end at most 28 mm below the DC jack, or it hits the core. Common moulded patch cables end 24 to 31 mm below the jack. A slim patch cable (28 AWG, under 4 mm thick) bends tighter and leaves the most room.
- **Slack.** Leave about 10 cm of cable outside the wall for plugging in. All but about 2 cm of it slides back into the hole when the reader swings shut, so there has to be free space behind the hole: a conduit, a cavity or a box.
- **Power.** If the board is powered over PoE, the Ethernet cable is the only cable. Otherwise bring two wires out of the same hole to the DC terminal beside the DC jack, or use a barrel plug as shown. A 3.5 mm lead fits through the hole beside the Ethernet cable.
- **Free plate.** Keep cables, wire slack and labels off the dock's plate just below and left of the magnet's ring, as seen from the front. The reader measures the light that this patch reflects, to know that it is on its dock. A wire lying there changes the reading, and a wire that moves there looks like someone taking the reader off.
- **Flush-mount box.** A box sits higher than this hole, level with the plug instead of below it. A cable from the box has to run down beside the plug and make a U-turn of at most 19 mm radius inside the reader. Only a thin, very flexible patch cable will do that, and this route is not modelled.

### Tie the cable down at the bottom exit

A cable that leaves through the bottom notch can be grabbed from outside, so it gets a cable tie inside the reader. Without the tie, a pull goes straight into the jack: a barrel plug slides out, and an Ethernet plug hangs on its latch and the jack's solder joints. With the tie, the pull goes through the core and the dock into the wall screws.

![Reader face down: Ethernet cable running from the plug over a saddle and out through the bottom notch, held by a cable tie; a second, empty saddle next to the other notch](../../../_media/hardware/touch-p4/manual/11-tie-cap.png)

Reader face down, seen from its top end. Each bottom notch has a saddle next to it: a small bridge with an opening underneath. Here the Ethernet cable is tied to its saddle.

1. Lay the plugged-in cable over the saddle and into the notch. Ethernet uses the saddle on the Ethernet jack's side, power the other one.
2. Bend the tip of the cable tie into a hook and push it down between the saddle and the side wall. A ramp at the bottom steers it through the opening under the saddle, and a second ramp turns it up again on the lock-bar side. Tweezers help to catch it.
3. Close the tie over the cable with its head on the side-wall side, beside the cable. A head on top of the cable would hit the dock.
4. Pull the tie tight enough that the cable cannot slide, without crushing it, and cut the tail flush.
5. Tug the cable. The plug must not move.

The saddle takes cables up to about 7 mm thick. For service, cut the tie once the reader is off the dock.

## Desk stand instead of the wall

On a desk, the same dock is screwed onto the stand's sloped face instead of a wall. The reader then leans back 35°.

![Exploded view of the desk stand: stand, four inserts, dock, four screws and the reader](../../../_media/hardware/touch-p4/manual/09-desk-stand.png)

1. Press four standard inserts into the four holes in the stand's sloped face, flush with the surface.
2. Lay the dock on the sloped face, cleat at the top, and fasten it with four M3 × 8 pan head screws through the four small holes, which sit further inside than the wall holes. The five countersunk wall holes stay empty.
3. Feed the cable in through the notch at the stand's rear bottom edge and up through the window behind the dock's opening.
4. Plug in, hook on and swing shut as on the wall.
5. Lift the stand off the desk to drive the two lock screws. With the stand on the desk, the desk blocks the screwdriver, which also keeps the screws out of reach in daily use.
6. While the stand is lifted, tie the cable to one of the two fins beside the notch. Pass a cable tie through both slots of the fin and around the cable, with the cable on the notch side of the fin, and cut the tail. Leave the cable inside the stand a little slack. Each fin holds one cable.

![Rear of the desk stand with the cable notch at the bottom edge and a tie fin visible inside](../../../_media/hardware/touch-p4/manual/10-desk-cable-exit.png)

The notch at the rear bottom edge is where the cable leaves the stand. It is 12 mm wide, 11 mm high and open toward the desk, so the cable is laid in from below.

![Desk stand seen from below: the cable comes down from the window, is tied to one of two fins beside the notch and leaves through the notch](../../../_media/hardware/touch-p4/manual/12-tie-stand.png)

The stand turned over. The cable from the reader is tied to one fin and leaves through the notch, so a pull on it ends at the stand and not at the plug.

## Opening it again for service

Two screws release the reader, four more the shell, four more the PCB. One driver fits all of them. USB-C, the reset and boot buttons and the test points are only for service, and they are not protected against static discharge the way the outside of the reader is: touch a grounded metal part (or wear a wrist strap) before you plug in USB-C or press a button, and hold the PCB by its edges.

1. Remove the two lock screws from below.
2. Swing the reader's bottom about 20 mm away from the wall, then lift the reader 6 mm off the cleat.
3. Cut the cable tie if a cable is tied down. Press the latch of the Ethernet plug and unplug the cables. USB-C, reset and boot are now reachable for flashing.
4. To take the shell off, lay the reader face-down, remove the four screws at the corners of the core's back and lift the core out of the shell.
5. To take the PCB out, remove the four M3 × 4 screws, open the flex connector latch and lift the board out at an angle, the edge away from the buzzer's chamber first.
6. The display comes out together with its frame. To replace the display itself, peel the frame off the metal back and tape the new display in with fresh tape (steps 3 to 5 under "Assemble the reader"). If the frame breaks, print a new one.

## Not yet verified

Nothing below has been checked on real parts. Each item can change a step or a part.

- [ ] **Printed fits.** Glass in its window (0.25 mm gap per side), tongue in its slot (0.2 mm to the lock bar), hook on the cleat (0.1 mm), core in the shell (0.2 mm per side, with six ribs that press 0.1 mm into it), dock rails in the shell (0.15 mm per side). Tune on the first print.
- [ ] **Display dimensions.** The total thickness, 3.5 mm, is measured on one sample panel; together with the 0.2 mm tape under the metal back it decides whether the screen sits flush. A corner radius of at least 1 mm is assumed. Measure the panel before printing.
- [ ] **Inserts in the PCB bosses.** Their holes reach into the front wall and leave 1.1 mm of it. Check on the first print that the core's front stays flat after the inserts are pressed in.
- [ ] **Display frame floor.** New on 28 Nov 2026 and checked in CAD only: the floor glued to the whole metal back, the pocket round the LCD (0.4 mm per side) and the rim in the window (0.1 mm per side). The glass height now follows from the display's 3.5 mm and the 0.2 mm tape: a thicker or thinner tape raises or lowers the glass by the difference.
- [ ] **Display distance and flex.** The frame's floor and its tape hold the display 1.7 mm off the PCB; the folded flex with its chip lies in that gap (see the [case](hardware/touch-p4/case.md#not-yet-verified)). Check with the real panel that the part with the chip lies flat on the display's back and that the flex reaches its connector through the slot.
- [ ] **Dock magnet.** With the reader hung on the dock the board must report "on the dock", and "off" once it is lifted away.
- [ ] **Dock plate and proximity sensor.** The board also measures the infrared light that the dock's plate reflects. What it reads on the dock, with every dock colour in use, and whether light on the case changes it, is not measured yet (see the board's bring-up notes).
- [ ] **Jack pins behind the display.** Clipped to 1 mm they should clear the display's metal back by 0.5 mm or more. Measure how far the pins of a soldered jack stand out, and check the gap with the display fitted.
- [ ] **PoE module height.** Assumed 10 mm.
- [ ] **Swing-on motion.** Collision-free in CAD at five angles between 7° and closed, after the dock's tongue was tapered on 19 Nov 2026. The cleat's notches for the hook's ribs (December 2026) add no collision in CAD. Docks sliced before December 2026 lack the notches and do not take the new core.
- [ ] **Strain relief.** The tie saddles in the core and the tie fins in the stand were added on 19 Nov 2026 and are checked in CAD only. On the first print, thread a tie and pull on the cable. The stand's cable notch was raised to 11 mm in the same change; before, it was too low for an Ethernet cable. Caps and stands sliced before that need re-slicing.
- [ ] **Cable route into the wall.** Modelled on 19 Nov 2026 with a 5.5 mm Ethernet cable at 18 mm bend radius and a 3.5 mm power lead; nothing collides in CAD. Not tried with real cables. The route from a flush-mount box is not modelled.
- [ ] **Tap tile.** Checked in CAD only; the tile was enlarged on 27 Nov 2026 for the board's ring of 16 LEDs. How evenly and brightly the tile's light lines light up over the real LEDs (the lines in transparent ABS are new on 2 Dec 2026, chosen from test prints lit by a phone), and whether the PCB sits on all four bosses with the tile clamped under it. Since 28 Nov 2026 the fourth PCB screw sits below the tile, in a tab of the PCB beside the Ethernet plug, instead of beside the tile; checked in CAD only.
- [ ] **Core and shell.** Checked in CAD only. Whether the shell slides over the core and its ribs without force, whether the inserts go into the shell's upper blocks without marking the top wall, and whether the hook, held by three ribs and the corner blocks, holds when you pull on the hung reader. Its top edge prints as a short bridge between the ribs.
- [ ] **Tipping in display and PCB.** Collision-free in CAD from 12° down to flat. Check with the real board and the flex cable plugged through its slot.
- [ ] **Posts and pads.** The pads should just touch the PCB on the closed reader. If the reader does not close, they are too thick; if the screen gives under the finger, they are too thin. How far each spot moves is calculated in the [case](hardware/touch-p4/case.md#stiffness-and-feel) page, not measured.
- [ ] **Metal shells.** An aluminium shell needs the stripe slit run through its bottom wall (for NFC) and the antenna window in its top wall (for Wi-Fi). Neither is simulated: check the tap range and run a Wi-Fi range test on the real reader.
- [ ] **Insert fit.** The printed holes are 4.0 mm for common M3 inserts. Check them against the inserts you buy.
- [ ] **Outdoor use.** There are no seals; the buzzer holes and cable notches are open, and ABS+ ages in sunlight. Treat it as indoor only: a sealed variant would also need Wi-Fi limited to the channels allowed outdoors.
