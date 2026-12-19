#!/usr/bin/env python3
"""Composite the four engine-driven heads into the demo video.

The head drawing is CHIMERA's `HumanFrame` (frames/P*.json); the layers on top of it are the
engine's own measurements: the semipolar area-function grid (lit by sound pressure/flow from the
--tele stream), tongue-palate contact, the velum port, turbulence at the narrowest section, the
glottal-area waveform, lung pressure / voicing / level gauges, afterglow trails, and the A(s)
area-function strip under each head.

    python render_video_engine.py               # -> heads-engine-2d.mp4
    python render_video_engine.py --preview     # -> preview-2d.png (2x2 stills)
    python render_video_engine.py --still 6.0   # -> frame-6s-2d.png
    python render_video_engine.py --compare     # -> compare-2d-old.png
"""

from __future__ import annotations

import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import imageio_ffmpeg

from chimera_tele import Tele
from render_heads_engine import Head, load_frames, tint

HERE = Path(__file__).resolve().parent
INTAKE = HERE.parent / "intake"
HARMONY = HERE.parent / "harmony-full"
OLD = HERE.parent / "heads"
AUDIO = HERE.parent / "audio" / "somebody-to-love-mix.wav"
VOICES = HERE.parent / "voices"
PARTS = ["P1", "P2", "P3", "P4"]
# render_full.py mixes P2/P3/P4 with these delays (ms); the heads follow their own audio.
DELAY = {"P1": 0.0, "P2": 0.013, "P3": 0.018, "P4": 0.023}
INKS = {
    "P1": (126, 245, 184),   # phosphor green
    "P2": (120, 214, 255),   # blue
    "P3": (255, 190, 120),   # amber
    "P4": (176, 255, 150),   # yellow-green
}
FPS = 25
W, H = 1920, 1080
PANEL = (400, 600)
PANEL_Y = 80
PANEL_X = [70, 520, 970, 1420]
AREA_Y = 734          # A(s) title row; the plot runs AREA_Y+14 .. AREA_Y+58
WAVE_BOX = (70, 810, W - 70, 898)
TIME_Y = 916

BG = (8, 11, 14)
INK = (126, 245, 184)
INK_DIM = (46, 116, 88)
ACCENT = (255, 176, 64)
TEXT = (150, 220, 190)

NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
AREA_MAX = 12.0


def font(size, bold=False):
    for name in (("consolab.ttf" if bold else "consola.ttf"), "CascadiaMono.ttf"):
        try:
            return ImageFont.truetype(f"C:/Windows/Fonts/{name}", size)
        except OSError:
            continue
    return ImageFont.load_default()


def load_audio(path: Path):
    with wave.open(str(path), "rb") as w:
        rate = w.getframerate()
        n = w.getnframes()
        raw = w.readframes(n)
    st = np.frombuffer(raw, dtype="<i2").astype(np.float32).reshape(-1, 2) / 32768.0
    return st.mean(axis=1), rate


def envelope(mono: np.ndarray, rate: int, fps: int) -> np.ndarray:
    hop = rate / fps
    out = np.zeros(int(len(mono) / hop) + 1)
    for i in range(len(out)):
        a = int(i * hop)
        b = int(a + hop)
        seg = mono[a:b]
        out[i] = float(np.sqrt((seg ** 2).mean())) if len(seg) else 0.0
    return out


def note_timeline(melody: dict):
    """-> [(start, end, midi)]; the CLI's `notes` starts the first note at `t0` (0.3 s)."""
    beat = 60.0 / melody["bpm"]
    t = float(melody.get("t0", 0.3))
    out = []
    for midi, beats in melody["notes"]:
        d = beats * beat
        out.append((t, t + d, midi))
        t += d
    return out


def pitch_at(timeline, t):
    for a, b, m in timeline:
        if a <= t < b:
            return m
    return None


def note_name(m):
    return f"{NAMES[m % 12]}{m // 12 - 1}"


def wave_columns(mono, box):
    """Peak per screen column, so the waveform is computed once for all frames."""
    x0, y0, x1, y1 = box
    step = max(1, int(len(mono) / (x1 - x0)))
    cols = []
    for i in range(x1 - x0):
        a = i * step
        b = min(len(mono), a + step)
        seg = mono[a:b]
        cols.append(float(np.abs(seg).max()) if len(seg) else 0.0)
    return cols


