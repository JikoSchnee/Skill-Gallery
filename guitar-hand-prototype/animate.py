"""Build and render the left-hand close-up inside Blender, with no external assets."""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

SCALE = 0.648
FPS = 30
LEAD = 0.30
TAIL = 0.30
DIGITS = {
    "Index": ((0.000, -0.047, 0.047), (0.041, 0.025, 0.020), 0.0081),
    "Middle": ((0.021, -0.049, 0.050), (0.045, 0.029, 0.021), 0.0086),
    "Ring": ((0.041, -0.051, 0.047), (0.043, 0.028, 0.020), 0.0080),
    "Little": ((0.059, -0.054, 0.040), (0.033, 0.022, 0.017), 0.0070),
}
DIGIT_NAMES = tuple(DIGITS)
WRIST = Vector((0.067, -0.112, 0.009))
PALM = Vector((0.026, -0.058, 0.038))
THUMB = tuple(Vector(pt) for pt in (
    (0.010, -0.077, 0.023), (-0.015, -0.047, 0.010),
    (-0.030, -0.032, -0.011), (-0.031, -0.012, -0.017),
))


def fret_x(fret):
    return SCALE * (1 - 2 ** (-fret / 12))


def string_y(string, x):
    return (string - 3.5) * (0.00725 + 0.0045 * x)


def contact(note):
    wire = fret_x(note["fret"])
    bay = wire - fret_x(note["fret"] - 1)
    x = wire - min(0.006, 0.32 * bay)
    return Vector((x, string_y(note["string"], x), 0.0058))


def rest_points(base, lengths):
    points = [Vector(base)]
    for length in lengths:
        points.append(points[-1] + Vector((0, length, 0)))
    return points


def curl_finger(base, target, lengths):
    """Solve a three-link finger with the distal joint following the middle joint."""
    first, middle, tip = lengths
    delta = target - base
    direction = delta.normalized()
    pole = Vector((-0.08, -0.08, 1))
    pole = (pole - pole.dot(direction) * direction).normalized()
    # Flex the distal joint more when the fingertip approaches its knuckle.
    curl = math.radians(max(15, min(75, (1 - delta.length / sum(lengths)) * 175)))
    combined = math.hypot(middle + tip * math.cos(curl), tip * math.sin(curl))
    span = min(delta.length, first + combined - 0.00001)
    shoulder_angle = math.acos(max(-1, min(1, (span**2 + first**2 - combined**2) / (2 * span * first))))
    joint = base + first * (math.cos(shoulder_angle) * direction + math.sin(shoulder_angle) * pole)
    endpoint = base + direction * span
    distal = (endpoint - joint).normalized()
    side = pole - pole.dot(distal) * distal
    side.normalize()
    bend = math.atan2(tip * math.sin(curl), middle + tip * math.cos(curl))
    middle_end = joint + middle * (math.cos(bend) * distal + math.sin(bend) * side)
    return base, joint, middle_end, endpoint


def ease(factor):
    factor = max(0.0, min(1.0, factor))
    return factor * factor * (3.0 - 2.0 * factor)


def finger_weight(note, t, press):
    start = note["start"]
    end = note["end"]
    if t < start:
        return ease((t - start + press) / press)
    if t <= end - 0.033:
        return 1.0
    return 1 - ease((t - end + 0.033) / 0.033)


