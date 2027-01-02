#!/usr/bin/env bash
# Builds the design review package of the Touch P4 board: guide.html with its data, the docs as HTML, the
# KiCad, case, fab and simulation sources, zipped. See docs/en/hardware/touch-p4/development.md, "Review package".
#
# Usage: bash apps/attractap/hardware/touch-p4/review/build.sh <out dir>
# Writes <out dir>/attractap-touch-p4-review/ and <out dir>/attractap-touch-p4-review.zip.
# Needs KiCad 10, ngspice (not 47: it hangs on sim/powerup.cir), uv.
set -eo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PCB_ROOT="$(cd "$HERE/.." && pwd)"
REPO="$(cd "$PCB_ROOT/../../../.." && pwd)"
OUT="${1:?usage: build.sh <out dir>}"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
WORK="$OUT/work"
PKG="$OUT/attractap-touch-p4-review"
mkdir -p "$WORK/sch" "$WORK/pcb"

. "$PCB_ROOT/tools/kicad-env.sh"
# On macOS kicad-cli hangs at start when privacy settings keep it out of ~/Documents (its default library
# folder). A folder of its own avoids that.
export KICAD_DOCUMENTS_HOME="${KICAD_DOCUMENTS_HOME:-$WORK/kicad-documents}"
mkdir -p "$KICAD_DOCUMENTS_HOME"

if [[ -z "${NGSPICE:-}" ]]; then
    if command -v ngspice >/dev/null 2>&1; then NGSPICE="$(command -v ngspice)"
    elif command -v nix >/dev/null 2>&1; then NGSPICE="$(nix build --no-link --print-out-paths nixpkgs#ngspice)/bin/ngspice"
    else echo "build.sh: ngspice is missing. Install it or set NGSPICE." >&2; exit 1; fi
fi
export NGSPICE
"$NGSPICE" -v 2>/dev/null | grep -q 'ngspice-47' && echo "build.sh: warning: ngspice 47 hangs on powerup.cir; use 45 (NGSPICE=...)" >&2

# A Python with numpy (simulations, waveforms) and markdown (docs)
if [[ ! -x "$WORK/venv/bin/python" ]]; then
    uv venv -q "$WORK/venv"
    uv pip install -q --python "$WORK/venv/bin/python" numpy markdown
fi
PY="$WORK/venv/bin/python"

echo "== schematic sheets and board layers as SVG"
"$KICAD_CLI" sch export svg --no-background-color -o "$WORK/sch" "$PCB_ROOT/kicad/$PCB_NAME.kicad_sch" >/dev/null
layer() {
    "$KICAD_CLI" pcb export svg --mode-single --page-size-mode 2 --exclude-drawing-sheet "${@:3}" -l "$2" \
        -o "$WORK/pcb/$1.svg" "$PCB_ROOT/kicad/$PCB_NAME.kicad_pcb" >/dev/null
}
layer front "F.Cu,F.Silkscreen,Edge.Cuts"
for n in 1 2 3 4; do layer "in$n" "In$n.Cu,Edge.Cuts"; done
layer back "B.Cu,B.Silkscreen,Edge.Cuts" --mirror
layer assembly "F.Fab,F.Courtyard,Edge.Cuts" --sketch-pads-on-fab-layers

echo "== simulations (fab/reports/simulation.txt, board.json)"
SIM_PYTHON="$PY" bash "$PCB_ROOT/tools/pcb.sh" simulate >/dev/null

echo "== waveforms and positions"
"$PY" -I "$HERE/waves.py" "$PCB_ROOT/sim" "$PCB_ROOT/fab/reports/board.json" "$WORK/waves.json"
"$PY" -I "$HERE/positions.py" "$PCB_ROOT" "$WORK/positions.json"

echo "== package"
"$PY" -I "$HERE/build.py" "$REPO" "$WORK" "$PKG"
rm -f "$OUT/attractap-touch-p4-review.zip"
(cd "$OUT" && zip -qr -X attractap-touch-p4-review.zip attractap-touch-p4-review -x '*.DS_Store')
echo "$OUT/attractap-touch-p4-review.zip"
