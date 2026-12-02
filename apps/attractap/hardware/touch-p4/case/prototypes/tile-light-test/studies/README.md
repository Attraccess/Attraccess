# Tap tile light studies (temporary)

**Temporary.** These files are only for choosing the light design of the tap tile. None of them is part of the
case or of a build. Once a design is chosen and moved into the case CAD (`case/cad`), delete this folder together
with the rest of `tile-light-test/`.

The studies replace the tile's dot ring with other ways of letting the 16 LEDs through. Each study keeps the case
tile's outline, plinth and 0.4 mm skin. Notches in the flange, cut from the back, tell the prints apart.

## Where things stand (2 Dec 2026)

| Study | Notches | What it is | Status |
| --- | --- | --- | --- |
| A | 1 | the case's dots, black mask at z 4.3-4.5 | printed, ruled out |
| A2 | 2 | dots, mask on the channel ceiling | printed, ruled out |
| E | 3 | two 0.9 mm light lines at 16.5 mm (r 3.0) and 19.5 mm (r 4.2) | printed, liked a lot |
| F | 4 | 16 windows, 4.8 mm wide | printed; looks nice, but the 0.4 mm skin does not bridge 4.8 mm (gaps) |
| C | frame 1 | lit outline around the plinth, clear insert | two-part test printed, not judged yet |
| D | frame 2 | halo step around the plinth, clear insert | two-part test printed, not judged yet |
| H | frame 3 | C + D + E lines, clear insert | two-part test printed, not judged yet |
| G | frame 4 | whole channel as a light panel, clear insert | two-part test printed, not judged yet |
| **E2** | 5 | E with 1.4 mm lines | **current favourite**; sliced, not printed yet |
| **E2D** | frame 6 | E2 lines plus D's halo (uses D's clear insert and D's cap) | candidate; sliced, not printed yet |

The two-part tests (C, D, G, H, E2D) have a clear insert printed in transparent PLA on the A1 mini and a frame and
cap in ABS on the H2S.

**Transparent ABS (1 Dec 2026).** Plate 4 prints the studies still in the running as one piece each, in
transparent, white and black ABS (`build_onepiece.py`). The clear part is no longer a separate insert, and the
windows of F and F3 fill solid, so the 0.4 mm skin no longer bridges anything. Sent to the H2S on 1 Dec, not judged
yet. The notches are new: the top flange edge (+y) counts the study, the bottom edge (-y) the variant.

| Study | Top / bottom notches | What it is |
| --- | --- | --- |
| E2-w / E2-c | 1 / 0, 1 / 1 | E2's lines filled clear under the white skin / running clear through the face |
| E2D-w / E2D-c | 2 / 0, 2 / 1 | the same with D's halo (clear channel and plinth step) |
| F / F-wide | 3 / 0, 3 / 1 | 16 clear windows under the white skin, black septa, channel filled clear between them; wide: windows across the whole ring, no padding |
| F3 / F3-wide | 4 / 0, 4 / 1 | F with 0.4 mm white ribs every 2 mm in the windows |
| D | 5 / 0 | halo step, one piece |
| G | 6 / 0 | light panel: clear channel up to z 4.5 under a 0.8 mm white skin |
| **M** | 7 / 0 | **new:** millimetre paper. Clear face from the plinth to the outer edge, black grid on top (0.4 mm every 2 mm, 0.8 mm every 10 mm, 0.4 mm deep), clear channel below |

**Plate 4 results (2 Dec 2026).** Only two were liked: **E2-c** (1 / 1) and **E2D-c** (2 / 1). E2-c is the favourite
and clearly brighter. The likely reason: E2D-c fills the whole channel with transparent ABS, and the transparent ABS
is not fully clear, so it eats light on the way to the lines. All other plate 4 tiles are ruled out.

Plate 5 tests **E2D-h** (2 / 2): E2D-c with the channel left in air, as in E2-c. The halo is only a 1.6 mm clear
wall around the plinth core (`rrect(15, 3.6) - rrect(13.4, 2.0)` up to the face, then
`rrect(14.5, 4.0) - rrect(12.9, 2.4)` up to the plinth top). The core inside stays white and reflects. Sent to the
H2S on 2 Dec, not judged yet.

## Files

- [`tile-light-studies.html`](tile-light-studies.html): the simulator. It renders every study still in the running
  with the board's LED positions, lets you step through them (Prev / Next, the list, or the arrow keys), and shows
  each one's layer section. Open it in a browser; it needs the network only for its fonts.
