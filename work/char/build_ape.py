"""Build a rigged ape character that the Ape Synth engine (bayc profile) can drive.

The Ape Synth repo ships no character: it expects a .blend rigged with the Advanced Skeleton /
Mixamo bone names, a Y-up armature (rotated 90 deg on X, centimetre units), a face mesh with
jawOpen/mouthClose/mouthFunnel/mouthPucker, and optional mouth/eyes meshes. This script authors
such a character from scratch so the engine can build the X-ray performance on it.

Coordinates inside the armature are the rig's own: centimetres, +Y up, +Z forward, +X his left.
"""
import bpy
import math
import os
import sys

OUT_BLEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ape.blend")

# the head is authored around the neck top and then scaled up: apes carry a big head
HEAD_PIVOT = (0.0, 169.0, 0.0)
HEAD_SCALE = 1.10


def scale_about(mb, pivot, k):
    mb.v = [(pivot[0] + (x - pivot[0]) * k, pivot[1] + (y - pivot[1]) * k,
             pivot[2] + (z - pivot[2]) * k) for x, y, z in mb.v]

# ------------------------------------------------------------------------------------------------
# skeleton: Advanced Skeleton / Mixamo names, Y-up, cm
# ------------------------------------------------------------------------------------------------
BONES = [
    ("Hips",       (0, 100.0, 0.0),   (0, 119.3, 0.0),   None),
    ("Spine",      (0, 119.3, 0.0),   (0, 130.1, 0.0),   "Hips"),
    ("Spine1",     (0, 130.1, 0.0),   (0, 141.0, 0.0),   "Spine"),
    ("Spine2",     (0, 141.0, 0.0),   (0, 152.0, 0.0),   "Spine1"),
    ("Neck",       (0, 152.0, 0.0),   (0, 169.04, 0.0),  "Spine2"),
    ("Head",       (0, 169.04, 0.0),  (0, 192.0, 0.0),   "Neck"),
    ("LeftShoulder",  (4.0, 151.0, 0.0),  (16.0, 149.0, 0.0),  "Spine2"),
    ("LeftArm",       (16.0, 149.0, 0.0), (40.0, 147.8, 0.0),  "LeftShoulder"),
    ("LeftForeArm",   (40.0, 147.8, 0.0), (58.0, 147.8, 0.0),  "LeftArm"),
    ("LeftHand",      (58.0, 147.8, 0.0), (71.0, 147.0, 0.0),  "LeftForeArm"),
    ("RightShoulder", (-4.0, 151.0, 0.0), (-16.0, 149.0, 0.0), "Spine2"),
    ("RightArm",      (-16.0, 149.0, 0.0), (-40.0, 147.8, 0.0), "RightShoulder"),
    ("RightForeArm",  (-40.0, 147.8, 0.0), (-58.0, 147.8, 0.0), "RightArm"),
    ("RightHand",     (-58.0, 147.8, 0.0), (-71.0, 147.0, 0.0), "RightForeArm"),
    ("LeftUpLeg",     (10.0, 101.0, 0.0), (10.0, 52.0, 0.0),   "Hips"),
    ("LeftLeg",       (10.0, 52.0, 0.0),  (10.0, 8.0, -1.0),   "LeftUpLeg"),
    ("LeftFoot",      (10.0, 8.0, -1.0),  (10.0, 4.0, 14.0),   "LeftLeg"),
    ("RightUpLeg",    (-10.0, 101.0, 0.0), (-10.0, 52.0, 0.0), "Hips"),
    ("RightLeg",      (-10.0, 52.0, 0.0),  (-10.0, 8.0, -1.0), "RightUpLeg"),
    ("RightFoot",     (-10.0, 8.0, -1.0),  (-10.0, 4.0, 14.0), "RightLeg"),
]


