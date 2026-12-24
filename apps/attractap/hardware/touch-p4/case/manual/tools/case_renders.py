"""Renders the case pictures of the docs (docs/_media/hardware/touch-p4/case/01-wall-hero.png ... 06-open-back.png) from the
render setups saved in the design, and the manual's figure 10, which is the desk-rear picture.

    python3 -I case_renders.py [scenes.sc]

It renders from the manual's scene file, a copy of the design with the parts' colours and the shell's wordmark: build
that first with scene_file.py. Each picture runs on a copy in memory with only its bodies shown and the screen image laid
on the front of the display. The scene file is not changed.
"""
import json, os, shutil, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scenelib import T, PCB_BODY

HERE = os.path.dirname(os.path.abspath(__file__))
CASE = os.path.dirname(os.path.dirname(HERE))
CLI = shutil.which("solidcraft-cli") or "/Applications/SolidCraft.app/Contents/MacOS/solidcraft-cli"
DESIGN = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(CASE, "manual", "attractap-manual-scenes.sc")
MEDIA = os.path.normpath(os.path.join(HERE, *[".."] * 7, "docs", "_media", "hardware", "touch-p4"))
SCREEN = "Screen image (render prop)"

READER = ["Core", "Shell", "Shell stripe", "Tile", "Tile clear", "Tile mask", "Tile top", "Tile inlay", "Tile keyhole",
          "Display lens (ref)",
          "LCD module (ref)", "Display frame", "Dock", "Dock magnet (ref)"] + \
         [f"Shell {k} {t}" for k in ("screw", "insert") for t in ("R", "L", "low R", "low L")] + [f"Dock pad {i}" for i in range(1, 7)] + \
         [f"Wordmark inlay ({i})" if i > 1 else "Wordmark inlay" for i in range(1, 11)]
BOARD = [PCB_BODY, "RJ45 jack (ref)", "PoE module (ref)", "Capacitor C103 (ref)", "USB-C (ref)", "DC jack (ref)", "WAGO terminal (ref)",
         "Buzzer (ref)", "ESP32-C5 module (ref)", "Reset button (ref)", "Boot button (ref)"]
# picture: (render setup, bodies shown; every other body is hidden)
PICTURES = {
    "case/01-wall-hero.png": ("wall-hero", READER + BOARD + [SCREEN]),
    "case/02-wall-front.png": ("wall-front", READER + BOARD + [SCREEN]),
    "case/03-wall-underside.png": ("wall-under", READER + BOARD + [SCREEN]),
    "case/04-desk-front.png": ("desk-hero", READER + BOARD + [SCREEN, "Stand", "Desk (render prop)"]),
    "case/05-desk-rear.png": ("desk-rear", READER + BOARD + ["Stand", "Desk (render prop)"]),
    "case/06-open-back.png": ("open-back", [b for b in READER if not b.startswith("Dock")] + BOARD),
}
COPIES = {"manual/10-desk-cable-exit.png": "case/05-desk-rear.png"}


def main():
    subprocess.run([CLI, "eval", "--in", DESIGN, "--json-out", T + "case-renders-eval.json", "--quiet"], check=True)
    design = json.load(open(T + "case-renders-eval.json"))
    bodies = [b["name"] for b in design["bodies"]]
    screen_z = next(b["bbox"]["max"][2] for b in design["bodies"] if b["name"] == SCREEN)
    for picture, (setup, shown) in PICTURES.items():
        steps = [
            {"command": "browser.visibility", "params": {"visible": True, "items": shown}},
            {"command": "browser.visibility", "params": {"visible": False, "items": [b for b in bodies if b not in shown]}},
        ]
        # the screen image lies on the front of the display; the saved setups still place it where the front was before
        steps.append({"command": "render.settings.get", "params": {"name": setup}})
        json.dump({"commands": steps}, open(T + "case-render.json", "w"))
        subprocess.run([CLI, "run", T + "case-render.json", "--in", DESIGN, "--results", "--quiet", "--json-out", T + "case-render-out.json",
                        "--save", T + "case-render.sc"], check=True)
        got = json.load(open(T + "case-render-out.json"))
        got = (got["results"] if isinstance(got, dict) else got)[-1]
        surfaces = (got.get("setup") or got).get("surfaces", [])
        if surfaces:
            for s in surfaces:
                s["local_frame"]["origin"][2] = round(screen_z, 3)
            json.dump({"commands": [{"command": "render.settings.set", "params": {"name": setup, "set": {"surfaces": surfaces}}}]},
                      open(T + "case-render-fix.json", "w"))
            subprocess.run([CLI, "run", T + "case-render-fix.json", "--in", T + "case-render.sc", "--save", T + "case-render.sc", "--quiet"],
                           check=True)
        out = os.path.join(MEDIA, picture)
        subprocess.run([CLI, "render", T + "case-render.sc", "--setup", setup, "--out", out, "--overwrite"], check=True,
                       stdout=subprocess.DEVNULL)
        print(out)
    for copy, source in COPIES.items():
        shutil.copyfile(os.path.join(MEDIA, source), os.path.join(MEDIA, copy))
        print(os.path.join(MEDIA, copy))


main()