def draw_area_block(d, x, y, grid, tele, ink, small, tiny):
    """The A(s) area function plus lung/voicing/level gauges, under one head."""
    plot = (x, y + 14, x + 248, y + 58)
    x0, y0, x1, y1 = plot
    d.rectangle([x0, y0, x1, y1], outline=tint(ink, BG, 0.28))
    d.text((x0, y - 13), "A(s)  cm2", font=tiny, fill=tint(ink, BG, 0.75))
    vp = tele.get("velum_port", 0.0) if tele else 0.0
    f0 = tele.get("f0", 0.0) if tele else 0.0
    gate = tele.get("gate", 1.0) if tele else 0.0
    hdr = (f"-  vel {vp:4.2f}" if gate < 0.05 else f"f0 {f0:3.0f} - vel {vp:4.2f}")
    d.text((x1 - tiny.getlength(hdr), y - 13), hdr, font=tiny,
           fill=ACCENT if vp > 0.04 else tint(ink, BG, 0.55))

    if grid:
        s = np.array([g["s"] for g in grid], dtype=float)
        a = np.array([g["a"] for g in grid], dtype=float)
        if s[-1] > 0:
            px = x0 + s / s[-1] * (x1 - x0)
            py = y1 - np.clip(a / AREA_MAX, 0.0, 1.0) * (y1 - y0 - 3)
            pts = list(zip(px, py))
            d.polygon(pts + [(px[-1], y1), (px[0], y1)], fill=tint(ink, BG, 0.16))
            d.line(pts, fill=ink, width=2)
            k = int(np.argmin(a))
            cx = x0 + s[k] / s[-1] * (x1 - x0)
            cy = y1 - min(1.0, a[k] / AREA_MAX) * (y1 - y0 - 3)
            d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=ACCENT)

    # gauges: lung pressure, voicing, output level
    gx0, gx1 = x + 266, x + 400
    p = tele.get("p_lung", 0.0) if tele else 0.0
    v = tele.get("voicing", 0.0) if tele else 0.0
    r = tele.get("rms", 0.0) if tele else 0.0
    for k, (label, val, col) in enumerate((
        ("P", min(1.0, p / 10.0), ACCENT if p > 0.5 else tint(ink, BG, 0.6)),
        ("V", min(1.0, v), ink),
        ("L", min(1.0, r * 4.0), ink),
    )):
        gy = y + 16 + k * 15
        d.text((gx0, gy - 4), label, font=tiny, fill=tint(ink, BG, 0.65))
        d.rectangle([gx0 + 12, gy, gx1, gy + 6], outline=tint(ink, BG, 0.2))
        if val > 0.01:
            d.rectangle([gx0 + 12, gy, gx0 + 12 + (gx1 - gx0 - 12) * val, gy + 6], fill=col)