# ------------------------------------------------------------------------------------------------
# mesh building helpers
# ------------------------------------------------------------------------------------------------
class MB:
    """vertices, quad faces and per-vertex bone weights, one mesh at a time"""

    def __init__(self):
        self.v = []
        self.f = []
        self.g = {}          # bone name -> {vertex index: weight}
        self.parts = {}      # part name -> [vertex indices]

    def add(self, pts, w):
        i0 = len(self.v)
        self.v.extend(tuple(p) for p in pts)
        for k, ww in w.items():
            if ww <= 1e-4:
                continue
            d = self.g.setdefault(k, {})
            for j in range(len(pts)):
                d[i0 + j] = ww
        return i0

    def mark(self, part, i0, i1):
        self.parts.setdefault(part, []).extend(range(i0, i1))

    def cap(self, ring0, n, w, flip=False):
        cx = sum(self.v[ring0 + k][0] for k in range(n)) / n
        cy = sum(self.v[ring0 + k][1] for k in range(n)) / n
        cz = sum(self.v[ring0 + k][2] for k in range(n)) / n
        c = self.add([(cx, cy, cz)], w)
        for k in range(n):
            a, b = ring0 + k, ring0 + (k + 1) % n
            self.f.append((a, c, b) if flip else (a, b, c))

    def loft(self, rings, weights, cap0=True, cap1=True):
        idx = [self.add(r, w) for r, w in zip(rings, weights)]
        n = len(rings[0])
        for a, b in zip(idx, idx[1:]):
            for k in range(n):
                k2 = (k + 1) % n
                self.f.append((a + k, a + k2, b + k2, b + k))
        if cap0:
            self.cap(idx[0], n, weights[0], flip=True)
        if cap1:
            self.cap(idx[-1], n, weights[-1], flip=False)
        return idx


def ring_y(y, cz, rx, rz, n=18):
    return [(rx * math.cos(2 * math.pi * k / n), y, cz + rz * math.sin(2 * math.pi * k / n))
            for k in range(n)]


def ring_x(x, cy, cz, ry, rz, n=14):
    return [(x, cy + ry * math.cos(2 * math.pi * k / n), cz + rz * math.sin(2 * math.pi * k / n))
            for k in range(n)]


def ring_z(z, cx, cy, rx, ry, n=16):
    return [(cx + rx * math.cos(2 * math.pi * k / n), cy + ry * math.sin(2 * math.pi * k / n), z)
            for k in range(n)]


def sphere(center, radii, seg=24, rings=12):
    cx, cy, cz = center
    rx, ry, rz = radii
    verts, faces = [], []
    top = len(verts)
    verts.append((cx, cy + ry, cz))
    rows = []
    for i in range(1, rings):
        phi = math.pi * i / rings
        row = []
        for k in range(seg):
            th = 2 * math.pi * k / seg
            row.append(len(verts))
            verts.append((cx + rx * math.sin(phi) * math.cos(th),
                          cy + ry * math.cos(phi),
                          cz + rz * math.sin(phi) * math.sin(th)))
        rows.append(row)
    bot = len(verts)
    verts.append((cx, cy - ry, cz))
    for k in range(seg):
        faces.append((top, rows[0][(k + 1) % seg], rows[0][k]))
    for a, b in zip(rows, rows[1:]):
        for k in range(seg):
            k2 = (k + 1) % seg
            faces.append((a[k], a[k2], b[k2], b[k]))
    for k in range(seg):
        faces.append((bot, rows[-1][k], rows[-1][(k + 1) % seg]))
    return verts, faces


def ellipsoid_into(mb, center, radii, w, seg=20, rings=10, part=None):
    v, f = sphere(center, radii, seg, rings)
    i0 = mb.add(v, w)
    mb.f.extend(tuple(i + i0 for i in face) for face in f)
    if part:
        mb.mark(part, i0, len(mb.v))
    return i0


def mixw(*pairs):
    s = sum(w for _, w in pairs)
    return {k: w / s for k, w in pairs if w > 1e-4}


# ------------------------------------------------------------------------------------------------
# the body (fur), torso + neck + arms + legs + feet in one mesh
# ------------------------------------------------------------------------------------------------
def torso_weights(y):
    if y <= 103:
        return {"Hips": 1.0}
    if y < 119.3:
        t = (y - 103) / (119.3 - 103)
        return {"Hips": 1 - t, "Spine": t}
    if y < 130.1:
        t = (y - 119.3) / (130.1 - 119.3)
        return {"Spine": 1 - t, "Spine1": t}
    if y < 141.0:
        t = (y - 130.1) / (141.0 - 130.1)
        return {"Spine1": 1 - t, "Spine2": t}
    if y < 148.0:
        return {"Spine2": 1.0}
    t = min(1.0, (y - 148.0) / 6.0)
    return {"Spine2": 1 - 0.35 * t, "Neck": 0.35 * t}


def neck_weights(y):
    t = min(1.0, max(0.0, (y - 158.0) / 10.0))
    return mixw(("Neck", 1 - t), ("Head", t))