def hand_pose(notes, t):
    """Return the wrist's longitudinal position and each finger's four joint points."""
    previous = next((note for note in reversed(notes) if note["start"] <= t), None)
    following = next((note for note in notes if note["start"] > t), None)
    low = previous or following
    position = low["position"]
    x = fret_x(position) - 0.008
    # Narrower fret spacing high on the neck brings the palm and fingers closer together.
    spread = max(0.6, 2 ** (-(position - 2) / 18))
    remaining = following["start"] - t if following else math.inf
    shifting = following and previous and following["position"] != previous["position"]
    switch_time = max(previous["end"] - 0.075, following["start"] - 0.31) if shifting else math.inf
    amount = ease((t - switch_time) / (following["start"] - switch_time)) if t > switch_time else 0
    if amount:
        x = (1 - amount) * x + amount * (fret_x(following["position"]) - 0.008)
        spread = (1 - amount) * spread + amount * max(0.6, 2 ** (-(following["position"] - 2) / 18))
    lift = math.sin(math.pi * amount) * 0.009
    def lateral(note):
        return max(0, note["string"] - 3) * 0.007

    y = lateral(low)
    if previous and following and remaining < 0.12:
        y += (lateral(following) - y) * ease(1 - remaining / 0.12)
    translation = Vector((x, y, lift))

    posed = {}
    for finger, (name, (origin, lengths, _)) in enumerate(DIGITS.items(), 1):
        base = Vector((origin[0] * spread, origin[1], origin[2])) + translation
        if name == "Little":
            base.y += 0.006  # The palm rounds in toward the little finger.
        float_fret = position + finger - 1
        resting_x = fret_x(float_fret) - 0.007
        if amount:
            resting_x = (1 - amount) * resting_x + amount * (fret_x(following["position"] + finger - 1) - 0.007)
        target = Vector((resting_x, -0.006 - finger * 0.002, 0.024 + lift))
        if previous and previous["finger"] == finger and t < previous["end"]:
            weight = finger_weight(previous, t, 0.09)
            if amount:
                weight *= 1 - ease(amount * 1.9)
            target = target.lerp(contact(previous), weight)
        if following and following["finger"] == finger and remaining < 0.10:
            target = target.lerp(contact(following), finger_weight(following, t, 0.10))
        posed[name] = curl_finger(base, target, lengths)
    return translation, posed


def material(name, color, roughness=0.45, metallic=0.0):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return result