- `print/`: sliced Bambu Studio projects for the H2S (black filament 1, white filament 2, Smooth PEI plate,
  `bed_type: hot_plate`). The reheat fix below is already applied.
  - `h2s-plate2-frames-C-D-H-G.3mf`: frames C, D, H, tile G, and caps C, D, H printed face down (about 90 min).
  - `h2s-plate3-E2-E2D.3mf`: tile E2 with its plinth parts and the E2D frame (about 71 min).
  - `h2s-plate4-clear-onepiece.3mf`: the eleven one-piece tiles above in three filaments: 1 black, 2 white,
    3 transparent, all with the Bambu ABS profile (about 7 h 45 min, 169 g of which 68 g transparent).
  - `h2s-plate5-E2D-h.3mf`: tile E2D-h, same filaments (about 2 h, 30 g).
- `inserts/`: the clear inserts as STL (`C`, `D`, `G`, `H`) and the four on one A1 mini plate
  (`a1mini-plate-C-D-H-G.stl`). E2D uses the D insert. Slice with `scripts/process-inserts.json` (0.2 mm, 100 %
  infill, supports from the plate only, no brim).
- `scripts/`: the generators. Run each Python script with `scripts/py.sh`, which supplies Python with trimesh,
  manifold3d and shapely from nixpkgs. The source is always the case tile, `case/cad/attractap-tile.3mf`.
  - `build_variants.py <tile.3mf> <outdir>`: A, A2, E, F.
  - `build_clear.py <tile.3mf> <outdir>`: frames, clear inserts and caps for C, D, G, H.
  - `build_e2.py <tile.3mf> <outdir>`: E2 and E2D.
  - `build_onepiece.py <tile.3mf> <outdir>`: the one-piece three-colour tiles of plate 4.
  - `make_plate.py`, `make_plate2.py`, `make_plate3.py`, `make_plate4.py <stldir> <out.3mf>`: the unsliced H2S
    plates (`make_plate4.py <stldir> <out.3mf> E2D-h` makes plate 5), with layer height ranges, support settings and support blockers per object.
  - `add_project_settings.py <print/h2s-plate3-E2-E2D.3mf> <plate.3mf>`: gives an unsliced plate 4 the three-filament
    project settings. Without them the Bambu Studio CLI prints every part in filament 1.
  - `insert_plate.py`: the A1 mini insert plate (run from the folder that holds `clear/`).
  - `process-020-lighttest.json`: the H2S process used to slice the plates.
  - `mqtt_pub.py`, `watch_hms.py`, `payload-example.json`: starting a print on the H2S over LAN MQTT, and watching
    it for the fatal 0500_0300_0001_000A error. Pass the printer's access code as a file; never commit it.

## Printing on the H2S

1. Check the plate on the camera (chamber light on): it must be empty, and the light-blue Smooth PEI plate.
2. Upload the sliced 3MF over FTPS (port 990, user `bblp`).
3. Start it with `mqtt_pub.py` and a copy of `payload-example.json`: set `file`, `url`, `subtask_name`, a new
   `task_id` / `project_id` / `subtask_id`, and `md5` (the uppercase MD5 of `Metadata/plate_1.gcode`, also in
   `Metadata/plate_1.gcode.md5`). Keep `ams_mapping` `[1, 0]`: black in slot 2, white in slot 1. Plate 4 also uses
   transparent in slot 4: `ams_mapping` `[1, 0, 3]`, and a third `ams_mapping2` entry `{"ams_id": 0, "slot_id": 3}`.

**Slicing with the CLI** (Bambu Studio on the MacBook Air), for a plate that already carries its project settings:
`BambuStudio --slice 0 --export-3mf sliced.3mf --outputdir <absolute dir> plate.3mf`. Give `--outputdir` as an
absolute path, or the 3MF export fails.

**Reheat fix** for a freshly sliced plate: in `Metadata/plate_1.gcode`, replace each `M104 T<n> S<t> N0 W` with
`M109 S<t>`, then write the new uppercase MD5 into `Metadata/plate_1.gcode.md5`. Bambu Studio 02.09.01.70 and 02.09.02.62 write
the `M104 ... W` reheat at colour changes, and the print-safety check of the `bambu-h2s` MCP rejects it.
