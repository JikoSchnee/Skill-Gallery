"""Mux the rendered frame sequence and the farts-only WAV into the final H.264/AAC MP4.

The image sequence goes in as a real sequence strip (one element per rendered frame), the 48 kHz
stereo mix as a sound strip starting at frame 1, and Blender's own FFmpeg encoder writes the MP4.

  blender -b --factory-startup --python mux.py -- <frames dir> <wav> <out.mp4>
"""
import bpy
import glob
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:]
frames_dir = argv[0]
wav = argv[1]
out = argv[2]
fps = 30

files = sorted(glob.glob(os.path.join(frames_dir, "frame_*.png")))
n = len(files)
print("MUX: %d frames in %s" % (n, frames_dir))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.resolution_percentage = 100
sc.render.fps, sc.render.fps_base = fps, 1.0
sc.frame_start, sc.frame_end = 1, n

se = sc.sequence_editor_create()
try:
    bpy.ops.sequencer.image_strip_add(directory=frames_dir,
                                      files=[{"name": os.path.basename(f)} for f in files],
                                      channel=1, frame_start=1)
    strip = se.strips[-1]
except Exception as e:
    print("MUX: operator failed (%s), falling back to an image datablock sequence" % e)
    img = bpy.data.images.load(files[0], check_existing=False)
    img.source = 'SEQUENCE'
    strip = se.strips.new_image(name="Picture", filepath=files[0], channel=1, frame_start=1)
print("MUX: picture strip %s: %d frames (%d elements)" % (strip.name, strip.frame_final_duration,
                                                          len(strip.elements)))
if strip.frame_final_duration < n:
    strip.frame_final_duration = n
snd = se.strips.new_sound(name="Farts", filepath=wav, channel=2, frame_start=1)
print("MUX: sound strip %s: %d frames" % (snd.name, snd.frame_final_duration))

r = sc.render
ims = r.image_settings
try:
    ims.media_type = 'VIDEO'
except Exception:
    pass
ims.file_format = 'FFMPEG'
ff = r.ffmpeg
ff.format = 'MPEG4'
ff.codec = 'H264'
ff.constant_rate_factor = 'HIGH'
ff.ffmpeg_preset = 'GOOD'
ff.audio_codec = 'AAC'
ff.audio_bitrate = 192
ff.audio_channels = 'STEREO'
ff.audio_mixrate = 48000
r.use_sequencer = True
r.filepath = out
sc.frame_set(1)
bpy.ops.render.render(animation=True)
print("MUX: wrote", out, os.path.getsize(out) if os.path.exists(out) else "MISSING")