def arm_weights(x, side):
    ax = abs(x)
    s = side
    if ax <= 14:
        t = min(1.0, (ax - 6) / 8)
        return mixw((f"{s}Shoulder", 1 - t), (f"{s}Arm", t))
    if ax <= 34:
        return {f"{s}Arm": 1.0}
    if ax <= 44:
        t = (ax - 34) / 10
        return mixw((f"{s}Arm", 1 - t), (f"{s}ForeArm", t))
    if ax <= 55:
        return {f"{s}ForeArm": 1.0}
    if ax <= 61:
        t = (ax - 55) / 6
        return mixw((f"{s}ForeArm", 1 - t), (f"{s}Hand", t))
    return {f"{s}Hand": 1.0}


def leg_weights(y, side):
    s = side
    if y >= 92:
        t = min(1.0, (y - 92) / 12)
        return mixw((f"{s}UpLeg", 1 - 0.35 * t), ("Hips", 0.35 * t))
    if y >= 62:
        t = (92 - y) / 30
        return mixw((f"{s}UpLeg", 1 - t), (f"{s}Leg", t))
    if y >= 16:
        return {f"{s}Leg": 1.0}
    t = (16 - y) / 10
    return mixw((f"{s}Leg", 1 - t), (f"{s}Foot", t))


def build_body(mb):
    # torso, hips to shoulders (ring_y: y, centre z, half width, half depth)
    torso = [
        (96.0, -1.2, 14.6, 10.0), (99.0, -0.7, 15.8, 10.4), (102.0, -0.2, 16.0, 10.4),
        (105.0, 0.0, 15.4, 10.0), (108.0, 0.3, 14.8, 9.6), (111.0, 0.4, 14.3, 9.3),
        (114.0, 0.4, 14.0, 9.1), (117.0, 0.4, 14.0, 9.0), (120.0, 0.3, 14.2, 9.0),
        (123.0, 0.2, 14.6, 9.1), (126.0, 0.1, 15.1, 9.3), (130.0, 0.0, 16.0, 9.5),
        (134.0, 0.0, 17.6, 10.0), (138.0, 0.0, 19.2, 10.4), (142.0, 0.0, 20.6, 10.6),
        (146.0, 0.0, 21.0, 10.6), (149.0, 0.0, 19.8, 10.1), (151.5, 0.0, 16.8, 9.4),
        (153.5, 0.0, 11.5, 7.8), (155.0, 0.0, 8.0, 6.4),
    ]
    rings = [ring_y(y, cz, rx, rz, 20) for y, cz, rx, rz in torso]
    mb.loft(rings, [torso_weights(y) for y, *_ in torso])

    # neck: dense rings, the X-ray look measures him here (156-168 cm)
    neck = [(150.0, 0.4, 6.2), (152.0, 0.5, 5.9), (154.0, 0.6, 5.7), (156.0, 0.6, 5.5),
            (157.0, 0.6, 5.4), (158.0, 0.6, 5.35), (159.0, 0.6, 5.3), (160.0, 0.6, 5.25),
            (161.0, 0.65, 5.2), (162.0, 0.65, 5.2), (163.0, 0.7, 5.2), (164.0, 0.7, 5.25),
            (165.0, 0.75, 5.3), (166.0, 0.8, 5.4), (167.0, 0.9, 5.6), (168.0, 1.0, 5.9),
            (169.0, 1.2, 6.4)]
    nrings = [ring_y(y, cz, r, r * 0.92, 18) for y, cz, r in neck]
    mb.loft(nrings, [neck_weights(y) for y, *_ in neck])

    # arms, T-pose along X (the dance swings them from here)
    arms = [(6.0, 149.0, 0.0, 9.2), (10.0, 148.8, 0.0, 8.5), (16.0, 148.5, 0.0, 7.7),
            (22.0, 148.2, 0.0, 7.0), (28.0, 148.0, 0.0, 6.4), (34.0, 147.9, 0.0, 6.1),
            (40.0, 147.8, 0.0, 5.8), (46.0, 147.8, 0.0, 5.4), (52.0, 147.8, 0.0, 4.8),
            (56.0, 147.8, 0.0, 4.3), (58.5, 147.8, 0.0, 3.9), (60.0, 147.6, 0.0, 4.9),
            (63.0, 147.5, 0.0, 5.5), (66.0, 147.3, 0.0, 5.3), (69.0, 147.1, 0.0, 4.6),
            (71.0, 147.0, 0.0, 3.1)]
    for side, sgn in (("Left", 1.0), ("Right", -1.0)):
        rings = [ring_x(sgn * x, cy, cz, r, r * 1.05, 14) for x, cy, cz, r in arms]
        ws = [arm_weights(x, side) for x, *_ in arms]
        if sgn < 0:
            rings = [list(reversed(r)) for r in rings]
        mb.loft(rings, ws)

    # legs
    legs = [(106.0, 9.6, 0.0, 9.7), (100.0, 9.9, 0.0, 10.0), (92.0, 10.0, 0.0, 9.5),
            (82.0, 10.0, 0.0, 8.8), (72.0, 10.0, 0.0, 8.0), (62.0, 10.0, 0.0, 7.1),
            (55.0, 10.0, 0.2, 6.7), (52.0, 10.0, 0.4, 6.4), (48.0, 10.0, 0.8, 6.6),
            (42.0, 10.0, 1.0, 7.0), (36.0, 10.0, 0.8, 6.8), (28.0, 10.0, 0.3, 5.9),
            (20.0, 10.0, -0.2, 5.2), (14.0, 10.0, -0.6, 4.6), (10.0, 10.0, -0.9, 4.3),
            (8.0, 10.0, -1.0, 4.2)]
    for side, sgn in (("Left", 1.0), ("Right", -1.0)):
        rings = [ring_y(y, cz, r, r * 1.02, 16) for y, cx, cz, r in legs]
        rings = [[(sgn * p[0], p[1], p[2]) for p in r] for r in rings]
        ws = [leg_weights(y, side) for y, *_ in legs]
        if sgn < 0:
            rings = [list(reversed(r)) for r in rings]
        mb.loft(rings, ws)

        # foot
        foot = [(16.0, 3.2, 4.0, 2.4), (13.0, 3.6, 4.4, 3.0), (9.0, 3.9, 4.6, 3.8),
                (4.0, 4.0, 4.7, 4.3), (0.0, 4.1, 4.6, 4.4), (-3.0, 4.2, 4.3, 4.3),
                (-6.0, 4.4, 3.6, 3.6), (-7.5, 4.5, 2.6, 2.6)]
        frings = [ring_z(z, sgn * 10.0, cy, rx, ry, 16) for z, cy, rx, ry in foot]
        if sgn < 0:
            frings = [list(reversed(r)) for r in frings]
        mb.loft(frings, [{f"{side}Foot": 1.0} for _ in foot])