def mesh(name, vertices, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def box(name, center, dimensions, mat, radius=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if radius:
        bevel = obj.modifiers.new("Rounded edges", "BEVEL")
        bevel.width = radius
        bevel.segments = 3
        obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    return obj


def link_to_bone(obj, rig, bone):
    obj.parent = rig
    group = obj.vertex_groups.new(name=bone)
    group.add(list(range(len(obj.data.vertices))), 1, "REPLACE")
    obj.modifiers.new("Left hand armature", "ARMATURE").object = rig


def ellipsoid(name, center, dimensions, mat, rig=None, bone=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.scale = Vector(dimensions) * 0.5
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    if rig:
        link_to_bone(obj, rig, bone)
    return obj


def line(name, start, end, radius, mat):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    spline = curve.splines.new("POLY")
    spline.points.add(1)
    for point, coord in zip(spline.points, (start, end)):
        point.co = (*coord, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def make_guitar(mats):
    end = fret_x(24) + 0.026
    for name, z, height, width, mat in (
        ("Maple neck", -0.018, 0.030, 0.061, mats["wood"]),
        ("Rosewood fingerboard", -0.001, 0.011, 0.060, mats["board"]),
    ):
        box(name, (end / 2, 0, z), (end + 0.026, width, height), mat, 0.004)
    box("Bone nut", (0, 0, 0.004), (0.006, 0.060, 0.008), mats["nut"], 0.001)
    box("Headstock", (-0.058, 0, -0.019), (0.105, 0.074, 0.018), mats["wood"], 0.009)
    box("Body shoulder", (end + 0.069, 0, -0.022), (0.160, 0.186, 0.040), mats["board"], 0.016)
    for fret in range(1, 25):
        x = fret_x(fret)
        box(f"Fret {fret:02}", (x, 0, 0.005), (0.0020, 0.058, 0.0022), mats["steel"], 0.0009)
        if fret in (3, 5, 7, 9, 12, 15, 17, 19, 21, 24):
            ys = (-0.012, 0.012) if fret in (12, 24) else (0,)
            for y in ys:
                ellipsoid("Pearl inlay", ((x + fret_x(fret - 1)) / 2, y, 0.0046),
                          (0.006, 0.006, 0.0010), mats["nut"])
    for string in range(1, 7):
        line(f"String {string}", (-0.075, string_y(string, 0), 0.008),
             (end + 0.05, string_y(string, end + 0.05), 0.008),
             0.00017 + string * 0.000045, mats["steel"])


def build_armature(skin):
    rest = {"Wrist": (WRIST, PALM), "Palm": (PALM, Vector((0.025, -0.035, 0.045)))}
    parents = {"Palm": "Wrist"}
    chains = {}
    for digit, (origin, lengths, radius) in DIGITS.items():
        points = rest_points(origin, lengths)
        chains[digit] = (points, radius)
    chains["Thumb"] = (THUMB, 0.009)
    data = bpy.data.armatures.new("Left hand skeleton")
    rig = bpy.data.objects.new("Left hand", data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.show_in_front = True
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (points, _) in chains.items():
        for i in range(3):
            key = f"{name}.{i + 1}"
            rest[key] = points[i:i + 2]
            parents[key] = "Palm" if i == 0 else f"{name}.{i}"
    for name, (head, tail) in rest.items():
        bone = data.edit_bones.new(name)
        bone.head = head
        bone.tail = tail
        if name in parents:
            bone.parent = data.edit_bones[parents[name]]
        bone.use_local_location = False
    bpy.ops.object.mode_set(mode="OBJECT")
    for bone in rig.pose.bones:
        bone.rotation_mode = "QUATERNION"
    palm = ellipsoid("Palm", (0.027, -0.063, 0.035), (0.084, 0.072, 0.038), skin)
    pad = ellipsoid("Thenar pad", (0.000, -0.072, 0.026), (0.034, 0.040, 0.027), skin)
    wrist = ellipsoid("Wrist", (0.048, -0.090, 0.026), (0.051, 0.064, 0.034), skin)
    forearm_center = Vector((0.071, -0.131, 0.019))
    forearm = ellipsoid("Forearm", forearm_center, (0.045, 0.117, 0.036), skin)
    tilt = Matrix.Rotation(math.radians(30), 3, "Z")
    for vertex in forearm.data.vertices:
        vertex.co = forearm_center + tilt @ (vertex.co - forearm_center)
    bpy.ops.object.select_all(action="DESELECT")
    for piece in (palm, pad, wrist, forearm):
        piece.select_set(True)
    bpy.context.view_layer.objects.active = palm
    bpy.ops.object.join()
    palm.name = "Palm, wrist and forearm skin"
    palm.data.remesh_voxel_size = 0.0015
    bpy.ops.object.voxel_remesh()
    smooth = palm.modifiers.new("Smooth the palm and wrist", "SMOOTH")
    smooth.factor = 1
    smooth.iterations = 14
    for face in palm.data.polygons:
        face.use_smooth = True
    link_to_bone(palm, rig, "Palm")
    for name, (points, radius) in chains.items():
        digit_skin(name, points, radius, skin, rig)
    return rig, rest


def digit_skin(name, points, radius, mat, rig):
    vertices, faces, weights = [], [], []
    sides = 14
    for segment, (head, tail) in enumerate(zip(points, points[1:])):
        axis = (tail - head).normalized()
        tangent = axis.cross(Vector((0, 0, 1))).normalized()
        normal = tangent.cross(axis)
        fractions = (0.0, 0.19, 0.44, 0.68, 0.85, 0.94, 1) if segment == 2 else (0.0, 0.15, 0.50, 0.85)
        for fraction in fractions:
            r = radius * (1 - 0.126 * (segment + fraction))
            if segment == 2 and fraction > 0.68:
                r *= math.sqrt(max(0.001, 1 - ((fraction - 0.68) / 0.32)**2))
            center = head.lerp(tail, fraction)
            influence = {}
            if fraction < 0.20 and segment > 0:
                influence[segment - 1] = 0.5 * (1 - fraction / 0.20)
            if fraction > 0.8 and segment < 2:
                influence[segment + 1] = 0.5 * ((fraction - 0.8) / 0.20)
            influence[segment] = 1 - sum(influence.values())
            for i in range(sides):
                angle = math.tau * i / sides
                vertices.append(center + tangent * (r * math.cos(angle)) + normal * (r * math.sin(angle)))
                weights.append(influence)
    for ring in range(len(vertices) // sides - 1):
        for i in range(sides):
            a = ring * sides + i
            b = ring * sides + (i + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(reversed(range(sides))))
    faces.append(tuple(range(len(vertices) - sides, len(vertices))))
    obj = mesh(f"{name} skin", vertices, faces, mat)
    obj.parent = rig
    groups = [obj.vertex_groups.new(name=f"{name}.{segment}") for segment in range(1, 4)]
    for vertex, influence in enumerate(weights):
        for segment, weight in influence.items():
            groups[segment].add([vertex], weight, "REPLACE")
    deform = obj.modifiers.new("Finger joint deformation", "ARMATURE")
    deform.object = rig
    deform.use_deform_preserve_volume = True
    for face in obj.data.polygons:
        face.use_smooth = True


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def compose(scene, notes, mats):
    all_frets = [note["fret"] for note in notes if note["fret"]]
    left = fret_x(min(all_frets)) - 0.060
    right = fret_x(max(all_frets)) + 0.10
    center = -(left + right) / 2
    bpy.ops.object.camera_add(location=(center - 0.028, -0.48, 0.76))
    camera = bpy.context.object
    camera.name = "Fretting hand close-up"
    aim(camera, (center, -0.038, 0.004))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = max(0.395, (right - left) * 1.13)
    scene.camera = camera
    for name, pos, power, size, color in (
        ("Warm key", (0.08, -0.26, 0.43), 17, 0.46, (1, 0.85, 0.71)),
        ("Cool softbox", (-0.29, 0.25, 0.24), 10, 0.33, (0.66, 0.83, 1)),
        ("Edge light", (-0.58, -0.03, 0.32), 13, 0.28, (1, 0.91, 0.80)),
    ):
        bpy.ops.object.light_add(type="AREA", location=pos)
        obj = bpy.context.object
        obj.name = name
        obj.data.energy = power
        obj.data.shape = "DISK"
        obj.data.size = size
        obj.data.color = color
        aim(obj, (center, -0.02, 0.0))
    box("Studio backdrop", (0.24, 0, -0.075), (3, 3, 0.040), mats["backdrop"])
    return camera


def captions(camera, timeline):
    ink = bpy.data.materials.new("Caption ink")
    ink.use_nodes = True
    nodes = ink.node_tree.nodes
    nodes.clear()
    emission = nodes.new("ShaderNodeEmission")
    emission.inputs[0].default_value = (0.006, 0.019, 0.027, 1)
    ink.node_tree.links.new(emission.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs[0])
    width = camera.data.ortho_scale

    def caption(body, align, x, y, size):
        font = bpy.data.curves.new(body, "FONT")
        font.body = body
        font.align_x = align
        font.size = width * size
        font.space_character = 1.06
        font.materials.append(ink)
        obj = bpy.data.objects.new(body, font)
        bpy.context.collection.objects.link(obj)
        obj.parent = camera
        obj.location = (width * x, width * y, -0.12)
        return obj

    caption(timeline["title"] or "Fretting Hand", "LEFT", -0.449, 0.207, 0.032)
    caption(f"{timeline['bpm']:g} BPM", "LEFT", -0.448, 0.177, 0.015)
    sounds = timeline["notes"]
    intervals = []
    cursor = 0.0
    for note in sounds:
        if note["start"] - cursor > 1e-7:
            intervals.append((cursor, note["start"], "REST"))
        if note["fret"]:
            label = (f"STRING {note['string']}  /  FRET {note['fret']}  /  "
                     f"{DIGIT_NAMES[note['finger'] - 1].upper()}")
        else:
            label = f"OPEN STRING {note['string']}"
        intervals.append((note["start"], note["end"], label))
        cursor = note["end"]
    if timeline["duration"] - cursor > 1e-7:
        intervals.append((cursor, timeline["duration"], "REST"))
    for start, end, label in intervals:
        obj = caption(label, "RIGHT", 0.449, 0.208, 0.019)
        first = math.ceil((start + LEAD) * FPS - 1e-7) + 1
        last = math.ceil((end + LEAD) * FPS - 1e-7)
        if last < first:
            bpy.data.objects.remove(obj, do_unlink=True)
            continue
        # Keyframe visibility as a step so exactly one cue appears during each interval.
        for frame, hidden in ((first - 1, True), (first, False), (last, False), (last + 1, True)):
            for property_name in ("hide_render", "hide_viewport"):
                setattr(obj, property_name, hidden)
                obj.keyframe_insert(property_name, frame=frame)



def animate(rig, rest, notes, scene):
    fretted = [note for note in notes if note["fret"]]
    data = rig.data.bones
    prior_rotation = {}
    for frame in range(1, scene.frame_end + 1):
        t = (frame - 1) / FPS - LEAD
        translation, digits = hand_pose(fretted, t)
        digits["Thumb"] = [point + translation for point in THUMB]
        targets = {}
        for name, (bind_head, bind_tail) in rest.items():
            head, tail = bind_head + translation, bind_tail + translation
            if "." in name:
                digit, segment = name.split(".")
                index = int(segment) - 1
                head, tail = digits[digit][index:index + 2]
            rotation = (bind_tail - bind_head).rotation_difference(tail - head)
            target = (rotation.to_matrix() @ data[name].matrix_local.to_3x3()).to_4x4()
            target.translation = head
            targets[name] = target
            bone = rig.pose.bones[name]
            parent_params = {}
            if bone.parent:
                parent_name = bone.parent.name
                parent_params = {"parent_matrix": targets[parent_name],
                                 "parent_matrix_local": data[parent_name].matrix_local}
            local = data[name].convert_local_to_pose(target, data[name].matrix_local,
                                                    invert=True, **parent_params)
            position, quat, _ = local.decompose()
            if name in prior_rotation and quat.dot(prior_rotation[name]) < 0:
                quat.negate()
            prior_rotation[name] = quat.copy()
            bone.location = position
            bone.rotation_quaternion = quat
            bone.keyframe_insert("location", frame=frame, group=name)
            bone.keyframe_insert("rotation_quaternion", frame=frame, group=name)

    report = []
    for note in fretted:
        frame = math.ceil((note["start"] + LEAD) * FPS - 1e-7) + 1
        scene.frame_set(frame)
        tip = rig.pose.bones[f'{DIGIT_NAMES[note["finger"] - 1]}.3'].tail
        error = (tip - contact(note)).length
        report.append({"bar": note["bar"], "string": note["string"], "fret": note["fret"],
                       "finger": note["finger"], "frame": frame, "errorMm": round(error * 1000, 3)})
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("timeline", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    timeline = json.loads(args.timeline.read_text())
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = 8 if args.preview else 16
    scene.render.resolution_x, scene.render.resolution_y = (960, 540) if args.preview else (1920, 1080)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.fps = FPS
    scene.frame_end = math.ceil((timeline["duration"] + LEAD + TAIL) * FPS - 1e-7)
    scene.world = bpy.data.worlds.new("Studio environment")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get("Background").inputs[0].default_value = (0.29, 0.32, 0.38, 1)
    scene.world.node_tree.nodes.get("Background").inputs[1].default_value = 0.35
    mats = {
        "wood": material("Honey maple", (0.35, 0.17, 0.066), 0.39),
        "board": material("Smoked rosewood", (0.065, 0.031, 0.018), 0.51),
        "steel": material("Brushed nickel", (0.54, 0.60, 0.66), 0.28, 0.78),
        "nut": material("Ivory inlay", (0.79, 0.73, 0.57), 0.33),
        "skin": material("Matte terracotta", (0.50, 0.24, 0.15), 0.54),
        "backdrop": material("Midnight studio", (0.012, 0.025, 0.038), 0.68),
    }
    make_guitar(mats)
    rig, rest = build_armature(mats["skin"])
    # The front-facing camera sees a right-handed guitar's headstock on screen right.
    # Reflect the construction coordinates so the dorsal side shows a left hand.
    assembly = bpy.data.objects.new("Guitar and left hand", None)
    bpy.context.collection.objects.link(assembly)
    for obj in list(scene.objects):
        if obj != assembly and not obj.parent:
            obj.parent = assembly
    assembly.scale.x = -1
    camera = compose(scene, timeline["notes"], mats)
    captions(camera, timeline)
    report = animate(rig, rest, timeline["notes"], scene)
    (args.output / "contacts.json").write_text(json.dumps(report, indent=2) + "\n")
    if any(entry["errorMm"] > 3 for entry in report):
        raise RuntimeError(f"Unreachable fretting target: {max(report, key=lambda item: item['errorMm'])}")
    scene.frame_set(1)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                area.spaces.active.region_3d.view_perspective = "CAMERA"
    scene.render.filepath = "//frames/frame-"
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output / "scene.blend"))
    if args.preview:
        for frame in (10, 82, 154, 226):
            if frame <= scene.frame_end:
                scene.frame_set(frame)
                scene.render.filepath = str(args.output / f"preview-{frame:04}.png")
                bpy.ops.render.render(write_still=True)
    else:
        bpy.ops.render.render(animation=True)


if __name__ == "__main__":
    main()
