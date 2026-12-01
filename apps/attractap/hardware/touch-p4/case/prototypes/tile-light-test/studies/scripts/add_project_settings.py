"""Give an unsliced plate (make_plate4.py) the Bambu Studio project settings for three filaments, so the CLI slices
it with the H2S, the lighttest process and Bambu ABS in filaments 1 black, 2 white and 3 transparent. The settings
start from the sliced plate 3 project (two filaments) and copy filament 2 to filament 3.
    python3 add_project_settings.py <print/h2s-plate3-E2-E2D.3mf> <plate.3mf>
Without the Application tag and the filament colours the CLI ignores the per-part filaments and prints all in one.
"""
import json, sys, zipfile, shutil
base, plate = sys.argv[1], sys.argv[2]
d = json.loads(zipfile.ZipFile(base).read("Metadata/project_settings.config"))
for k, v in list(d.items()):
    if not isinstance(v, list): continue
    if len(v) == 2 and k != "start_end_points": d[k] = v + [v[1]]                      # per filament
    elif len(v) == 6 and not k.startswith("machine_max_"): d[k] = v + v[3:6]           # per filament x variant
d["filament_self_index"] = ["1", "1", "1", "2", "2", "2", "3", "3", "3"]
d["filament_colour"] = ["#161616", "#FFFFFF", "#FFFFFF00"]
d["filament_map"] = ["1", "1", "1"]
d["inherits_group"] = ["0.20mm @BBL H2S lighttest"] + ["Bambu ABS @BBL H2S"] * 3 + ["Bambu Lab H2S 0.4 nozzle"]
d["different_settings_to_system"] = [""] * 5
d["flush_volumes_matrix"] = [str(x) for x in (0, 900, 900, 90, 0, 400, 90, 250, 0)]   # row from, column to: B W T
d["brim_type"] = "no_brim"; d["curr_bed_type"] = "High Temp Plate"
tmp = plate + ".tmp"
with zipfile.ZipFile(plate) as zi, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zo:
    for it in zi.infolist():
        if it.filename == "Metadata/project_settings.config": continue
        b = zi.read(it)
        if it.filename == "3D/3dmodel.model" and b"Application" not in b:
            b = b.replace(b' <metadata name="BambuStudio:3mfVersion">', b' <metadata name="Application">BambuStudio-02.09.02.62</metadata>\n <metadata name="BambuStudio:3mfVersion">', 1)
        zo.writestr(it, b)
    zo.writestr("Metadata/project_settings.config", json.dumps(d, indent=4))
shutil.move(tmp, plate)
print("ok", plate)
