import trimesh
P = {"C": (65, 115), "D": (115, 115), "H": (65, 65), "G": (115, 65)}
ms = []
for k, (x, y) in P.items():
    m = trimesh.load(f"clear/{k}-insert-clear.stl"); m.apply_translation([x, y, 0]); ms.append(m)
trimesh.util.concatenate(ms).export("inserts-a1mini.stl"); print("ok")
