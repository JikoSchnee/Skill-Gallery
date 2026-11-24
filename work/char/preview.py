"""Render a few still frames from the built Ape Synth scene for inspection."""
import bpy
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
blend = argv[0]
outdir = argv[1]
frames = [int(x) for x in argv[2].split(",")] if len(argv) > 2 else [30]
res = (int(argv[3].split("x")[0]), int(argv[3].split("x")[1])) if len(argv) > 3 else (1920, 1080)

bpy.ops.wm.open_mainfile(filepath=blend)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = res
sc.render.resolution_percentage = 100
cam = sc.camera
if cam:
    # keep the square composition's vertical framing when going 16:9
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.lens = 100.0 * res[1] / res[0] * (1.0 if res[0] == res[1] else 1.0)
    cam.data.lens = 100.0 * (res[1] / 1080.0) if res[1] == res[0] else 100.0 * 1080.0 / 1920.0
sc.render.image_settings.media_type = 'IMAGE'
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGB'
os.makedirs(outdir, exist_ok=True)
for f in frames:
    sc.frame_set(f)
    sc.render.filepath = os.path.join(outdir, "frame_%04d.png" % f)
    bpy.ops.render.render(write_still=True)
    print("PREVIEW: wrote", sc.render.filepath)
