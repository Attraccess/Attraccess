"""Exports the files of the case's parts from the design: core, shell (plain and with the wordmark), antenna window, tap
tile, dock, display frame, desk stand, mock display and the whole assembly.

    python3 -I export_parts.py [design.sc] [output folder]

Run it after a change to the design, for example to `disp_gap`, `disp_t`, `lens_t` or the dock's magnet holder. The
mock board's files come from `mock_board.py`.

STEP files keep the parts where they are in the design. 3MF and STL files are laid on the print face with the centre of
mass over the origin: SolidCraft 0.45.0 ignores `lay_on_print_faces`, so each part is moved before its export. The
moves happen in a copy of the design in memory; the design file is not changed.
"""
import json, math, os, shutil, subprocess, sys, tempfile

CAD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLI = shutil.which("solidcraft-cli") or "/Applications/SolidCraft.app/Contents/MacOS/solidcraft-cli"
DESIGN = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(CAD, "attractap-touch-case.sc")
OUT = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else CAD
FINE = {"quality": "fine"}          # curved faces: fillets, wordmark, light pills


def cli(*args):
    subprocess.run([CLI, *args], check=True, stdout=subprocess.DEVNULL)


def export(name, bodies, **options):
    return {"command": "file.export", "params": {"path": os.path.join(OUT, name), "bodies": bodies, **options}}


def move(bodies, name, **how):
    return {"command": "solid.move", "params": {"bodies": bodies, "name": name, **how}}


