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
    "head": [(0,.28,.28,.57),(.04,.5,.47,.43),(.16,.73,.72,.23),
             (.29,.86,.88,.11),(.39,.9,.96,.04),(.52,.93,1,.01),
             (.67,.96,1.02,-.02),(.82,.87,.91,-.05),(.95,.51,.58,-.06),(1,.22,.26,-.06)],
    "cap": [(.53,.98,1.05,-.01),(.55,1.04,1.1,-.01),(.61,1.05,1.11,-.01),
            (.81,1.02,1.06),(.94,.8,.83),(1.02,.46,.45),(1.04,.11,.12)],
    "neck": [(-.22,1.46),(.09,1.26),(.52,.9),(.9,.92),(1.16,.84)],
    "chest": [(-.05,.52,.64),(.04,.73,.85),(.26,.85,.98),(.52,.98,1.12,.05),
              (.69,1.06,1.15,.04),(.83,1.08,1),(.94,.89,.79),(1.04,.43,.54)],
    "abdomen": [(-.12,.79),(.12,1.04),(.48,.98),(.73,1.07),(1.1,1.02)],
    "pelvis": [(-.08,.45,.53,-.17),(.06,.85,.92,-.14),(.3,1.03,1.04,-.08),
               (.62,1,.96),(.89,.9,.84),(1.06,.66,.68)],
    "clavicle": [(-.12,.91),(.2,1.16),(.62,1.21),(.88,1.25),(1.13,.81)],
    "upper_arm": [(-.09,.65),(.015,1.19),(.15,1.24),(.34,1.02),(.56,1.06),(.8,.83),(.97,.75),(1.04,.55)],
    "forearm": [(-.03,.72),(.11,1.04),(.29,1.12),(.53,.91),(.83,.66),(1.05,.61)],
    "hand": [(-.08,.49,.63),(.14,.77,.96),(.39,1.06,1.03),(.68,1.04,.92),(.94,.76,.64),(1,.34,.4)],
    "thigh": [(-.135,.44),(-.065,.91),(.08,1.12),(.31,1.04),(.56,.9),(.84,.69),(.97,.69),(1.04,.48)],
    "shank": [(-.055,.65),(.03,.93),(.13,.9),(.3,1.02),(.43,.91),(.69,.62),(.88,.54),(1.04,.62)],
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
    if name == "cap":
        # Thin curved visor. The underside follows the crown across the temples.
        start = len(verts)
        steps = 14
        for i in range(steps + 1):
            x = 2*i/steps - 1
            h = .58 - .066*x*x
            for z, dy in [(.54,0),(1.67-.48*x*x,-.043),(1.67-.48*x*x,-.072),(.54,-.029)]:
                verts.append((.87*x, -z, h+dy))
            if i:
                for j in range(4):
                    a = start + 4*i + j
                    b = start + 4*i + (j+1)%4
                    faces.append((a-4,b-4,b,a))
        faces.extend([tuple(reversed(range(start,start+4))),tuple(range(len(verts)-4,len(verts)))])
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
                          export_format="GLB", use_active_scene=True, export_apply=True, export_materials="NONE",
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
        obj.color = (1,.32,.07,1) if orange else ((.23,.32,.46,1) if part["shape"] in ("cap","foot") else (.78,.84,.92,1))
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