def main() -> None:
    preview = "--preview" in sys.argv
    still = None
    compare = "--compare" in sys.argv
    if "--still" in sys.argv:
        still = float(sys.argv[sys.argv.index("--still") + 1])

    mono, rate = load_audio(AUDIO)
    total = len(mono) / rate
    env = envelope(mono, rate, FPS)

    heads, timelines, levels, teles = {}, {}, {}, {}
    for pid in PARTS:
        raw = load_frames(pid)
        heads[pid] = (Head(PANEL, pid, raw["body"], ink=INKS[pid]), raw["frames"])
        melody = json.loads((VOICES / f"{pid}.json").read_text(encoding="utf-8"))
        timelines[pid] = note_timeline(melody)
        with wave.open(str(HERE / "audio" / f"{pid}.wav"), "rb") as w:
            pm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
        levels[pid] = envelope(pm, rate, FPS)
        tele_path = HERE / "tele" / f"{pid}.tele"
        teles[pid] = Tele(str(tele_path)) if tele_path.exists() else None

    f_big = font(34, True)
    f_note = font(32, True)
    f_mid = font(22)
    f_small = font(16)
    f_tiny = font(11)
    f_gauge = font(10)

    cols = wave_columns(mono, WAVE_BOX)

    def draw_wave(d: ImageDraw.ImageDraw, t_now: float) -> None:
        x0, y0, x1, y1 = WAVE_BOX
        mid = (y0 + y1) / 2
        play = x0 + (x1 - x0) * (t_now / total)
        for i, amp in enumerate(cols):
            h = amp * (y1 - y0) / 2 * 0.9
            col = ACCENT if x0 + i <= play else INK_DIM
            d.line([(x0 + i, mid - h), (x0 + i, mid + h)], fill=col)

    def compose(t: float) -> Image.Image:
        img = Image.new("RGB", (W, H), BG)
        d = ImageDraw.Draw(img)
        d.text((70, 22), "Bohemian Rhapsody - m1-54, to me", font=f_big, fill=INK)
        d.text((70, 58), "4 heads: HumanFrame geometry + area-function grid, pressure, "
                         "contact, velum, turbulence, glottis (51 s)", font=f_small, fill=TEXT)
        for i, pid in enumerate(PARTS):
            head, frames = heads[pid]
            tp = max(0.0, t - DELAY[pid])
            idx = min(int(tp * 100), len(frames) - 1)
            fi = int(tp * FPS)
            lvl = float(levels[pid][min(fi, len(levels[pid]) - 1)])
            tele = teles[pid].sample(tp) if teles[pid] is not None else None
            trails = [frames[max(0, idx - k)] for k in (12, 8, 4)]
            sub = head.draw(frames[idx], lvl, tele=tele, trails=trails, t=t)
            img.paste(sub, (PANEL_X[i], PANEL_Y))
            m = pitch_at(timelines[pid], tp)
            label = note_name(m) if m else "-"
            col = ACCENT if m else INK_DIM
            d.text((PANEL_X[i] + 14, PANEL_Y + PANEL[1] + 2), label, font=f_note, fill=col)
            draw_area_block(d, PANEL_X[i], AREA_Y, frames[idx].get("grid"),
                            tele, INKS[pid], f_tiny, f_gauge)
        draw_wave(d, t)
        px = 70 + (W - 140) * (t / total)
        d.line([(px, WAVE_BOX[1] - 8), (px, WAVE_BOX[3] + 8)], fill=ACCENT)
        d.text((70, TIME_Y), f"{t:5.2f} / {total:.2f} s", font=f_mid, fill=TEXT)
        return img

    if preview:
        sheet = Image.new("RGB", (W, H), BG)
        times = (2.0, 12.0, 30.0, 45.0)
        for k, t in enumerate(times):
            small = compose(t).resize((W // 2, H // 2), Image.LANCZOS)
            sheet.paste(small, ((k % 2) * W // 2, (k // 2) * H // 2))
        sheet.save(HERE / "preview-2d.png")
        print("-> preview.png")
        return

    if still is not None:
        compose(still).save(HERE / f"frame-{still:g}s-2d.png")
        print(f"-> frame-{still:g}s.png")
        return

    if compare:
        # 6.20 s is the instant the old `heads/frame-6s.png` was captured at
        new = compose(6.2)
        new.save(HERE / "frame-6s-2d.png")
        old_path = OLD / "frame-6s.png"
        old = Image.open(old_path).convert("RGB")
        band = 38
        sheet = Image.new("RGB", (W, band + new.height + band + old.height), BG)
        d = ImageDraw.Draw(sheet)
        d.text((70, 10), "NEW - HumanFrame + grid / pressure / A(s)", font=f_small, fill=INK)
        sheet.paste(new, (0, band))
        d.text((70, band + new.height + 10), "OLD - hand-drawn approximations",
               font=f_small, fill=(150, 150, 150))
        sheet.paste(old, (0, band + new.height + band))
        sheet.save(HERE / "compare-2d-old.png")
        print("-> compare-old-new.png")
        return

    out = HERE / "heads-engine-2d.mp4"
    silent = HERE / "heads-engine-2d-silent.mp4"
    writer = imageio_ffmpeg.write_frames(
        str(silent), (W, H), fps=FPS, codec="libx264",
        output_params=["-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium"],
    )
    writer.send(None)
    n_frames = int(total * FPS)
    for i in range(n_frames):
        writer.send(compose(i / FPS).tobytes())
        if i % 50 == 0:
            print(f"  {i}/{n_frames}")
    writer.close()
    print("video track done, muxing audio...")
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run([
        ff, "-y", "-i", str(silent), "-i", str(AUDIO),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(out),
    ], check=True, capture_output=True)
    print(f"-> {out}  {out.stat().st_size / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()

