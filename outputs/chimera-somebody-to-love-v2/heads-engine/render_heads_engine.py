#!/usr/bin/env python3
"""Draw the four singing heads from CHIMERA's own anatomy (HumanFrame), not by hand.

Every visible articulator comes straight out of the engine: `chimera render notes ... --frame`
writes, per 100 Hz tick, the polylines `HumanFrame` computed for the current `HumanArtic`
(outer/inner wall, tongue, velum, lips, teeth, jaw bone, epiglottis, nasal floor, glottis,
tongue centre/radius), in body coordinates (cm, glottis at the origin), plus the semipolar
measurement grid (49 rays: inner/outer end, area, arc length, region).  This module maps those
points to the panel; it does not re-map them through the tract's template transform.

On top of the frame it draws the engine's measurements: the grid lit by sound pressure/flow
(from `--tele`), tongue–palate contact, the velum port / nasal path, turbulence at an open
constriction, the glottal-area waveform, and afterglow trails of the last few frames.

The skin, skull, eye and laryngeal cartilages are not part of `HumanFrame`; they are the fixed
outlines the engine's own 2D anatomy view draws around it (port of src/ui/render/profile.ts,
`buildProfile`).  They use the same `P`/`B` body transforms as that view.

    python render_heads_engine.py             # still-*.png diagnostics
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from chimera_tele import noise_norm, pressure_norm, flow_norm

HERE = Path(__file__).resolve().parent
FRAMES = HERE / "frames"

# The engine's visible head box (src/ui/render/anatomy.ts HEAD), body cm.
VIEW = (-9.4, 10.25, -4.55, 23.5)

BG = (9, 13, 17)
ACCENT = (255, 176, 64)
TEXT = (150, 220, 190)
GRID_BLUE = (104, 158, 200)

# body name -> (scale k, pharynx factor); from BODY_MALE/FEMALE/CHILD
BODIES = {
    "male": (1.0, 1.0),
    "female": (0.9, 0.88),
    "child": (0.74, 0.8),
}


def catmull(points, per=4):
    """Catmull–Rom through points, `per` samples per segment (geom.ts catmullRom)."""
    pts = list(points)
    if len(pts) < 3:
        return pts
    out = []
    for i in range(len(pts) - 1):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(len(pts) - 1, i + 2)]
        for k in range(per):
            t = k / per
            t2, t3 = t * t, t * t * t
            out.append((
                0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t
                       + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                       + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t
                       + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                       + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
            ))
    out.append(pts[-1])
    return out


def rotate_about(p, c, phi):
    dx, dy = p[0] - c[0], p[1] - c[1]
    cs, sn = math.cos(phi), math.sin(phi)
    return (c[0] + dx * cs - dy * sn, c[1] + dx * sn + dy * cs)


def ellipse(c, rx, ry, rot=0.0, n=40):
    cr, sr = math.cos(-rot), math.sin(-rot)
    out = []
    for i in range(n + 1):
        a = (i / n) * math.tau
        x, y = math.cos(a) * rx, math.sin(a) * ry
        out.append((c[0] + x * cr - y * sr, c[1] + x * sr + y * cr))
    return out


def round_rect(p0, p1, r):
    x0, x1 = min(p0[0], p1[0]), max(p0[0], p1[0])
    y0, y1 = min(p0[1], p1[1]), max(p0[1], p1[1])
    rr = min(r, (x1 - x0) / 2, (y1 - y0) / 2)
    out = []

    def corner(cx, cy, a0):
        for i in range(7):
            a = a0 + (i / 6) * (math.pi / 2)
            out.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))

    corner(x1 - rr, y1 - rr, 0)
    corner(x0 + rr, y1 - rr, math.pi / 2)
    corner(x0 + rr, y0 + rr, math.pi)
    corner(x1 - rr, y0 + rr, 3 * math.pi / 2)
    out.append(out[0])
    return out


def wall_x(y):
    """posterior pharyngeal wall x at template height y (profile.ts wallX)"""
    return -1.2 - 0.025 * y


def tint(c, bg, t):
    """c at t of its brightness over bg."""
    return tuple(int(bg[i] + (c[i] - bg[i]) * t) for i in range(3))


def blend(a, b, t):
    """a → b at t (0..1)."""
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


class Head:
    """One panel: body space -> pixels, and the fixed outlines around the engine frame."""

    def __init__(self, size, name, body, ink, ss=2):
        self.out = size
        self.ss = ss
        self.w, self.h = size[0] * ss, size[1] * ss
        self.name, self.body = name, body
        self.ink = ink
        self.k, self.ph = BODIES[body]
        self.dim = tint(ink, BG, 0.55)
        self.soft = tint(ink, BG, 0.26)
        self.faint = tint(ink, BG, 0.14)
        self.ghost = tint(ink, BG, 0.075)
        self.bone = tint((208, 208, 196), BG, 0.55)
        x0, x1, y0, y1 = VIEW
        pad = 8 * ss
        self.s = min((self.w - 2 * pad) / (x1 - x0), (self.h - 2 * pad) / (y1 - y0))
        self.ox = pad + ((self.w - 2 * pad) - (x1 - x0) * self.s) / 2 - x0 * self.s
        self.oy = pad + ((self.h - 2 * pad) - (y1 - y0) * self.s) / 2 + y1 * self.s
        # fixed landmarks the jaw rotates about (body cm)
        self.condyle = self.P(-2.5, 10.5)
        self.jaw_ref = self.P(6.95, 7.75)
        self.jaw_len = math.dist(self.condyle, self.jaw_ref)

    # ---- the engine's two body transforms (human.rs p(), profile.ts bodyPoint) ----
    def P(self, x, y):
        xx = 0.5 + (x - 0.5) * 0.86 if x > 0.5 else x
        yy = 7.0 - (7.0 - y) * self.ph if y < 7.0 else y
        return (xx * self.k, yy * self.k)

    def B(self, x, y):
        yy = 7.0 - (7.0 - y) * self.ph if y < 7.0 else y
        return (x * self.k, yy * self.k)

    def jaw_phi(self, f):
        """Jaw rotation from the engine's own jaw-bone point (its rest is P(7.25, 6.75))."""
        rest = self.P(7.25, 6.75)
        p = f["jaw_bone"][0]
        return (math.atan2(p[1] - self.condyle[1], p[0] - self.condyle[0])
                - math.atan2(rest[1] - self.condyle[1], rest[0] - self.condyle[0]))

    def J(self, p, phi):
        return rotate_about(p, self.condyle, phi)

    def Jt(self, x, y, phi):
        """Template point carried by the jaw (profile.ts jawFn)."""
        return self.J(self.P(x, y), phi)

    # ---- pixels ----
    def px(self, p):
        return (self.ox + p[0] * self.s, self.oy - p[1] * self.s)

    def poly(self, pts):
        return [self.px(p) for p in pts]

    def line(self, d, pts, fill, width=1, joint="curve"):
        if len(pts) >= 2:
            d.line(self.poly(pts), fill=fill, width=max(1, round(width * self.ss)), joint=joint)

    # ---- fixed outlines from the engine's anatomy view ----
    def skin(self, f, phi):
        ul_out = f["upper_lip"][7:]          # edge -> nose
        ll_out = f["lower_lip"][7:]          # edge -> chin
        neck = catmull([
            self.B(2.3, -4.6), self.B(2.38, -1.5), self.B(2.52, 0.4), self.B(3.0, 1.7),
            self.Jt(5.3, 3.0, phi), self.Jt(7.25, 3.35, phi),
            self.Jt(7.95, 4.6, phi), self.Jt(7.55, 5.7, phi),
        ], 4)
        face = catmull([
            ul_out[-1], self.B(7.05, 10.6), self.B(7.75, 10.78), self.B(8.75, 11.05),
            self.B(9.25, 11.65), self.B(8.95, 12.6), self.B(8.35, 13.9), self.B(7.7, 15.0),
            self.B(7.95, 16.1), self.B(7.9, 18.1), self.B(6.9, 20.5),
        ], 4)
        cranium = catmull([
            self.B(6.9, 20.5), self.B(3.0, 22.9), self.B(-2.2, 22.7), self.B(-6.9, 19.6),
            self.B(-8.7, 15.4), self.B(-8.3, 11.9), self.B(-7.4, 8.9), self.B(-6.8, 4.8),
            self.B(-6.6, 0), self.B(-6.6, -4.6),
        ], 4)
        return (ul_out + face[1:] + cranium[1:]), (neck + ll_out[::-1])

    def fixed(self, d, f, phi):
        upper, lower = self.skin(f, phi)
        self.line(d, upper, self.dim, 2)
        self.line(d, lower, self.dim, 2)

        skull = catmull([
            self.B(7.0, 16.2), self.B(7.3, 18.5), self.B(6.0, 20.7), self.B(3.0, 22.1),
            self.B(-2.0, 22.0), self.B(-6.3, 19.2), self.B(-7.9, 15.3), self.B(-7.4, 12.6),
            self.B(-4.6, 12.2), self.B(-2.2, 13.3), self.B(1.0, 13.7), self.B(4.1, 14.1),
            self.B(6.2, 14.9),
        ], 4)
        self.line(d, skull, self.faint, 1)

        # ghosted fixed structures of the same anatomy view: they give the head its shape
        # behind the bright engine frame, and the brain/sulcus fill the cranium.
        brain = catmull([
            self.B(6.55, 16.3), self.B(6.75, 18.4), self.B(5.5, 20.1), self.B(2.8, 21.4),
            self.B(-1.9, 21.3), self.B(-5.8, 18.8), self.B(-7.1, 15.4), self.B(-6.7, 13.1),
            self.B(-4.4, 12.8), self.B(-2.1, 13.9), self.B(1.0, 14.3), self.B(4.0, 14.7),
            self.B(5.9, 15.4),
        ], 4)
        self.line(d, brain, self.faint, 1)
        self.line(d, catmull([self.B(5.4, 19.4), self.B(2.4, 20.5),
                              self.B(-1.4, 20.4), self.B(-4.8, 18.4)], 4), self.ghost, 1)

        # cervical vertebrae behind the pharynx
        for i in range(9):
            y0 = -4.4 + i * 1.75
            if y0 > 10.5:
                break
            x0 = wall_x(y0) - 2.25
            self.line(d, round_rect(self.P(x0, y0 + 1.4), self.P(x0 + 1.6, y0), 0.32 * self.k),
                      self.ghost, 1)

        # vocal folds' vertical extent, hyoid, trachea and its rings
        g = f["glottis"]
        k = self.k
        self.line(d, [self.P(-5.3, -4.6), self.P(-4.5, -4.6), self.P(-4.5, 11.8),
                      self.P(-5.1, 12.4), self.P(-5.6, 11.6)], self.ghost, 1)
        self.line(d, [self.P(-5.1, -4.6), self.P(-4.7, -4.6), self.P(-4.72, 11.4),
                      self.P(-5.15, 11.6)], self.ghost, 1)
        hy = (self.P(1.6, 0)[0], self.P(0, 2.9)[1] + 0.6 * g[1])
        self.line(d, ellipse(hy, 0.5 * k, 0.28 * k, 0.3, 24), self.ghost, 1)
        self.line(d, [(g[0] - 0.65 * k, g[1]), (g[0] - 0.75 * k, -4.8)], self.ghost, 1)
        self.line(d, [(g[0] + 0.75 * k, g[1]), (g[0] + 0.95 * k, -4.8)], self.ghost, 1)
        for i in range(4):
            y = g[1] - (0.9 + i) * k
            if y < -4.4:
                break
            self.line(d, [(g[0] + 0.8 * k, y), (g[0] + 1.05 * k, y - 0.05),
                          (g[0] + 1.05 * k, y - 0.5 * k), (g[0] + 0.82 * k, y - 0.45 * k),
                          (g[0] + 0.8 * k, y)], self.ghost, 1)

        nasal = catmull([
            self.B(0.3, 11.2), self.B(1.1, 10.25), self.B(2.7, 10.75), self.B(4.6, 10.85),
            self.B(6.4, 10.65), self.B(7.6, 10.85), self.B(8.45, 11.3), self.B(8.0, 12.2),
            self.B(6.7, 13.4), self.B(4.4, 13.9), self.B(1.8, 13.6), self.B(0.2, 12.6),
        ], 4)
        self.line(d, nasal, self.soft, 1)
        for cx, cy, rx, ry in ((3.0, 11.45, 2.1, 0.32), (3.5, 12.45, 1.9, 0.3),
                               (4.0, 13.3, 1.45, 0.22)):
            self.line(d, ellipse(self.B(cx, cy), rx * self.k, ry * self.k, -0.04, 24),
                      self.faint, 1)

        eye_c = self.B(6.5, 15.4)
        eye = ellipse(eye_c, 1.1 * self.k, 0.95 * self.k, 0.0, 32)
        self.line(d, eye, self.dim, 1)
        self.line(d, ellipse(eye_c, 0.34 * self.k, 0.34 * self.k, 0.0, 20), self.dim, 1)

    # ---- the engine frame itself ----
    def grid_color(self, v):
        """A cool measurement grid; amber where the pressure is high."""
        v = min(1.0, max(0.0, v))
        if v < 0.60:
            return tint(GRID_BLUE, BG, 0.22 + 0.58 * (v / 0.60))
        return blend(GRID_BLUE, ACCENT, (v - 0.60) / 0.40)

    def lumen(self, d, f):
        """The air between the two walls (outer then inner reversed)."""
        if len(f["outer"]) > 1 and len(f["inner"]) > 1:
            d.polygon(self.poly(f["outer"] + f["inner"][::-1]), fill=tint(self.ink, BG, 0.045))

    def grid_layer(self, d, f, tele, t):
        """The engine's measurement grid, lit by sound pressure (and flow)."""
        grid = f.get("grid") or []
        if not grid:
            return
        s_vals = [g["s"] for g in grid]
        p_vals = np.interp(s_vals, tele["s"], tele["pressure"]) if tele is not None else None
        q_vals = np.interp(s_vals, tele["s"], tele["flow"]) if tele is not None else None
        gate = tele.get("gate", 1.0) if tele is not None else 1.0
        for i, g in enumerate(grid):
            pn = pressure_norm(p_vals[i]) if p_vals is not None else 0.0
            qn = flow_norm(q_vals[i]) if q_vals is not None else 0.0
            v = max(pn, 0.7 * qn) * (0.10 + 0.90 * min(1.0, max(0.0, gate)))
            col = blend(BG, self.grid_color(v), 0.82)
            self.line(d, [tuple(g["i"]), tuple(g["o"])], col, 0.7 + 0.8 * v)
        # tongue–palate / tongue–teeth contact: a ray with (nearly) no air
        for g in grid:
            if g["r"] >= 2 and g["a"] < 0.18:
                i, o = g["i"], g["o"]
                self.line(d, [tuple(i), tuple(o)], ACCENT, 3)
                c = ((i[0] + o[0]) / 2, (i[1] + o[1]) / 2)
                r = 0.11
                d.ellipse([*self.px((c[0] - r, c[1] + r)), *self.px((c[0] + r, c[1] - r))],
                          fill=ACCENT)

    def noise_layer(self, d, tele, f, t):
        """Turbulence at the narrowest section (fricatives): the engine's noise level."""
        if tele is None or tele["noise"] < 5 or not f.get("grid"):
            return
        if min(g["a"] for g in f["grid"]) < 0.03:
            return  # a stop's closure, not a fricative's open constriction
        nz = noise_norm(tele["noise"])
        if nz < 0.18:
            return
        g = min(f["grid"], key=lambda q: q["a"])
        c = ((g["i"][0] + g["o"][0]) / 2, (g["i"][1] + g["o"][1]) / 2)
        col = tint((225, 255, 246), BG, 0.55 + 0.35 * nz)
        for ring in range(2):
            rr = (0.26 + 0.34 * nz) * (1.0 + 0.7 * ring)
            pts = []
            for k in range(14):
                a = math.tau * k / 14
                wob = 1.0 + 0.13 * math.sin(a * 4 + t * 23 + ring * 2.1)
                pts.append((c[0] + math.cos(a) * rr * wob, c[1] + math.sin(a) * rr * wob))
            self.line(d, pts + [pts[0]], col, 1)

    def trails(self, d, frames):
        """Afterglow: where the tongue, lips and jaw were a few ticks ago."""
        for k, fr in enumerate(frames):
            col = tint(self.ink, BG, 0.07 + 0.075 * k)
            self.line(d, fr["tongue"], col, 1)
            self.line(d, fr["upper_lip"][:7], col, 1)
            self.line(d, fr["lower_lip"][:7], col, 1)
            self.line(d, fr["jaw_bone"], col, 1)

    def glottal_inset(self, d, tele):
        """A small phase-locked glottal-area waveform in the empty cranium."""
        x0, y0, x1, y1 = (12 * self.ss, 24 * self.ss, 118 * self.ss, 82 * self.ss)
        d.rectangle([x0, y0, x1, y1], fill=(12, 18, 24), outline=self.faint)
        g = np.asarray(tele["glottal"], dtype=float)
        n = len(g)
        mx = max(0.03, float(g.max()))
        pts = []
        for i, v in enumerate(g):
            x = x0 + 3 * self.ss + (i / (n - 1)) * (x1 - x0 - 6 * self.ss)
            y = y1 - 4 * self.ss - (v / mx) * (y1 - y0 - 13 * self.ss)
            pts.append((x, y))
        d.line(pts, fill=self.ink, width=max(1, self.ss))
        try:
            font = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 9 * self.ss)
        except OSError:
            font = ImageFont.load_default()
        d.text((x0 + 3 * self.ss, y0 + 1 * self.ss), "glottis", font=font,
               fill=tint(self.ink, BG, 0.55))

    def frame(self, d, f, level):
        ink, dim, soft = self.ink, self.dim, self.soft
        vp = f.get("velum_port", 0.0)
        # nasal floor (the engine's nasal cavity centreline); lit when the port is open
        self.line(d, f["nasal_cavity"], ACCENT if vp > 0.04 else soft, 2 if vp > 0.04 else 1)

        # tongue: the engine's closed outline, filled
        if len(f["tongue"]) >= 3:
            d.polygon(self.poly(f["tongue"]), fill=tint(ink, BG, 0.13), outline=self.dim)
        self.line(d, f["tongue"], ink, 2)

        # tongue body circle (engine: centre + radius)
        if f["tongue_radius"] > 0:
            self.line(d, ellipse(f["tongue_center"], f["tongue_radius"], f["tongue_radius"], 0.0, 40),
                      self.faint, 1)

        # velum flap: the engine's port area decides whether it glows
        vp = f.get("velum_port", 0.0)
        vcol = ACCENT if vp > 0.04 else self.dim
        if len(f["velum"]) >= 3:
            d.polygon(self.poly(f["velum"]), fill=tint(vcol, BG, 0.12))
        self.line(d, f["velum"], vcol, 2 if vp > 0.04 else 1)

        # hard palate + posterior wall + upper lip's inner side (one engine polyline)
        self.line(d, f["outer"], ink, 2)
        # epiglottis -> tongue -> floor -> lower teeth -> lower lip's inner side
        self.line(d, f["inner"], ink, 2)

        # teeth
        self.line(d, f["upper_teeth"], self.bone, 2)
        self.line(d, f["lower_teeth"], self.bone, 2)

        # lips: the inner curves (base -> edge); the outer side is in the skin above
        self.line(d, f["upper_lip"][:7], ink, 3)
        self.line(d, f["lower_lip"][:7], ink, 3)

        # epiglottis and jaw bone
        self.line(d, f["epiglottis"], dim, 2)
        self.line(d, f["jaw_bone"], soft, 1)

        # larynx: thyroid cartilage around the glottis, folds catch the accent
        g = f["glottis"]
        k = self.k
        thyroid = [
            (g[0] + 0.75 * k, g[1] - 1.6 * k), (g[0] + 1.75 * k, g[1] - 0.6 * k),
            (g[0] + 1.95 * k, g[1] + 1.2 * k), (g[0] + 1.45 * k, g[1] + 1.9 * k),
            (g[0] + 1.15 * k, g[1] + 1.1 * k), (g[0] + 1.3 * k, g[1] - 0.4 * k),
            (g[0] + 0.75 * k, g[1] - 1.6 * k),
        ]
        self.line(d, thyroid, dim, 1)
        fold = ACCENT if level > 0.22 else dim
        opening = 0.12 + 0.35 * min(1.0, level * 1.6)
        for side in (-1.0, 1.0):
            self.line(d, [
                (g[0] + side * (0.16 + opening), g[1] - 0.04),
                (g[0] + side * 0.16, g[1] + 0.18 * k),
            ], fold, 2)
        if level > 0.30:
            gr = 0.45 + 0.75 * min(1.0, level)
            d.ellipse([*self.px((g[0] - gr, g[1] + gr)), *self.px((g[0] + gr, g[1] - gr))],
                      outline=tint(ACCENT, BG, 0.28))
        r = 0.10 + 0.16 * min(1.0, level * 1.8)
        d.ellipse([*self.px((g[0] - r, g[1] + r)), *self.px((g[0] + r, g[1] - r))],
                  fill=ACCENT if level > 0.22 else self.dim)

        # label / level
        try:
            font = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 15 * self.ss)
        except OSError:
            font = ImageFont.load_default()
        d.text((14 * self.ss, 8 * self.ss), f"{self.name}  {self.body}", font=font, fill=TEXT)
        bw = int((self.w - 28 * self.ss) * min(1.0, level * 2.2))
        top, bot = self.h - 16 * self.ss, self.h - 10 * self.ss
        d.rectangle([14 * self.ss, top, self.w - 14 * self.ss, bot], outline=self.faint)
        if bw > 0:
            d.rectangle([14 * self.ss, top, 14 * self.ss + bw, bot],
                        fill=ACCENT if level > 0.3 else dim)

    def draw(self, f, level, tele=None, trails=None, t=0.0):
        img = Image.new("RGB", (self.w, self.h), BG)
        d = ImageDraw.Draw(img)
        phi = self.jaw_phi(f)
        self.fixed(d, f, phi)
        if trails:
            self.trails(d, trails)
        self.lumen(d, f)
        self.grid_layer(d, f, tele, t)
        self.frame(d, f, level)
        self.noise_layer(d, tele, f, t)
        if tele is not None:
            self.glottal_inset(d, tele)
        if self.ss != 1:
            img = img.resize(self.out, Image.LANCZOS)
        return img


def load_frames(pid):
    raw = json.loads((FRAMES / f"{pid}.json").read_text(encoding="utf-8"))
    return raw


if __name__ == "__main__":
    from chimera_tele import Tele

    for pid in ("P1", "P2", "P3", "P4"):
        raw = load_frames(pid)
        head = Head((400, 600), pid, raw["body"], (126, 245, 184))
        tp = HERE / "tele" / f"{pid}.tele"
        tele = Tele(str(tp)) if tp.exists() else None
        for idx in (200, 640, 1000):
            f = raw["frames"][idx]
            ts = tele.sample(idx / 100) if tele else None
            head.draw(f, 0.45, tele=ts, t=idx / 100).save(HERE / f"still-{pid}-{idx}.png")
        print(pid, raw["body"], len(raw["frames"]), "frames")
