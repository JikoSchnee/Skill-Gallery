"""Final stage: retarget the built Ape Synth scene to 1920x1080 / 30 fps and render it.

The engine composes for a square frame (1080x1080) with a 100 mm lens. For 16:9 the vertical
field of view has to grow so the whole 1.9 m character fits, so this moves the camera back along
the same orbit it already animates, widens the lens, aims a little lower, and leaves the HUD
(fixed 1 m in front of the lens) inside the taller-for-its-width frame.

  blender -b built.blend --python stage.py -- preview <outdir> 1,60,147
  blender -b built.blend --python stage.py -- movie  <outfile.mp4>
"""
import bpy
import os
import sys

RES = (1920, 1080)
LENS = 45.0
DIST_SCALE = 1.26       # 3.75 m -> 4.72 m: the whole body fits the 16:9 frame
AIM_DROP = 0.30         # m: aim at his middle instead of his chest


def channelbag(idblock):
    ad = idblock.animation_data
    act = ad.action
    slot = ad.action_slot
    return act.layers[0].strips[0].channelbag(slot)


def fcurve(cb, path, index):
    for fc in cb.fcurves:
        if fc.data_path == path and fc.array_index == index:
            return fc
    return None


def rewrite(cb, path, index, values, np):
    for fc in list(cb.fcurves):
        if fc.data_path == path and fc.array_index == index:
            cb.fcurves.remove(fc)
            break
    fc = cb.fcurves.new(data_path=path, index=index)
    n = len(values)
    fc.keyframe_points.add(n)
    co = np.empty(2 * n, np.float32)
    co[0::2] = np.arange(1, n + 1)
    co[1::2] = values
    fc.keyframe_points.foreach_set("co", co)
    fc.update()


def retarget():
    sc = bpy.context.scene
    cam = sc.camera
    tgt = bpy.data.objects.get(cam.name + "_Target")
    cb_cam = channelbag(cam)
    cb_tgt = channelbag(tgt)
    nF = sc.frame_end - sc.frame_start + 1
    import numpy as np
    frames = np.arange(sc.frame_start, sc.frame_end + 1)

    def sample(cb, path, index):
        fc = fcurve(cb, path, index)
        if fc is None:
            return None
        return np.array([fc.evaluate(float(f)) for f in frames], float)

    x, y, z = (sample(cb_cam, "location", i) for i in range(3))
    tz = sample(cb_tgt, "location", 2)
    new_x = x * DIST_SCALE
    new_y = -0.05 + (y + 0.05) * DIST_SCALE
    new_z = z - AIM_DROP
    new_tz = tz - AIM_DROP if tz is not None else None
    for i, vals in enumerate((new_x, new_y, new_z)):
        rewrite(cb_cam, "location", i, vals, np)
    if new_tz is not None:
        rewrite(cb_tgt, "location", 2, new_tz, np)

    cam.data.lens = LENS
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.sensor_width = 36.0
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.render.resolution_percentage = 100
    sc.render.fps, sc.render.fps_base = 30, 1.0
    print("STAGE: lens %.1f mm, camera orbit x%.3f, aim %.2f m, %dx%d, %d frames" % (
        LENS, DIST_SCALE, AIM_DROP, RES[0], RES[1], nF))
    print("STAGE: use_sequencer=%s frames %d-%d" % (sc.render.use_sequencer, sc.frame_start, sc.frame_end))


def set_video_output(path):
    sc = bpy.context.scene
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
    r.filepath = path
    r.use_file_extension = True


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    mode = argv[0]
    sc = bpy.context.scene
    retarget()
    if mode == "frames":
        outdir = argv[1]
        os.makedirs(outdir, exist_ok=True)
        ims = sc.render.image_settings
        ims.media_type = 'IMAGE'
        ims.file_format = 'PNG'
        ims.color_mode = 'RGB'
        ims.compression = 15
        sc.render.use_sequencer = False
        sc.render.filepath = os.path.join(outdir, "frame_")
        sc.frame_set(sc.frame_start)
        bpy.ops.render.render(animation=True)
        print("STAGE: frames rendered to", outdir)
    elif mode == "preview":
        outdir = argv[1]
        frames = [int(x) for x in argv[2].split(",")]
        ims = sc.render.image_settings
        ims.media_type = 'IMAGE'
        ims.file_format = 'PNG'
        ims.color_mode = 'RGB'
        os.makedirs(outdir, exist_ok=True)
        for f in frames:
            sc.frame_set(f)
            sc.render.filepath = os.path.join(outdir, "stage_%04d.png" % f)
            bpy.ops.render.render(write_still=True)
            print("STAGE: wrote", sc.render.filepath)
    else:
        outfile = argv[1]
        os.makedirs(os.path.dirname(outfile), exist_ok=True)
        set_video_output(outfile)
        sc.frame_set(sc.frame_start)
        bpy.ops.render.render(animation=True)
        print("STAGE: rendered", outfile)


if __name__ == "__main__":
    main()
