"""Verify a rendered MP4: container/track summary plus a decoded-frame black-screen check."""
import bpy
import os
import struct
import sys
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
path = argv[0]
outdir = argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(path), "_check")


def boxes(data, start, end):
    i = start
    while i + 8 <= end:
        size = struct.unpack(">I", data[i:i + 4])[0]
        typ = data[i + 4:i + 8].decode("latin-1")
        head = 8
        if size == 1:
            size = struct.unpack(">Q", data[i + 8:i + 16])[0]
            head = 16
        elif size == 0:
            size = end - i
        yield typ, i + head, i + size
        i += max(size, 8)


def find(data, start, end, path):
    for typ, a, b in boxes(data, start, end):
        if typ == path[0]:
            if len(path) == 1:
                return a, b
            r = find(data, a, b, path[1:])
            if r:
                return r
    return None


data = open(path, "rb").read()
print("VERIFY: file %s, %d bytes (%.1f MB)" % (os.path.basename(path), len(data), len(data) / 1e6))

mv = None
for typ, a, b in boxes(data, 0, len(data)):
    if typ == "moov":
        moov = (a, b)
        mv = find(data, a, b, ["mvhd"])
        break
else:
    raise SystemExit("no moov atom")

version = data[mv[0]]
if version == 0:
    timescale, duration = struct.unpack(">II", data[mv[0] + 12:mv[0] + 20])
else:
    timescale, duration = struct.unpack(">IQ", data[mv[0] + 20:mv[0] + 32])
print("VERIFY: duration %.2f s (timescale %d)" % (duration / timescale, timescale))

i = 0
for typ, a, b in boxes(data, moov[0], moov[1]):
    if typ != "trak":
        continue
    i += 1
    hdlr = find(data, a, b, ["mdia", "hdlr"])
    handler = data[hdlr[0] + 8:hdlr[0] + 12].decode("latin-1") if hdlr else "?"
    tkhd = find(data, a, b, ["tkhd"])
    w = h = 0
    if tkhd:
        v = data[tkhd[0]]
        off = tkhd[0] + (76 if v == 0 else 88)
        w, h = struct.unpack(">II", data[off + 8:off + 16])
        w, h = w / 65536.0, h / 65536.0
    stsd = find(data, a, b, ["mdia", "minf", "stbl", "stsd"])
    codec = data[stsd[0] + 12:stsd[0] + 16].decode("latin-1") if stsd else "?"
    extra = ""
    stsz = find(data, a, b, ["mdia", "minf", "stbl", "stsz"])
    if stsz:
        sample_size, count = struct.unpack(">II", data[stsz[0] + 4:stsz[0] + 12])
        extra = ", %d samples" % count
    print("VERIFY: track %d: %s codec=%s %dx%d%s" % (i, handler, codec, int(w), int(h), extra))

# decode a few frames with Blender's own movie reader and check they are not black
frames = [1, 60, 150, 240, 330, 381]
os.makedirs(outdir, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.resolution_percentage = 40
sc.render.fps = 30
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGB'
se = sc.sequence_editor_create()
strip = se.strips.new_movie(name="check", filepath=path, channel=1, frame_start=1)
print("VERIFY: movie strip length %d frames" % strip.frame_final_duration)
for f in frames:
    sc.frame_set(f)
    p = os.path.join(outdir, "check_%04d.png" % f)
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(p)
    px = np.array(img.pixels[:]).reshape(-1, 4)[:, :3]
    print("VERIFY: frame %d mean luminance %.5f, max %.3f, non-black pixels %.1f%%" % (
        f, px.mean(), px.max(), 100.0 * (px.max(axis=1) > 0.02).mean()))
    bpy.data.images.remove(img)
