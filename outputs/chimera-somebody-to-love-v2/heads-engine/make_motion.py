#!/usr/bin/env python3
"""Build per-part face-motion tracks from each voice's own lyrics and note rhythm.

The 3D harness used to nod on a shared 70 BPM sine. This script replaces that with two
event-driven springs per part:

  - a 2.4 Hz nod spring kicked at each lyric syllable / note onset (small kick on melisma);
  - a slow 1.1 Hz tilt spring whose target flips at each *word*, holds through melisma, and
    returns to zero in rests.

Inputs:  ../harmony-full/voices/segA/P*.json  (bpm, t0, lyrics, notes)
         `chimera syllables "<lyrics>"`       (one syllable per sounding note)
Outputs: 3d/motion/P*.json  {"rate":100, "body":..., "frames":[[nod,tilt], ...]}
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
VOICES = HERE.parent / "voices"
OUT = HERE / "3d" / "motion"
CHIMERA = Path(r"S:\dsh-chimera\chimera\target\release\chimera.exe")
RATE = 100
DURATION = 18.0
N = int(DURATION * RATE) + 1  # 0 .. 51.00 s inclusive
BODIES = {"P1": "male", "P2": "female", "P3": "female", "P4": "male"}

# nod spring: Expression's nodSpring is 2.4 Hz, damping 0.42
NOD_HZ, NOD_DAMP = 2.4, 0.42
NOD_K = (2 * math.pi * NOD_HZ) ** 2
NOD_C = 2 * NOD_DAMP * 2 * math.pi * NOD_HZ
# the spring response to a unit kick is ~0.06 rad; scale it to a visible nod
NOD_GAIN = 2.0
# tilt spring: slower, critically-ish damped
TILT_HZ, TILT_DAMP = 1.1, 0.62
TILT_K = (2 * math.pi * TILT_HZ) ** 2
TILT_C = 2 * TILT_DAMP * 2 * math.pi * TILT_HZ


def clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def note_events(melody: dict):
    """Sounding notes with times, durations, midi; rests are skipped."""
    bpm = float(melody["bpm"])
    t0 = float(melody.get("t0", 0.3))
    beat = 60.0 / bpm
    t = t0
    out = []
    for midi, beats in melody["notes"]:
        dur = float(beats) * beat
        if midi > 0:
            out.append({"start": t, "end": t + dur, "dur": dur, "midi": int(midi)})
        t += dur
    return out


def syllables_for(melody: dict, n: int, pid: str):
    """One syllable per sounding note, from the same front end `render notes` uses."""
    if "syllables" in melody:
        assert len(melody["syllables"]) == n
        return melody["syllables"], "midi"
    try:
        res = subprocess.run(
            [str(CHIMERA), "syllables", melody["lyrics"]],
            capture_output=True, text=True, encoding="utf-8", timeout=60,
        )
        if res.returncode != 0:
            raise RuntimeError(res.stderr.strip() or f"exit {res.returncode}")
        syl = json.loads(res.stdout)
        if len(syl) != n:
            raise RuntimeError(f"{len(syl)} syllables for {n} notes")
        return syl, "cli"
    except Exception as exc:
        print(f"{pid}: syllables fallback ({exc})", file=sys.stderr)
        return [
            {"text": f"n{i}", "nucleus": {"stress": 1}, "melisma": False,
             "wordEnd": True, "phraseEnd": False}
            for i in range(n)
        ], "fallback"


def build(pid: str) -> dict:
    melody = json.loads((VOICES / f"{pid}.json").read_text(encoding="utf-8"))
    notes = note_events(melody)
    syl, source = syllables_for(melody, len(notes), pid)
    midis = [n["midi"] for n in notes]
    med = sorted(midis)[len(midis) // 2]

    # pair notes with syllables (both are in sounding-note order)
    words = 0
    melismas = 0
    prev_midi = 0
    flip = 1.0
    for n, s in zip(notes, syl):
        stress = int((s.get("nucleus") or {}).get("stress", 1))
        melisma = bool(s.get("melisma"))
        stress_w = 1.25 if stress >= 2 else 1.0 if stress == 1 else 0.8
        dur_w = 0.80 + 0.30 * min(1.0, n["dur"] / 1.5)
        if s.get("phraseEnd"):
            dur_w *= 1.10
        if melisma:
            n["impulse"] = NOD_GAIN * 0.30 * stress_w
            melismas += 1
        else:
            n["impulse"] = NOD_GAIN * 1.0 * stress_w * dur_w
            words += 1
        n["word"] = not melisma
        n["stress_w"] = stress_w
        n["delta"] = (n["midi"] - prev_midi) if prev_midi else 0
        prev_midi = n["midi"]
        n["flip"] = 0.0

    # word-level tilt target: flip sign at each word onset
    for n in notes:
        if n["word"]:
            flip = -flip
            amp = 0.050 + 0.020 * n["stress_w"] + 0.012 * min(1.0, n["dur"] / 1.5)
            n["tilt_target"] = flip * amp + 0.020 * (1 if n["delta"] > 0 else -1 if n["delta"] < 0 else 0)
        else:
            n["tilt_target"] = None  # keep previous target

    nod_x = nod_v = 0.0
    tilt_x = tilt_v = 0.0
    tilt_target = 0.0
    bias = 0.0
    active_midi = 0
    active_start = 0.0
    active_end = -1.0
    active_long = False
    ni = 0
    frames = []
    dt = 1.0 / RATE

    for i in range(N):
        t = i / RATE
        # apply every note that starts at or before this tick
        while ni < len(notes) and notes[ni]["start"] <= t + 1e-9:
            n = notes[ni]
            nod_v -= n["impulse"]
            if n["word"] and n["tilt_target"] is not None:
                tilt_target = clamp(n["tilt_target"], -0.10, 0.10)
            active_midi = n["midi"]
            active_start = n["start"]
            active_end = n["end"]
            active_long = n["dur"] > 1.5
            ni += 1

        active = t < active_end
        if not active and t > active_end + 0.12:
            tilt_target = 0.0
            active_midi = 0
            active_long = False

        # pitch bias: high notes chin up, low notes down (smooth 0.2 s)
        target_bias = 0.04 * math.tanh((active_midi - med) / 12.0) if active_midi else 0.0
        bias += (target_bias - bias) * (1.0 - math.exp(-dt / 0.2))

        # springs
        nod_v += (-NOD_K * nod_x - NOD_C * nod_v) * dt
        nod_x += nod_v * dt
        tilt_v += (-TILT_K * (tilt_x - tilt_target) - TILT_C * tilt_v) * dt
        tilt_x += tilt_v * dt

        sway = 0.0
        if active and active_long:
            sway = 0.010 * math.sin(2 * math.pi * 0.45 * (t - active_start))

        nod = clamp(nod_x + bias, -0.18, 0.12)
        tilt = clamp(tilt_x + sway, -0.11, 0.11)
        frames.append([round(nod, 5), round(tilt, 5)])

    return {
        "pid": pid,
        "body": BODIES[pid],
        "frames": frames,
        "words": words,
        "melismas": melismas,
        "source": source,
        "nod": (min(f[0] for f in frames), max(f[0] for f in frames)),
        "tilt": (min(f[1] for f in frames), max(f[1] for f in frames)),
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for pid in ("P1", "P2", "P3", "P4"):
        m = build(pid)
        path = OUT / f"{pid}.json"
        path.write_text(json.dumps({"rate": RATE, "body": m["body"], "frames": m["frames"]},
                                   separators=(",", ":")), encoding="utf-8")
        print(f"{pid}: {len(m['frames'])} frames, words {m['words']}, melisma {m['melismas']}, "
              f"syllables {m['source']}, nod {m['nod'][0]:.3f}..{m['nod'][1]:.3f}, "
              f"tilt {m['tilt'][0]:.3f}..{m['tilt'][1]:.3f} -> {path}")


if __name__ == "__main__":
    main()


