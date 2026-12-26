Attractap Touch P4 - design review package (revision A, not built yet)
=====================================================================

START HERE: open guide.html in a browser (double-click it). It walks through the
board block by block: what each block does, which parts were chosen and why, the
schematic section (zoomable), where it sits on the board, the simulation results,
and the questions we would like you to look at. Your answers and notes are saved
in the browser as you go; "Export feedback" at the end writes them to a Markdown
file you can send back.

Folder layout
-------------
guide.html                  the review guide (works offline)
guide/                      its assets: schematic sheets and board layers as SVG,
                            renders, data
docs/                       the full project documentation as HTML (design notes,
                            spec, parts, simulations, limitations, bring-up plan,
                            compliance checklist, case, installation manual ...)
source/kicad/               KiCad 10 project: schematic (root + 9 sheets), board,
                            design rules, project library (symbols, footprints,
                            3D models). Open attractap-touch-p4.kicad_pro.
source/fab/jlcpcb/          the exact JLCPCB order package: Gerbers, BOM and CPL
                            for both versions (lan, wifi), parts lists with
                            alternates and lifecycle, fab and assembly drawings,
                            IPC-D-356 netlist
source/fab/reports/         simulation.txt: the simulation report of this revision
source/case/                the 3D-printable case: STEP + 3MF per part, the full
                            assembly STEP, mock board and mock display, the
                            SolidCraft design file (.sc), bare-board STEP, logos,
                            tile light-test prototypes
source/sim/                 the simulations (Python field solvers, ngspice decks)
source/scripts/             the generator: the KiCad files are generated from
                            scripts/bootstrap/ (schematic, placement, routing);
                            plus fab export and layout report scripts
source/tools/               shell entry points (tools/pcb.sh erc|drc|simulate|...)
LICENSE.md                  non-commercial hardware license

Tools you may want
------------------
- KiCad 10 (the files are KiCad 10 format; KiCad 9 will not open them)
- A STEP viewer for the case (FreeCAD, Fusion, eDrawings, or KiCad's 3D viewer)
- Optional: ngspice + Python with numpy to re-run the simulations
  (see docs/simulations.html)