# ------------------------------------------------------------------------------------------------
# the head: skull + upper muzzle + ears (one island set), separate jaw island moved by jawOpen
# ------------------------------------------------------------------------------------------------
def build_head(mb):
    head_w = {"Head": 1.0}
    ellipsoid_into(mb, (0, 181.0, -0.6), (10.2, 10.9, 10.0), head_w, 24, 14, part="skull")

    # brow ridge, a low tube across the forehead so the profile reads as an ape
    brow = [ring_x(x, 186.0, 5.6, 2.2, 2.0, 10) for x in (-9.5, -7.0, -3.5, 0.0, 3.5, 7.0, 9.5)]
    mb.loft(brow, [head_w] * len(brow), cap0=True, cap1=True)

    # upper muzzle, out to the nose
    muz = [(1.0, 179.0, 8.8, 6.2), (5.0, 177.8, 8.1, 5.2), (9.0, 176.8, 7.0, 4.3),
           (12.0, 176.1, 5.7, 3.5), (14.5, 175.6, 3.9, 2.5), (16.0, 175.2, 2.2, 1.5)]
    mrings = [ring_z(z, 0.0, cy, rx, ry, 18) for z, cy, rx, ry in muz]
    midx = mb.loft(mrings, [head_w] * len(muz))
    mb.mark("muzzle", midx[0], len(mb.v))

    # ears
    for sgn in (1.0, -1.0):
        ellipsoid_into(mb, (sgn * 10.4, 182.0, -0.8), (1.9, 4.4, 3.4), head_w, 14, 8,
                       part="ear")

    # jaw: its own island, so jawOpen opens a real gap instead of stretching the muzzle
    jaw = [(2.0, 173.8, 7.4, 4.2), (6.0, 173.4, 7.0, 4.0), (9.0, 172.9, 6.3, 3.7),
           (12.0, 172.4, 5.1, 3.0), (14.0, 172.0, 3.5, 2.2)]
    jrings = [ring_z(z, 0.0, cy, rx, ry, 16) for z, cy, rx, ry in jaw]
    jidx = mb.loft(jrings, [head_w] * len(jaw))
    mb.mark("jaw", jidx[0], len(mb.v))


