#!/usr/bin/env python3
"""Read `chimera render notes --tele` files (CHTL v1) for the head renderer.

Frame layout (little-endian f32), documented in crates/chimera-cli/src/render.rs:
  11 scalars: phLen, orLen, velumPort, f0, voicing, pLung, outRms, noiseLevel,
              noiseNode, gate, clock
  artic[17], phAreas[nPh], orAreas[nOr], pressureRms[nPh+nOr], flow[nPh+nOr],
  glottalArea[32], glottalFlow[32]
"""

from __future__ import annotations

import struct

import numpy as np

N_ARTIC = 17
N_SCOPE = 32


class Tele:
    def __init__(self, path: str):
        raw = open(path, "rb").read()
        if raw[:4] != b"CHTL":
            raise ValueError(f"{path}: not a CHTL telemetry file")
        ver, fs, hop, nfr, flen, nart, nph, nor, nscope = struct.unpack_from("<9I", raw, 4)
        if ver != 1 or nart != N_ARTIC or nscope != N_SCOPE:
            raise ValueError(f"{path}: unsupported CHTL v{ver} ({nart} artic, {nscope} scope)")
        d = np.frombuffer(raw, dtype="<f4", offset=48).reshape(nfr, flen).astype(np.float64)
        i = 0
        self.clock = d[:, 10].copy()
        self.ph_len = d[:, 0].copy()
        self.or_len = d[:, 1].copy()
        self.velum_port = d[:, 2].copy()
        self.f0 = d[:, 3].copy()
        self.voicing = d[:, 4].copy()
        self.p_lung = d[:, 5].copy()
        self.out_rms = d[:, 6].copy()
        self.noise = d[:, 7].copy()
        self.noise_node = d[:, 8].copy()
        self.gate = d[:, 9].copy()
        i = 11 + nart
        ph_a = d[:, i:i + nph]
        i += nph
        or_a = d[:, i:i + nor]
        i += nor
        self.pressure = d[:, i:i + nph + nor]
        i += nph + nor
        self.flow = d[:, i:i + nph + nor]
        i += nph + nor
        self.glottal_area = d[:, i:i + nscope]
        i += nscope
        self.glottal_flow = d[:, i:i + nscope]
        self.area = np.concatenate([ph_a, or_a], axis=1)
        # section centres along the tract (cm from the glottis)
        s_ph = (np.arange(nph) + 0.5) / nph * self.ph_len[:, None]
        s_or = self.ph_len[:, None] + (np.arange(nor) + 0.5) / nor * self.or_len[:, None]
        self.s = np.concatenate([s_ph, s_or], axis=1)

    def sample(self, t: float) -> dict:
        """Interpolate the 62.5 Hz telemetry to time `t` (s)."""
        n = len(self.clock)
        j = int(np.searchsorted(self.clock, t))
        if j <= 0:
            j, w = 0, 0.0
        elif j >= n:
            j, w = n - 1, 0.0
        else:
            t0, t1 = self.clock[j - 1], self.clock[j]
            w = 0.0 if t1 <= t0 else min(1.0, max(0.0, (t - t0) / (t1 - t0)))
            j -= 1

        def lerp(a):
            if j + 1 < n:
                return a[j] * (1.0 - w) + a[j + 1] * w
            return a[j].copy()

        def lerp1(a):
            if j + 1 < n:
                return float(a[j] * (1.0 - w) + a[j + 1] * w)
            return float(a[j])

        return {
            "p_lung": lerp1(self.p_lung),
            "f0": lerp1(self.f0),
            "voicing": lerp1(self.voicing),
            "rms": lerp1(self.out_rms),
            "velum_port": lerp1(self.velum_port),
            "noise": lerp1(self.noise),
            "noise_node": lerp1(self.noise_node),
            "gate": lerp1(self.gate),
            "ph_len": lerp1(self.ph_len),
            "or_len": lerp1(self.or_len),
            "s": lerp(self.s),
            "area": lerp(self.area),
            "pressure": lerp(self.pressure),
            "flow": lerp(self.flow),
            "glottal": lerp(self.glottal_area),
        }


def pressure_norm(p):
    """A 0..1 visual weight for RMS pressure (Pa-ish); p99 ≈ 8e3."""
    return min(1.0, max(0.0, (np.log10(max(1.0, p)) - 1.7) / 2.6))


def flow_norm(q):
    return min(1.0, abs(q) / 800.0)


def noise_norm(n):
    return min(1.0, max(0.0, (np.log10(max(1.0, n)) - 0.5) / 2.0))
