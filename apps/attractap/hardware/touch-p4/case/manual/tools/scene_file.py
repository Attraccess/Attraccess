"""Builds the manual's scene file, manual/attractap-manual-scenes.sc, from the design.

    python3 -I scene_file.py [design.sc]

It runs gen_hardware.py, gen_strain_relief.py and gen_wall_route.py, which write the steps for the illustration bodies
(screws, inserts, wall piece, cables, cable ties), and applies them to a copy of the design together with the parts'
colours and the faceplate's wordmark (scenelib.LOOK) and the tape on the display frame's floor. Run it after every
change to the design, then render the figures again with scenes.py.
"""
import json, os, shutil, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scenelib import T, LOOK

HERE = os.path.dirname(os.path.abspath(__file__))
CASE = os.path.dirname(os.path.dirname(HERE))
CLI = shutil.which("solidcraft-cli") or "/Applications/SolidCraft.app/Contents/MacOS/solidcraft-cli"
DESIGN = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(CASE, "cad", "attractap-touch-case.sc")
OUT = os.path.join(CASE, "manual", "attractap-manual-scenes.sc")

# The tape on the frame's floor, for figure 3: a sheet the size of the LCD on the floor, 0.2 mm thick, cut to the floor
# (its openings stay free) by a copy of the frame raised so that its floor overlaps the sheet.
TAPE = "Frame tape (render prop)"
tape = [
    {"command": "solid.box", "params": {"length": 74.8, "width": 76.6, "height": 0.2, "center": [0, -1.95, 20.1],
                                        "operation": "new_body", "name": "HwFrameTape", "body_name": TAPE}},
    {"command": "solid.move", "params": {"bodies": ["Display frame"], "copy": True, "translate": [0, 0, 1.45],
                                         "name": "HwFrameTapeTool", "body_name": "Frame tape tool"}},
    {"command": "solid.combine", "params": {"name": "HwFrameTapeCut", "target": TAPE, "tools": ["Frame tape tool"],
                                            "operation": "intersect"}},
    {"command": "appearance.assign", "params": {"bodies": [TAPE], "color": "#C9D6E3"}},
]

steps = []
for script, out in (("gen_hardware.py", "hw-steps.json"), ("gen_strain_relief.py", "hw2-steps.json"),
                    ("gen_wall_route.py", "wall-route-steps.json")):
    subprocess.run([sys.executable, "-I", os.path.join(HERE, script)], check=True, stdout=subprocess.DEVNULL)
    steps += json.load(open(T + out))["commands"]
steps += LOOK + tape
json.dump({"commands": steps}, open(T + "scene-file-steps.json", "w"))
subprocess.run([CLI, "run", T + "scene-file-steps.json", "--in", DESIGN, "--save", OUT, "--quiet"], check=True)
if os.path.exists(OUT + ".bak"):        # SolidCraft keeps the file it overwrote
    os.remove(OUT + ".bak")
print(OUT)
