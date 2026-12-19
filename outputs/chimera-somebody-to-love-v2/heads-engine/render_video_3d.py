#!/usr/bin/env python3
"""Portrait 1080x1920 @ 60 fps: four cards, 2 columns x 2 rows.

Row order (as requested):
    heads 1,2
    data 1,2
    heads 3,4
    data 3,4

Each pair of rows is one card: a head above its own data. Sources are the 3600 strips in
`3d/frames3d/` (4 x 380x430 WebGL renders from the original `anatomy3d.ts`), so this script only
re-composites; no Chrome capture is needed.

    python render_video_3d.py               # -> ../somebody-to-love-3d.mp4
    python render_video_3d.py --preview     # -> preview-3d.png
    python render_video_3d.py --still 6.2   # -> frame-6s-3d.png
    python render_video_3d.py --compare     # -> compare-3d-old.png
"""

from __future__ import annotations

import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
import imageio_ffmpeg
from PIL import Image, ImageChops, ImageDraw

from render_video_engine import (
    ACCENT, AUDIO, BG, DELAY, INKS, INK, INK_DIM, PARTS, TEXT, VOICES,
    envelope, font, load_audio, note_name, note_timeline, pitch_at, wave_columns,
)
from render_heads_engine import load_frames
from chimera_tele import Tele

HERE = Path(__file__).resolve().parent
STRIPS = HERE / "3d" / "frames3d"
OLD = HERE.parent / "heads"

FPS = 60
W, H = 1080, 1920
HEAD = (380, 430)
HEAD_DISP = (440, 498)
HEAD_ZOOM = 0.60
ZOOM_IN, ZOOM_OUT = 0.55, 0.75
CARD_X = (20, 550)
CARD_Y = (90, 1010)
CARD_W, CARD_H = 510, 910
DATA_DY = 520          # head area 520, data below
WAVE_BOX = (30, 74, 1050, 86)
TITLE = "Somebody to Love"
SUBTITLE = "Queen | CHIMERA vocal synthesis"
CARD_BG = (12, 17, 22)
CARD_EDGE = (38, 58, 72)


