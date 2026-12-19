#!/usr/bin/env python3
"""Mix four CHIMERA voices with the 22 s band bed for the opening line."""

from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RATE = 48000
DURATION = 18.0
CEILING = 0.89
VOICES = {"P1": 0.98, "P2": 0.64, "P3": 0.62, "P4": 0.64}
PANS = {"P1": -0.9, "P2": -0.35, "P3": 0.35, "P4": 0.9}
DELAYS = {"P1": 0, "P2": 13, "P3": 18, "P4": 23}
BAND = 0.48


def read(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        n, ch, rate = w.getnframes(), w.getnchannels(), w.getframerate()
        raw = w.readframes(n)
    assert rate == RATE, (path, rate)
    x = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    if ch == 2:
        x = x.reshape(-1, 2).mean(axis=1)
    return x


def main() -> None:
    n = int(round(DURATION * RATE))
    band = read(HERE / "audio" / "band-18.wav")[:n]
    band = np.pad(band, (0, n - len(band)))

    L = np.zeros(n, dtype=np.float64)
    R = np.zeros(n, dtype=np.float64)

    # band bed: slightly wide, instruments behind the voices
    L += band * BAND
    R += band * BAND

    for pid, gain in VOICES.items():
        x = read(HERE / "heads-engine" / "wav" / f"{pid}.wav")
        x = x[:n]
        x = np.pad(x, (0, n - len(x)))
        pan = PANS[pid] * 0.8
        angle = (pan + 1) * math.pi / 4
        gl, gr = math.cos(angle) * gain, math.sin(angle) * gain
        off = DELAYS[pid] * RATE // 1000
        m = n - off
        L[off:off + m] += x[:m] * gl
        R[off:off + m] += x[:m] * gr

    # gentle short room
    for delay_s, g in ((0.031, 0.16), (0.047, 0.11), (0.083, 0.07)):
        d = int(delay_s * RATE)
        for arr in (L, R):
            for start in range(d, n, d):
                end = min(start + d, n)
                arr[start:end] += g * arr[start - d:end - d]

    fin, fout = int(0.010 * RATE), int(0.150 * RATE)
    L[:fin] *= np.linspace(0, 1, fin)
    R[:fin] *= np.linspace(0, 1, fin)
    shape = np.linspace(1, 0, fout) ** 0.5
    L[-fout:] *= shape
    R[-fout:] *= shape

    peak = float(max(np.abs(L).max(), np.abs(R).max())) or 1.0
    L *= CEILING / peak
    R *= CEILING / peak

    out = HERE / "audio" / "somebody-to-love-mix.wav"
    inter = np.empty(n * 2, dtype="<i2")
    inter[0::2] = np.clip(L, -1, 1) * 32767
    inter[1::2] = np.clip(R, -1, 1) * 32767
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(inter.tobytes())
    print(f"-> {out}  {len(L)/RATE:.3f}s  peak {CEILING}  "
          f"band_rms {np.sqrt((band.astype(np.float64)**2).mean()):.4f}")


if __name__ == "__main__":
    main()