def groups(design):
    """The exports as lists of commands. Each list runs on a fresh copy of the design."""
    body = {b["name"]: b for b in design["bodies"]}
    depth = next(p["value"] for p in design["params"] if p["name"] == "D")    # front of the shell
    wordmark = sorted((n for n in body if n.startswith("Wordmark inlay")), key=lambda n: (len(n), n))
    shell = ["Shell", "Shell stripe"]
    tile = ["Tile", "Tile clear", "Tile mask", "Tile top", "Tile inlay", "Tile keyhole"]
    # the antenna window stands in for part of a metal shell's top wall, so it overlaps the printed shell: not assembled
    assembly = [n for n in body if n not in ("Ethernet plug (ref)", "Antenna window") and "render prop" not in n
                and n not in wordmark]
    face_down = {"origin": [0, 0, 0], "axis": [1, 0, 0], "angle": "180 deg"}      # front face down: half a turn about X

    def centred(name):
        x, y, _ = body[name]["center_of_mass"]
        return [-x, -y, -body[name]["bbox"]["min"][2]]

    core_x, core_y, _ = body["Core"]["center_of_mass"]
    shell_y = (body["Shell"]["bbox"]["min"][1] + body["Shell"]["bbox"]["max"][1]) / 2
    window = body["Antenna window"]["bbox"]
    tile_y = (body["Tile"]["bbox"]["min"][1] + body["Tile"]["bbox"]["max"][1]) / 2
    tile_back = body["Tile"]["bbox"]["min"][2]
    # the stand is a wedge drawn in StandOuterSketch: its dock face at z 0 from y -117.19 to 45, its desk face from
    # (y -117.19, z 0) to (y -21.28, z -136.99). A turn about X by the desk face's angle lays that face flat.
    tilt = math.atan2(136.99, 117.19 - 21.28)
    _, stand_y, stand_z = body["Stand"]["center_of_mass"]
    stand_lay = [-body["Stand"]["center_of_mass"][0], -(stand_y * math.cos(tilt) - stand_z * math.sin(tilt)),
                 117.19 * math.sin(tilt)]
    # the shell with the wordmark: the letters are cut out of it and filled with the inlays
    logo = {"command": "solid.combine", "params": {"name": "ShellLogo", "target": "Shell", "tools": wordmark,
                                                   "operation": "cut", "keep_tools": True}}
    return [
        [export("attractap-core.step", ["Core"]), export("attractap-shell.step", shell),
         export("attractap-antenna-window.step", ["Antenna window"]),
         export("attractap-tile.step", tile), export("attractap-display-frame.step", ["Display frame"]),
         export("attractap-dock.step", ["Dock"]), export("attractap-stand.step", ["Stand"]),
         export("attractap-assembly.step", assembly)],
        [logo, export("attractap-shell-logo.step", shell + wordmark)],
        # the core lies on its front face, centred
        [move(["Core"], "CoreLay", translate=[0, 0, body["Core"]["bbox"]["max"][2]], **face_down),
         move(["Core"], "CoreCentre", translate=[-core_x, core_y, 0]),
         export("attractap-core.3mf", ["Core"], **FINE)],
        # the shell lies on its front face, walls up, its objects in place for the colours
        [move(shell, "ShellLay", translate=[0, 0, depth], **face_down),
         move(shell, "ShellCentre", translate=[0, shell_y, 0]),
         export("attractap-shell.3mf", shell, **FINE)],
        [logo, move(shell + wordmark, "ShellLay", translate=[0, 0, depth], **face_down),
         move(shell + wordmark, "ShellCentre", translate=[0, shell_y, 0]),
         export("attractap-shell-logo.3mf", shell + wordmark, **FINE)],
        # the antenna window lies on its outer face: a quarter turn about X takes it down (y to -z, z to y)
        [move(["Antenna window"], "WindowLay", origin=[0, 0, 0], axis=[1, 0, 0], angle="-90 deg",
              translate=[-(window["min"][0] + window["max"][0]) / 2, -(window["min"][2] + window["max"][2]) / 2,
                         window["max"][1]]),
         export("attractap-antenna-window.3mf", ["Antenna window"], **FINE)],
        # the tile lies on its flat back, black top up: printed face down, its white rim would overhang
        [move(tile, "TileLay", translate=[0, -tile_y, -tile_back]),
         export("attractap-tile.3mf", tile, **FINE)],
        # the dock lies on its back, as it is in the design
        [move(["Dock"], "DockCentre", translate=centred("Dock")), export("attractap-dock.3mf", ["Dock"], **FINE)],
        # the stand lies on its desk face
        [move(["Stand"], "StandLay", translate=stand_lay, origin=[0, 0, 0], axis=[1, 0, 0], angle=f"{math.degrees(tilt)} deg"),
         export("attractap-stand.3mf", ["Stand"], **FINE)],
        # the frame lies on its board side
        [move(["Display frame"], "FrameLay", translate=centred("Display frame")),
         export("attractap-display-frame.3mf", ["Display frame"], **FINE)],
        # mock display: lens and LCD module as one body, glass down
        [{"command": "solid.combine", "params": {"target": "Display lens (ref)", "tools": ["LCD module (ref)"], "operation": "join"}},
         {"command": "body.rename", "params": {"body": "Display lens (ref)", "name": "Mock display"}},
         move(["Mock display"], "MockDisplayLay", translate=[0, 0, "D - lens_recess"], **face_down),
         export("attractap-mock-display.step", ["Mock display"]), export("attractap-mock-display.3mf", ["Mock display"]),
         export("attractap-mock-display.stl", ["Mock display"])],
    ]


def main():
    with tempfile.TemporaryDirectory() as work:
        measured = os.path.join(work, "design.json")
        cli("eval", DESIGN, "--json-out", measured)
        design = json.load(open(measured, encoding="utf-8"))
        failed = [f["name"] for f in design["timeline"] if f.get("error")]
        if failed:
            sys.exit("features with errors, nothing exported: " + ", ".join(failed))
        for index, commands in enumerate(groups(design)):
            steps = os.path.join(work, f"export-{index}.json")
            json.dump({"commands": commands}, open(steps, "w", encoding="utf-8"))
            cli("run", steps, "--in", DESIGN, "--quiet")
            for command in commands:
                if command["command"] == "file.export":
                    path = command["params"]["path"]
                    print(f"{os.path.getsize(path):>9}  {os.path.relpath(path, OUT)}")
    # record the sources these files were made from (scripts/check-generated.mjs, run before each commit)
    repo = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), *[".."] * 7))
    subprocess.run(["node", os.path.join(repo, "scripts", "check-generated.mjs"), "--stamp", "case-parts"], check=True)


if __name__ == "__main__":
    main()