def main() -> None:
    preview = "--preview" in sys.argv
    still = None
    compare = "--compare" in sys.argv
    if "--still" in sys.argv:
        still = float(sys.argv[sys.argv.index("--still") + 1])

    mono, rate = load_audio(AUDIO)
    total = len(mono) / rate

    frames, teles, timelines, levels, bodies = {}, {}, {}, {}, {}
    for pid in PARTS:
        raw = load_frames(pid)
        frames[pid] = raw["frames"]
        bodies[pid] = raw["body"]
        timelines[pid] = note_timeline(json.loads((VOICES / f"{pid}.json").read_text(encoding="utf-8")))
        with wave.open(str(HERE / "wav" / f"{pid}.wav"), "rb") as w:
            pm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
        levels[pid] = envelope(pm, rate, FPS)
        tp = HERE / "tele" / f"{pid}.tele"
        teles[pid] = Tele(str(tp)) if tp.exists() else None

    # Ease-in/out zoom per part: 0 = full head, 1 = zoomed to the mouth. The phase ramps
    # linearly over ATTACK/RELEASE and is smoothstepped, so both directions ease in and out.
    n_total = int(total * FPS)
    zooms: dict[str, list[float]] = {}
    for pid in PARTS:
        p = 0.0
        arr: list[float] = []
        for i in range(n_total):
            tp = max(0.0, i / FPS - DELAY[pid])
            tele = teles[pid].sample(tp) if teles[pid] is not None else None
            active = bool(tele and tele["gate"] > 0.1 and (tele["voicing"] > 0.1 or tele["rms"] > 0.01))
            target = 1.0 if active else 0.0
            dur = ZOOM_IN if target > p else ZOOM_OUT
            p = min(1.0, max(0.0, p + (1.0 if target > p else -1.0) * (1.0 / FPS) / dur))
            arr.append(p * p * (3.0 - 2.0 * p))
        zooms[pid] = arr

    f_title = font(36, True)
    f_sub = font(14)
    f_note = font(36, True)
    f_label = font(12)
    f_tiny = font(10)
    f_gauge = font(9)

    cols = wave_columns(mono, WAVE_BOX)

    def draw_wave(d: ImageDraw.ImageDraw, t_now: float) -> None:
        x0, y0, x1, y1 = WAVE_BOX
        mid = (y0 + y1) / 2
        play = x0 + (x1 - x0) * (t_now / total)
        for i, amp in enumerate(cols):
            h = amp * (y1 - y0) / 2 * 0.9
            col = ACCENT if x0 + i <= play else INK_DIM
            d.line([(x0 + i, mid - h), (x0 + i, mid + h)], fill=col)

    def draw_area(d, x0, y0, x1, y1, grid, ink):
        d.rectangle([x0, y0, x1, y1], outline=CARD_EDGE)
        if not grid:
            return
        s = np.array([g["s"] for g in grid], dtype=float)
        a = np.array([g["a"] for g in grid], dtype=float)
        if s[-1] <= 0:
            return
        px = x0 + s / s[-1] * (x1 - x0)
        py = y1 - np.clip(a / 12.0, 0, 1) * (y1 - y0 - 3)
        pts = list(zip(px, py))
        d.polygon(pts + [(px[-1], y1), (px[0], y1)], fill=(14, 26, 30))
        d.line(pts, fill=ink, width=2)
        k = int(np.argmin(a))
        cx = x0 + s[k] / s[-1] * (x1 - x0)
        cy = y1 - min(1.0, a[k] / 12.0) * (y1 - y0 - 3)
        d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=ACCENT)

    def draw_gauge(d, x, y, w, label, val, col, text):
        d.text((x, y - 3), label, font=f_gauge, fill=(120, 160, 180))
        d.rectangle([x + 14, y, x + w, y + 6], outline=(40, 66, 80))
        if val > 0.01:
            d.rectangle([x + 14, y, x + 14 + (w - 14) * min(1.0, val), y + 6], fill=col)
        d.text((x + w + 8, y - 3), text, font=f_gauge, fill=(120, 160, 180))

    def draw_data(d, x, y, pid, tele, m, level, grid):
        ink = INKS[pid]
        d.text((x, y + 2), f"{pid}  {bodies[pid]}", font=f_label, fill=ink)
        d.text((x, y + 14), note_name(m) if m else "-", font=f_note,
               fill=ACCENT if m else INK_DIM)
        f0 = tele.get("f0", 0.0) if tele else 0.0
        vp = tele.get("velum_port", 0.0) if tele else 0.0
        gate = tele.get("gate", 1.0) if tele else 0.0
        head = f"f0 {f0:3.0f} Hz · vel {vp:4.2f}" if gate >= 0.05 else f"- · vel {vp:4.2f}"
        d.text((x, y + 56), head, font=f_tiny,
               fill=ACCENT if vp > 0.04 else (120, 160, 180))
        d.text((x, y + 74), "A(s)  cm²", font=f_tiny, fill=(120, 160, 180))
        draw_area(d, x + 4, y + 88, x + 466, y + 168, grid, ink)

        p = tele.get("p_lung", 0.0) if tele else 0.0
        v = tele.get("voicing", 0.0) if tele else 0.0
        r = tele.get("rms", 0.0) if tele else 0.0
        draw_gauge(d, x + 4, y + 184, 420, "P", p / 10.0, ACCENT if p > 0.5 else ink, f"{p:4.1f}")
        draw_gauge(d, x + 4, y + 204, 420, "V", v, ink, f"{v:4.2f}")
        draw_gauge(d, x + 4, y + 224, 420, "L", min(1.0, r * 4.0), ink, f"{r:4.2f}")

        # level bar at the bottom of the data area
        bw = int(466 * min(1.0, level * 2.2))
        top, bot = y + 364, y + 371
        d.rectangle([x + 4, top, x + 470, bot], outline=CARD_EDGE)
        if bw > 0:
            d.rectangle([x + 4, top, x + 4 + bw, bot], fill=ACCENT if level > 0.3 else ink)

    def draw_card(d, img, panel, card_x, card_y, pid, tele, m, level, grid, ease):
        d.rectangle([card_x, card_y, card_x + CARD_W, card_y + CARD_H], fill=CARD_BG)
        d.rectangle([card_x, card_y, card_x + CARD_W, card_y + CARD_H], outline=CARD_EDGE)
        # zoom from the full head to the mouth as `ease` goes 0 -> 1; the display box is fixed
        zoom = 1.0 + HEAD_ZOOM * ease
        cw, ch = HEAD[0] / zoom, HEAD[1] / zoom
        fx = HEAD[0] / 2 + (0.523 * HEAD[0] - HEAD[0] / 2) * ease
        fy = HEAD[1] / 2 + (0.564 * HEAD[1] - HEAD[1] / 2) * ease
        x0 = min(max(fx - cw / 2, 0), HEAD[0] - cw)
        y0 = min(max(fy - ch / 2, 0), HEAD[1] - ch)
        view = panel.crop((x0, y0, x0 + cw, y0 + ch)).resize(HEAD_DISP, Image.LANCZOS)
        img.paste(view, (card_x + 35, card_y + 10))
        draw_data(d, card_x + 22, card_y + DATA_DY, pid, tele, m, level, grid)

    def draw_legend(d):
        items = [
            ("structure", (79, 182, 242)),
            ("tongue", (91, 227, 129)),
            ("jaw", (255, 93, 64)),
            ("lips", (255, 115, 207)),
            ("velum / teeth", (238, 246, 248)),
        ]
        x, y = 650, 52
        for label, col in items:
            d.rectangle([x, y + 3, x + 7, y + 10], fill=col)
            d.text((x + 11, y), label, font=f_gauge, fill=(120, 160, 180))
            x += 11 + int(f_gauge.getlength(label)) + 18

    def compose(t: float) -> Image.Image:
        img = Image.new("RGB", (W, H), BG)
        d = ImageDraw.Draw(img)
        d.text((30, 8), TITLE, font=f_title, fill=INK)
        d.text((30, 52), SUBTITLE, font=f_sub, fill=TEXT)
        d.text((820, 8), f"{t:5.2f} / {total:.2f} s", font=f_tiny, fill=TEXT)
        fi = min(round(t * FPS), n_total - 1)
        strip = Image.open(STRIPS / f"{fi:05d}.png").convert("RGB")
        card_bg = Image.new("RGB", HEAD, CARD_BG)
        for i, pid in enumerate(PARTS):
            panel = strip.crop((i * HEAD[0], 0, (i + 1) * HEAD[0], HEAD[1]))
            panel = ImageChops.add(panel, card_bg)
            cx, cy = CARD_X[i % 2], CARD_Y[i // 2]
            tp = max(0.0, t - DELAY[pid])
            idx = min(int(tp * 100), len(frames[pid]) - 1)
            tele = teles[pid].sample(tp) if teles[pid] is not None else None
            m = pitch_at(timelines[pid], tp)
            level = float(levels[pid][min(int(tp * FPS), len(levels[pid]) - 1)])
            draw_card(d, img, panel, cx, cy, pid, tele, m, level,
                      frames[pid][idx].get("grid"), zooms[pid][fi])
        draw_wave(d, t)
        px = WAVE_BOX[0] + (WAVE_BOX[2] - WAVE_BOX[0]) * (t / total)
        d.line([(px, WAVE_BOX[1] - 4), (px, WAVE_BOX[3] + 4)], fill=ACCENT)
        draw_legend(d)
        return img

    if preview:
        sheet = Image.new("RGB", (W, H), BG)
        times = (1.0, 5.0, 10.0, 17.0)
        for k, t in enumerate(times):
            small = compose(t).resize((W // 2, H // 2), Image.LANCZOS)
            sheet.paste(small, ((k % 2) * W // 2, (k // 2) * H // 2))
        sheet.save(HERE / "preview-3d.png")
        print("-> preview-3d.png")
        return

    if still is not None:
        compose(still).save(HERE / f"frame-{still:g}s-3d.png")
        print(f"-> frame-{still:g}s-3d.png")
        return

    if compare:
        new = compose(6.2)
        new.save(HERE / "frame-6s-3d.png")
        old = Image.open(OLD / "frame-6s.png").convert("RGB")
        band = 38
        width = max(new.width, old.width)
        sheet = Image.new("RGB", (width, band + new.height + band + old.height), BG)
        d = ImageDraw.Draw(sheet)
        d.text((30, 10), "NEW - CHIMERA anatomy3d.ts, portrait cards, 60 fps", font=f_sub, fill=INK)
        sheet.paste(new, ((width - new.width) // 2, band))
        d.text((30, band + new.height + 10), "OLD - hand-drawn 2D approximations",
               font=f_sub, fill=(150, 150, 150))
        sheet.paste(old, ((width - old.width) // 2, band + new.height + band))
        sheet.save(HERE / "compare-3d-old.png")
        print("-> compare-3d-old.png")
        return

    out = HERE.parent / "somebody-to-love-3d.mp4"
    staged = out.with_name(out.stem + ".tmp.mp4")
    silent = HERE / "heads-engine-3d-silent.mp4"
    writer = imageio_ffmpeg.write_frames(
        str(silent), (W, H), fps=FPS, codec="libx264",
        output_params=["-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium"],
        macro_block_size=2,
    )
    writer.send(None)
    n_frames = int(total * FPS)
    for i in range(n_frames):
        writer.send(compose(i / FPS).tobytes())
        if i % 120 == 0:
            print(f"  {i}/{n_frames}")
    writer.close()
    print("video track done, muxing audio...")
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run([
        ff, "-y", "-i", str(silent), "-i", str(AUDIO),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(staged),
    ], check=True, capture_output=True)
    staged.replace(out)
    print(f"-> {out}  {out.stat().st_size / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()

