"""Report which vertices of one X-ray anatomy object sit outside the body at a frame."""
import bpy
import sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]
name = argv[0]
frame = int(argv[1])

sc = bpy.context.scene
sc.frame_set(frame)
dg = bpy.context.evaluated_depsgraph_get()
body = [bpy.data.objects.get("ProcApe_Fur_GEO"), bpy.data.objects.get("ProcApe_Head_GEO")]
verts, polys, base = [], [], 0
for o in body:
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    mw = np.array(ev.matrix_world)
    verts.append(co @ mw[:3, :3].T + mw[:3, 3])
    polys += [tuple(i + base for i in p.vertices) for p in me.polygons]
    base += len(co)
    ev.to_mesh_clear()
bvh = BVHTree.FromPolygons([Vector(v) for v in np.concatenate(verts).tolist()], polys)

ob = bpy.data.objects[name]
ev = ob.evaluated_get(dg)
me = ev.to_mesh()
mw = ev.matrix_world
i = np.arange(40) + 0.5
phi = np.arccos(1 - 2 * i / 40)
th = np.pi * (1 + 5 ** 0.5) * i
dirs = [Vector(v) for v in np.stack([np.cos(th) * np.sin(phi), np.sin(th) * np.sin(phi), np.cos(phi)], 1).tolist()]
out = []
for v in me.vertices:
    p = mw @ v.co
    hits = [h[3] for h in (bvh.ray_cast(p, d, 3.0) for d in dirs) if h[0] is not None]
    if len(hits) < 0.9 * len(dirs):
        out.append((tuple(round(c, 2) for c in v.co), len(hits)))
print("DIAG: %s frame %d: %d/%d outside" % (name, frame, len(out), len(me.vertices)))
for o in out[:25]:
    print("DIAG outside local", o)
ev.to_mesh_clear()