def build_eyes(mb):
    for sgn in (1.0, -1.0):
        ellipsoid_into(mb, (sgn * 4.1, 184.2, 7.9), (2.15, 2.15, 2.15), {"Head": 1.0}, 16, 8)


def build_mouth(mb):
    """tongue, teeth and gums: the X-ray look colours them separately by mesh island"""
    head_w = {"Head": 1.0}
    # tongue (island of its own, tongueOut moves it), kept inside the closed jaw
    tv, tf = sphere((0, 172.1, 9.0), (2.4, 0.95, 3.6), 16, 10)
    i0 = mb.add(tv, head_w)
    mb.f.extend(tuple(i + i0 for i in f) for f in tf)
    mb.mark("tongue", i0, len(mb.v))

    # upper gums (wide plate -> pink) and lower gums
    for cy, ry, tag in ((175.4, 1.1, "gum_up"), (171.0, 1.0, "gum_low")):
        v, f = sphere((0, cy, 10.5), (5.6, ry, 4.2), 18, 8)
        i0 = mb.add(v, head_w)
        mb.f.extend(tuple(i + i0 for i in f) for f in f)
        mb.mark(tag, i0, len(mb.v))

    # teeth: one small island per tooth (a tooth is narrow in x; a gum plate is wide)
    for k in range(5):
        x = -4.0 + 2.0 * k
        for cy, r, tag in ((174.6, 0.85, "tooth_up"), (170.7, 0.8, "tooth_low")):
            v, f = sphere((x, cy, 11.2 if cy > 172 else 9.9), (0.75, r, 0.95), 10, 6)
            i0 = mb.add(v, head_w)
            mb.f.extend(tuple(i + i0 for i in f) for f in f)
            mb.mark(tag, i0, len(mb.v))


# ------------------------------------------------------------------------------------------------
# object creation, shape keys
# ------------------------------------------------------------------------------------------------
def make_object(name, mb, arm):
    me = bpy.data.meshes.new(name)
    me.from_pydata(mb.v, [], mb.f)
    me.validate(verbose=False)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = arm
    ob.matrix_parent_inverse.identity()
    mod = ob.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm
    mod.use_vertex_groups = True
    for g, d in mb.g.items():
        vg = ob.vertex_groups.new(name=g)
        for i, w in d.items():
            vg.add([i], w, 'REPLACE')
    return ob


def add_key(ob, name, coords, base):
    if ob.data.shape_keys is None:
        # Blender 5.x: the first key added becomes the reference key, so name it Basis first
        b = ob.shape_key_add(name="Basis", from_mix=False)
        b.data.foreach_set("co", [c for p in base for c in p])
    k = ob.shape_key_add(name=name, from_mix=False)
    k.data.foreach_set("co", coords.ravel() if hasattr(coords, "ravel") else coords)
    k.value = 0.0
    k.slider_min, k.slider_max = 0.0, 1.5
    return k


