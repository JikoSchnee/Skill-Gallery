#!/usr/bin/env python3
"""Mix the four rendered voices into the 60.00 s stereo track.

`chimera render notes` writes one mono 48 kHz WAV per voice (60.00 s, one syllable per note).
This applies the same mix shape the Bohemian piece used — per-voice gain, a SATB pan position,
a few ms of delay between the cards (so the heads can follow their own audio), and a short
comb reverb — then normalises to a peak of 0.89 and writes:

    ../audio/somebody-to-love-mix.wav        48 kHz stereo, exactly 60.00 s   (the master)
    ../audio/voice-P1-bass.wav ...     the four dry stems, one per voice
    ../audio/levels.json               peaks / RMS per voice and for the mix

    python mix_audio.py
"""

from __future__ import annotations

import json
import math
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
WAV = HERE / "wav"
OUT = HERE.parent / "audio"
RATE = 48000
DURATION = 60.0
CEILING = 0.89

PARTS = ["P1", "P2", "P3", "P4"]
ROLE = {"P1": "lead", "P2": "high", "P3": "middle", "P4": "low"}
# SATB balance: the bass carries the root, the soprano the tune; both a touch above the middle.
GAINS = {"P1": 0.90, "P2": 0.62, "P3": 0.62, "P4": 0.62}
PANS = {"P1": -1.0, "P2": -1 / 3, "P3": 1 / 3, "P4": 1.0}
DELAYS = {"P1": 0, "P2": 13, "P3": 18, "P4": 23}   # ms, matches render_video.py
# short comb reverb (cathedral-ish, a little drier than the 51 s Bohemian mix)
COMBS = ((0.037, 0.22), (0.061, 0.15), (0.097, 0.10), (0.151, 0.06))


def read_mono(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        rate, ch = w.getframerate(), w.getnchannels()
        raw = w.readframes(w.getnframes())
    assert rate == RATE, f"{path}: {rate} Hz"
    x = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    if ch == 2:
        x = x.reshape(-1, 2).mean(axis=1)
    return x


def comb(y: np.ndarray, d: int, g: float) -> None:
    """y[n] += g*y[n-d], blockwise (exactly the sample loop, two orders of magnitude faster)."""
    if d <= 0 or g == 0.0:
        return
    n = len(y)
    for start in range(d, n, d):
        end = min(start + d, n)
        y[start:end] += g * y[start - d:end - d]


def main() -> None:
    n = int(round(DURATION * RATE))
    harmony = sorted((HERE.parent / "voices").glob("H*.json"))
    harmonies = [path.stem for path in harmony]
    pans = PANS | {pid: (-0.65 if index % 2 == 0 else 0.65)
                   for index, pid in enumerate(harmonies)}
    gains = GAINS | dict.fromkeys(harmonies, 0.39)
    delays = DELAYS | {pid: 10 + index * 7 for index, pid in enumerate(harmonies)}
    roles = ROLE | dict.fromkeys(harmonies, "backing")
    parts = {pid: read_mono(WAV / f"{pid}.wav") for pid in PARTS + harmonies}
    for pid, x in parts.items():
        if len(x) > n:
            raise SystemExit(f"{pid}: {len(x)} samples exceed {n}")
        parts[pid] = np.pad(x, (0, n - len(x)))

    L = np.zeros(n, dtype=np.float64)
    R = np.zeros(n, dtype=np.float64)
    for pid in parts:
        x = parts[pid].astype(np.float64)
        pan = pans[pid] * 0.8
        angle = (pan + 1.0) * math.pi / 4.0
        gl, gr = math.cos(angle) * gains[pid], math.sin(angle) * gains[pid]
        off = delays[pid] * RATE // 1000
        m = min(len(x), n - off)
        L[off:off + m] += x[:m] * gl
        R[off:off + m] += x[:m] * gr

    for delay_s, g in COMBS:
        d = int(delay_s * RATE)
        comb(L, d, g)
        comb(R, d, g)

    # fades: a breath in at the top, and a clean ending at 60.00 s
    fin = int(0.010 * RATE)
    L[:fin] *= np.linspace(0.0, 1.0, fin)
    R[:fin] *= np.linspace(0.0, 1.0, fin)
    fout = int(0.150 * RATE)
    shape = np.linspace(1.0, 0.0, fout) ** 0.5
    L[-fout:] *= shape
    R[-fout:] *= shape

    peak = float(max(np.abs(L).max(), np.abs(R).max())) or 1.0
    k = CEILING / peak
    L *= k
    R *= k

    OUT.mkdir(parents=True, exist_ok=True)
    inter = np.empty(n * 2, dtype="<i2")
    inter[0::2] = np.clip(L, -1, 1) * 32767
    inter[1::2] = np.clip(R, -1, 1) * 32767
    mix = OUT / "somebody-to-love-mix.wav"
    with wave.open(str(mix), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(inter.tobytes())

    # dry stems next to the master, named by voice, for listening to one part at a time
    for pid in parts:
        with wave.open(str(OUT / f"voice-{pid}-{roles[pid]}.wav"), "wb") as stem:
            stem.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            stem.writeframes((parts[pid] * 32768).astype("<i2").tobytes())

    levels = {
        "duration": len(L) / RATE,
        "rate": RATE,
        "voices": {
            pid: {
                "role": roles[pid],
                "gain": gains[pid],
                "pan": pans[pid],
                "delay_ms": delays[pid],
                "peak": round(float(np.abs(parts[pid]).max()), 4),
                "rms": round(float(np.sqrt((parts[pid].astype(np.float64) ** 2).mean())), 4),
            }
            for pid in parts
        },
        "mix": {
            "peak": round(float(max(np.abs(L).max(), np.abs(R).max())), 4),
            "rms": round(float(np.sqrt((L ** 2 + R ** 2).mean() / 2)), 4),
            "comb_reverb": [{"delay_s": d, "gain": g} for d, g in COMBS],
        },
    }
    (OUT / "levels.json").write_text(json.dumps(levels, indent=1), encoding="utf-8")

    print(f"-> {mix}  {len(L) / RATE:.3f} s  {mix.stat().st_size / 1024:.0f} KB  "
          f"peak {levels['mix']['peak']}  rms {levels['mix']['rms']}")
    for pid in parts:
        v = levels["voices"][pid]
        print(f"  {pid} {v['role']:8s} gain {v['gain']}  pan {v['pan']:+.2f}  "
              f"delay {v['delay_ms']:2d} ms  peak {v['peak']:.3f}  rms {v['rms']:.3f}")


if __name__ == "__main__":
    main()
