"""Blender 5: build the motion viewer meshes and a two-athlete editing scene."""
import bpy
import json
from pathlib import Path
from math import cos, sin, tau, copysign
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
samples = json.loads((HERE / "poses.generated.json").read_text())
scene = bpy.context.scene
if bpy.data.filepath or set(scene.objects.keys()) - {"Camera", "Light", "Cube"}:
    raise RuntimeError("Start from a fresh General scene")
for obj in list(scene.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

# Axial position, half width, half depth, anterior offset. Unit axes match rig.ts.
profiles = {
    "head": [(0,.28,.34,.35),(.055,.58,.65,.29),(.22,.84,.86,.16),
             (.38,.97,.98,.05),(.51,1,1.02,.02),(.63,1,1.04,-.02),
             (.79,.92,.96,-.06),(.93,.66,.68,-.07),(1,.32,.34,-.07)],
    "neck": [(-.1,.88),(.1,1.08),(.52,.84),(.9,.84),(1.14,.72)],
    "chest": [(-.05,.52,.64),(.04,.73,.85),(.26,.85,.98),(.52,.98,1.12,.05),
              (.69,1.06,1.15,.04),(.83,1.08,1),(.94,.89,.79),(1.04,.43,.54)],
    "abdomen": [(-.12,.79),(.12,1.04),(.48,.98),(.73,1.07),(1.1,1.02)],
    "pelvis": [(-.08,.45,.53,-.17),(.06,.85,.92,-.14),(.3,1.03,1.04,-.08),
               (.62,1,.96),(.89,.9,.84),(1.06,.66,.68)],
    "clavicle": [(-.06,.72),(.22,1.1),(.67,1.32),(.92,1.25),(1.09,.67)],
    "upper_arm": [(-.09,.65),(.02,1.15),(.18,1.2),(.37,1),(.55,1.06),(.83,.81),(1.04,.66)],
    "forearm": [(-.03,.72),(.11,1.04),(.29,1.12),(.53,.91),(.83,.66),(1.05,.61)],
    "hand": [(-.08,.49,.63),(.14,.77,.96),(.39,1.06,1.03),(.68,1.04,.92),(.94,.76,.64),(1,.34,.4)],
    "thigh": [(-.08,.68),(.05,1.06),(.28,1.08),(.55,.93),(.81,.72),(1.02,.6)],
    "shank": [(-.04,.78),(.09,.9),(.27,1.04),(.43,.94),(.69,.61),(.88,.53),(1.04,.57)],
    "foot": [(0,.54,.92,.34),(.07,.86,1.38,.52),(.22,.94,1.56,.64),
             (.41,.86,1.25,.34),(.63,1.09,.95,.01),(.85,1.04,.75,-.16),
             (.97,.8,.58,-.11),(1,.4,.38,-.02)],
    "bat": [(0,.019),(.002,.022),(.017,.022),(.021,.013),(.045,.012),
            (.28,.012),(.48,.017),(.7,.029),(.81,.033),(.98,.033),(.999,.032),(1,.029)]
}


def surface(name, rings):
    verts, faces = [], []
    n = 16
    power = {"foot": .63, "hand": .78, "chest": .85, "head": .9}.get(name, 1)
    def rounded(v):
        return copysign(abs(v)**power, v)
    for i, ring in enumerate(rings):
        h, w, *rest = ring
        d = rest[0] if rest else w
        offset = rest[1] if len(rest) > 1 else 0
        for j in range(n):
            a = tau*j/n
            verts.append((w*rounded(cos(a)), -offset-d*rounded(sin(a)), h))
            if i:
                k, l = i*n+j, i*n+(j+1)%n
                faces.append((k-n, k, l, l-n))
    faces.extend([tuple(range(n)), tuple(reversed(range(len(verts)-n, len(verts))))])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    return mesh


sources = {}
for name, rings in profiles.items():
    obj = bpy.data.objects.new(name, surface(name, rings))
    scene.collection.objects.link(obj)
    for face in obj.data.polygons:
        face.use_smooth = True
    mod = obj.modifiers.new("Contour", "SUBSURF")
    mod.levels = mod.render_levels = 1
    sources[name] = obj

bpy.ops.export_scene.gltf(filepath=str(HERE.parents[1] / "public/models/mannequin.glb"),
                          export_format="GLB", export_apply=True, export_materials="NONE",
                          export_animations=False, export_yup=True)
bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16)
sources["joint"] = bpy.context.object
for face in sources["joint"].data.polygons:
    face.use_smooth = True

# Linked control cages remain editable in both poses. Convert y-up to Blender z-up.
basis = Matrix(((1,0,0),(0,0,-1),(0,1,0)))
scene.render.fps = 100
scene.frame_start, scene.frame_end = 1, 61
scene.timeline_markers.new("Release / Impact", frame=41)
for sample in samples:
    pitch = sample["motionType"] == "pitch"
    collection = bpy.data.collections.new("Pitch" if pitch else "Swing")
    scene.collection.children.link(collection)
    center = sample["frames"][40][0]["origin"]
    shift = Vector(((-1.15 if pitch else 1.15)-center[0], center[2], 0))
    for i, part in enumerate(sample["parts"]):
        key = part["key"]
        obj = sources[part["shape"]].copy()
        obj.name = collection.name + "." + key
        collection.objects.link(obj)
        obj.rotation_mode = "QUATERNION"
        orange = key == "bat" or (pitch and key.endswith("_R") and key.split("_")[0] in ("upper", "forearm", "hand"))
        obj.color = (1,.32,.07,1) if orange else ((.23,.32,.46,1) if part["shape"] in ("joint","pelvis","neck","foot","abdomen","clavicle") else (.78,.84,.92,1))
        for f, poses in enumerate(sample["frames"], 1):
            p = poses[i]
            if not p["visible"]:
                continue
            obj.location = basis @ Vector(p["origin"]) + shift
            axes = Matrix((p["x"], p["y"], p["z"])).transposed()
            q = (basis @ axes @ basis.transposed()).to_quaternion()
            q.make_compatible(obj.rotation_quaternion)
            obj.rotation_quaternion = q
            x, y, z = p["scale"]
            obj.scale = (x,z,y)
            for prop in ("location","rotation_quaternion","scale"):
                obj.keyframe_insert(data_path=prop, frame=f)
for obj in sources.values():
    bpy.data.objects.remove(obj, do_unlink=True)
scene.frame_set(32)
if bpy.context.area and bpy.context.area.type == "CONSOLE":
    bpy.context.area.type = "VIEW_3D"
for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        v = area.spaces.active
        v.shading.color_type = "OBJECT"
        v.shading.show_cavity = True
        v.overlay.show_overlays = False
        v.region_3d.view_rotation = Vector((.32,1,-.10)).to_track_quat("-Z","Y")
        v.region_3d.view_distance = 4.4
        v.region_3d.view_location = (-.24,0,.95)
bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "mannequin.blend"), compress=True)