def head_keys(ob, mb):
    V = [v.co[:] for v in ob.data.vertices]
    jaw = set(mb.parts.get("jaw", []))
    hinge = (0.0, HEAD_PIVOT[1] + (174.8 - HEAD_PIVOT[1]) * HEAD_SCALE, 0.0)

    def rot_jaw(i, p, deg):
        if i not in jaw:
            return p
        a = math.radians(deg)
        dy, dz = p[1] - hinge[1], p[2] - hinge[2]
        return (p[0], hinge[1] + dy * math.cos(a) - dz * math.sin(a),
                hinge[2] + dy * math.sin(a) + dz * math.cos(a))

    def jaw_open(i, p):
        return rot_jaw(i, p, 22.0)

    def mouth_close(i, p):
        return rot_jaw(i, p, -4.0)

    def front(p):
        return max(0.0, min(1.0, (p[2] - 8.0) / 7.0))

    def funnel(i, p):
        f = front(p)
        return (p[0] * (1 - 0.30 * f), p[1] - 0.6 * f, p[2] + 2.0 * f)

    def pucker(i, p):
        f = front(p)
        return (p[0] * (1 - 0.55 * f), p[1] + 0.4 * f, p[2] + 3.0 * f)

    def smile(sgn):
        def fn(i, p):
            f = front(p) * (1.0 if p[0] * sgn > 0 else 0.0)
            return (p[0], p[1] + 1.6 * f, p[2])
        return fn

    def brow(i, p):
        f = max(0.0, min(1.0, (p[1] - 183.0) / 5.0)) * max(0.0, min(1.0, (p[2] - 2.0) / 5.0))
        return (p[0], p[1] + 1.2 * f, p[2])

    def cheek(i, p):
        f = 1.0 if (abs(p[0]) > 5.0 and 174.0 < p[1] < 183.0 and p[2] > 3.0) else 0.0
        return (p[0] * (1 + 0.12 * f), p[1], p[2] + 0.6 * f)

    keys = [("jawOpen", jaw_open), ("mouthClose", mouth_close), ("mouthFunnel", funnel),
            ("mouthPucker", pucker), ("mouthSmileLeft", smile(1.0)), ("mouthSmileRight", smile(-1.0)),
            ("browInnerUp", brow), ("cheekPuff", cheek)]
    for name, fn in keys:
        out = []
        for i, p in enumerate(V):
            out.extend(fn(i, p))
        add_key(ob, name, out, V)


def mouth_keys(ob, mb):
    V = [v.co[:] for v in ob.data.vertices]
    tongue = set(mb.parts["tongue"])
    low = set(mb.parts["gum_low"]) | set(mb.parts["tooth_low"])

    out = []
    for i, p in enumerate(V):
        out.extend((p[0], p[1] + 3.4, p[2] + 3.2) if i in tongue else p)
    add_key(ob, "tongueOut", out, V)

    out = []
    for i, p in enumerate(V):
        out.extend((p[0], p[1] - 4.0, p[2] - 0.6) if i in low else p)
    add_key(ob, "jawOpen", out, V)

    out = []
    for i, p in enumerate(V):
        out.extend((p[0], p[1] + 0.4, p[2] + 1.2) if i in tongue else p)
    add_key(ob, "Tongue_TipUp", out, V)


# ------------------------------------------------------------------------------------------------
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0

    arm_data = bpy.data.armatures.new("ProcApeRig")
    arm = bpy.data.objects.new("ProcApeRig", arm_data)
    sc.collection.objects.link(arm)
    arm.rotation_mode = 'XYZ'
    arm.rotation_euler = (math.pi / 2, 0.0, 0.0)     # Y-up rig, like a Maya / Mixamo export
    arm.scale = (0.01, 0.01, 0.01)                   # rig centimetres -> metres
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, head, tail, parent in BONES:
        b = arm_data.edit_bones.new(name)
        b.head, b.tail = head, tail
        b.use_deform = True
        if parent:
            b.parent = arm_data.edit_bones[parent]
            b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')

    body = MB()
    build_body(body)
    body_ob = make_object("ProcApe_Fur_GEO", body, arm)

    head = MB()
    build_head(head)
    eyes = MB()
    build_eyes(eyes)
    mouth = MB()
    build_mouth(mouth)
    for mb in (head, eyes, mouth):
        scale_about(mb, HEAD_PIVOT, HEAD_SCALE)
    head_ob = make_object("ProcApe_Head_GEO", head, arm)
    eyes_ob = make_object("ProcApe_Eyes_GEO", eyes, arm)
    mouth_ob = make_object("ProcApe_Mouth_GEO", mouth, arm)

    # shape keys (jaw island indices live on the head mesh)
    head_keys(head_ob, head)
    mouth_keys(mouth_ob, mouth)

    for ob in (body_ob, head_ob, eyes_ob, mouth_ob):
        for p in ob.data.polygons:
            p.use_smooth = False

    bpy.context.view_layer.update()
    print("BUILD: verts body=%d head=%d eyes=%d mouth=%d" % (
        len(body_ob.data.vertices), len(head_ob.data.vertices),
        len(eyes_ob.data.vertices), len(mouth_ob.data.vertices)))
    for b in arm_data.bones:
        print("BONE %-14s head=%s tail=%s parent=%s" % (
            b.name, tuple(round(v, 1) for v in b.head_local), tuple(round(v, 1) for v in b.tail_local),
            b.parent.name if b.parent else None))
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND, relative_remap=True)
    print("BUILD: saved " + OUT_BLEND)


if __name__ == "__main__":
    main()
