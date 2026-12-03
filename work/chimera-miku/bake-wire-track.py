"""Bake CHIMERA's animated vocal-tract drawing into indexed wireframe samples.

Apply geometry-track.patch after yyb-voice.patch in the CHIMERA checkout.
Run `chimera render notes senbonzakura/score.json replay female --geometry geometry.json --tele voice.tele`
with the patched CLI, then bake geometry.json and voice.tele to senbonzakura/chimera-wire.json.
The preview keeps using its existing audio; the replay is only for geometry export.
"""
import argparse
import base64
import json
import math
import struct
from pathlib import Path

import numpy as np

# Profile widths and colours adapted from CHIMERA's MIT-licensed anatomy3d.ts
# and colors.ts at 9ce7771455630d616f29a4aa5cf1e152643ddb75. See CHIMERA-LICENSE.
TONGUE_WIDTH = ([0, .15, .35, .6, .8, .92, 1], [1.5, 1.9, 2.35, 2.45, 2.2, 1.5, .55])
TONGUE_DROP = ([0, .35, .7, .9, 1], [1.3, 1.1, .9, .55, .25])
PRECISION = 1000
LIP_COLUMNS = 17
PALATE = [(1, 9.6), (1.8, 9.92), (2.7, 10.18), (3.6, 10.3), (4.4, 10.25),
          (5.1, 10.05), (5.7, 9.72), (6.15, 9.36), (6.55, 9.15), (7, 9.6)]
NASAL = [(.3, 11.2), (1.1, 10.25), (2.7, 10.75), (4.6, 10.85), (6.4, 10.65),
         (7.6, 10.85), (8.45, 11.3), (8, 12.2), (6.7, 13.4), (4.4, 13.9), (1.8, 13.6), (.2, 12.6)]
def point(value):
    return np.array([value['x'], value['y']])


def unit(vector):
    return vector / max(np.linalg.norm(vector), 1e-9)


def wire_grid(rows, close=False):
    """Connect neighboring stations and points around their cross sections."""
    edges = []
    width = len(rows[0])
    for row in range(len(rows)):
        for column in range(width):
            vertex = row * width + column
            if column + 1 < width:
                edges.extend((vertex, vertex + 1))
            elif close:
                edges.extend((vertex, row * width))
            if row:
                edges.extend((vertex - width, vertex))
    return np.array(rows).reshape(-1, 3), edges


def outlines(lines):
    points, edges = [], []
    for line in lines:
        start = len(points)
        points.extend(line)
        for i in range(start, len(points) - 1):
            edges.extend((i, i + 1))
    return np.array(points), edges


def tract_point(frame, x, y, z=0):
    if x > .5:
        x = .5 + (x - .5) * .86
    if y < 7:
        y = 7 - (7 - y) * frame['pharynx']
    return np.array([x, y, z]) * frame['scale']


def rotate_jaw(points, frame):
    center = tract_point(frame, -2.5, 10.5)[:2]
    radius = np.linalg.norm(tract_point(frame, 6.95, 7.75)[:2] - center)
    angle = -np.clip(frame['jaw'], -.2, 3) * frame['scale'] / radius
    c, s = math.cos(angle), math.sin(angle)
    points[:, :2] = (points[:, :2] - center) @ np.array([[c, s], [-s, c]]) + center
    return points


def airway(frame):
    rings = []
    # Stop the wire at the oral cavity, before the tooth and lip exit stations.
    oral_and_throat = [sample for sample in frame['grid'] if sample['region'] < 3]
    for sample in oral_and_throat[::4]:
        outer = point(sample['outer'])
        direction = unit(outer - point(sample['inner']))
        gap = sample['d']
        center = outer - direction * gap / 2
        width = min(3.5 * frame['scale'], 2 * sample['area'] / (math.pi * gap)) if gap > .01 else 0
        rings.append([
            (*tuple(center + direction * gap / 2 * math.cos(a)), width * math.sin(a))
            for a in np.linspace(0, math.tau, 16, endpoint=False)
        ])
    return wire_grid(rings, close=True)


def tongue(frame):
    outline = np.array([point(p) for p in frame['tongue']])
    tip = np.argmin(np.linalg.norm(outline - point(frame['tip']), axis=1))
    surface = outline[:tip + 1]
    lengths = np.r_[0, np.cumsum(np.linalg.norm(np.diff(surface, axis=0), axis=1))]
    fraction = np.linspace(0, 1, 22)
    stations = np.array([np.interp(lengths[-1] * fraction, lengths, axis) for axis in surface.T]).T
    rows = []
    for i, (position, t) in enumerate(zip(stations, fraction)):
        dx, dy = unit(stations[min(i + 1, 21)] - stations[max(i - 1, 0)])
        normal = np.array([-dy, dx])
        width = frame['scale'] * np.interp(t, *TONGUE_WIDTH)
        lateral = np.clip((t - .45) / (.8 - .45), 0, 1)
        smooth = lateral ** 2 * (3 - 2 * lateral)
        height = frame['scale'] * (np.interp(t, *TONGUE_DROP) + .8 * smooth * frame['lateral'])
        rows.append([
            (*tuple(position - normal * height * (1 - math.cos(a))), width * math.sin(a))
            for a in np.linspace(-math.pi / 2, math.pi / 2, 9)
        ])
    return wire_grid(rows)


def velum(frame):
    profile = [point(p) for p in frame['velum']]
    half = len(profile) // 2
    scale = frame['scale']
    rows = []
    for i, t in enumerate(np.linspace(0, 1, half)):
        a, b = profile[i], profile[-1 - i]
        center, normal = (a + b) / 2, unit(a - b)
        width = (1.95 - 1.5 * t ** 1.5) * scale
        rows.append([
            (*tuple(center + normal * scale * (.12 * (1 - u * u) - .45 * t * u * u)), width * u)
            for u in np.linspace(-1, 1, 7)
        ])
    return wire_grid(rows)


def larynx(frame):
    center = point(frame['glottis'])
    scale = frame['scale']
    # Cricoid and the first tracheal rings below the glottis.
    rings = [
        [(.1 + radius * math.cos(a), y + rise * (1 - math.cos(a)) / 2, width * math.sin(a))
         for a in np.linspace(0, math.tau, 16, endpoint=False)]
        for y, rise, radius, width in [
            (-2.7, 0, .82, .95), (-2.2, 0, .82, .95), (-1.75, .15, 1, 1.1), (-1.4, 1.1, 1, 1.1),
        ]
    ]
    points, edges = wire_grid(rings, close=True)
    positions = list(points)

    def line(vertices):
        start = len(positions)
        positions.extend(vertices)
        for i in range(start, len(positions) - 1):
            edges.extend((i, i + 1))

    for side in [-1, 1]:
        line([
            (1.45, 1.75, 0), (.75, 2, side * 1.2), (-.5, 1.95, side * 1.9),
            (-.6, -.6, side * 1.85), (.25, -.85, side * 1.5), (1.2, -.75, 0),
            (1.6, .05, 0), (1.45, 1.75, 0),
        ])
    cartilage = np.array(positions) * scale
    cartilage[:, :2] += center

    base, tip = (point(p) for p in frame['epiglottis'][:2])
    dx, dy = unit(tip - base)
    back = np.array([-dy, dx])
    leaf = []
    for t in np.linspace(0, 1, 8):
        centerline = base + (tip - base) * t
        width = (.22 + .9 * math.sin(t * math.pi / 2) ** 1.3) * scale
        leaf.append([
            (*tuple(centerline + back * .28 * scale * (width / (1.12 * scale)) * u * u), width * u)
            for u in np.linspace(-1, 1, 7)
        ])
    leaf_points, leaf_edges = wire_grid(leaf)
    edges.extend(len(cartilage) + i for i in leaf_edges)
    return np.concatenate((cartilage, leaf_points)), edges


def lip_grid(frame):
    scale = frame['scale']
    open_width = (1.1 + (frame['bodyLipWidth'] - 1.1) * np.clip(frame['lipWidth'], 0, 1)) * scale / 2
    # Fit the lip patch to the existing YYB mouth, keeping the CHIMERA profile motion.
    width = .7 * open_width
    lateral = np.linspace(-1, 1, LIP_COLUMNS)
    opening = max(frame['upperLip']['y'] - frame['lowerLip']['y'], 0)
    edge_center = (point(frame['upperLip']) + point(frame['lowerLip'])) / 2
    patches = []
    for side, profile in [(1, frame['upperLipProfile']), (-1, frame['lowerLipProfile'])]:
        edge = point(profile[6])
        rows = []
        for sample in profile[6:9]:
            x, y = point(sample) - edge
            rows.append([
                (edge_center[0] + (edge[0] - edge_center[0] + .6 * x) * arch - .45 * scale * u * u,
                 edge_center[1] + (side * opening / 2 + .52 * y) * arch,
                 width * u)
                for u, arch in zip(lateral, np.sqrt(1 - lateral ** 2))
            ])
        patches.append(wire_grid(rows))
    (top, top_edges), (bottom, bottom_edges) = patches
    return np.concatenate((top, bottom)), top_edges + [len(top) + i for i in bottom_edges]


def mandible(frame):
    paths = [
        [(6.4, 4.6, 0), (5.6, 4.45, 1.5), (4.5, 4.4, 2.6), (3.2, 4.5, 3.5),
         (1.8, 4.85, 4.15), (.4, 5.6, 4.6), (-.55, 6.6, 4.85), (-.9, 7.6, 4.9),
         (-1.45, 8.9, 4.95), (-1.9, 9.7, 5), (-2.15, 10.2, 5)],
        [(-1.8, 10.25, 4.95), (-.9, 9.4, 4.85), (.15, 10.1, 4.6), (.6, 8.9, 4.35),
         (1.1, 7.7, 4), (1.9, 7.2, 3.55), (3, 7.15, 3.15), (4.3, 7.1, 2.6),
         (5.4, 7.05, 1.85), (6.2, 7.05, 1.05), (6.72, 7.15, 0)],
        [(3, 7.15, 3.15), (3.2, 4.5, 3.5)],
        [(5.4, 7.05, 1.85), (5.6, 4.45, 1.5)],
        [(-2.15, 10.2, 5), (-1.8, 10.25, 4.95)],
    ]
    points, edges = outlines([
        [tract_point(frame, x, y, .84 * z * side) for x, y, z in path]
        for side in [-1, 1] for path in paths
    ])
    points[:, 0] -= .25
    return rotate_jaw(points, frame), edges


def hard_palate(frame):
    scale = frame['scale']
    front = tract_point(frame, 7.3, 0)[0]
    depth, half = 4.2 * scale, 2.65 * scale
    rows = []
    for x, y in PALATE[:8]:
        x, y, _ = tract_point(frame, x, y)
        width = half * min(1, ((front - x) / depth) ** (1 / 1.85)) - .45 * scale
        shoulder = (8.95 + .3 * min(1, width / half) ** 2) * scale
        if width >= .6 * scale and y > shoulder + .15 * scale:
            rows.append([
                (x, shoulder + (y - shoulder) * (1 - abs(u) ** 2.4) ** .7, width * u)
                for u in np.linspace(-1, 1, 9)
            ])
    return wire_grid(rows)


def nasal_cavity(frame):
    scale = frame['scale']
    lines = []
    for side in [-1, 0, 1]:
        lines.append([tuple(np.array([x, y, side * 1.2]) * scale) for x, y in [*NASAL, NASAL[0]]])
    for side in [-1, 1]:
        for cx, cy, rx, ry in [(3, 11.45, 2.1, .32), (3.5, 12.45, 1.9, .3), (4, 13.3, 1.45, .22)]:
            lines.append([
                ((cx + rx * math.cos(a)) * scale, (cy + ry * math.sin(a)) * scale, side * .95 * scale)
                for a in np.linspace(0, math.tau, 19)
            ])
    return outlines(lines)


def hyoid(frame):
    scale = frame['scale']
    center = tract_point(frame, 1.6, 2.9)
    center[1] += .6 * (frame['glottis']['y'] - tract_point(frame, 0, 0)[1])
    lines = []
    for dy in [-.16, .16]:
        lines.append([center + scale * np.array([.35 - .65 * u * u, dy, 1.15 * u])
                      for u in np.linspace(-1, 1, 17)])
        for side in [-1, 1]:
            lines.append([center + scale * np.array([x, y, side * z])
                          for x, y, z in [(-.3, dy, 1.15), (-2.8, .7 + dy, 2.05)]])
    return outlines(lines)


def vocal_folds(frame):
    scale = frame['scale']
    g = np.r_[point(frame['glottis']), 0]
    opening = min(.45, max(0, frame['glottalArea']) * 2.2 / (1.3 * scale ** 2))
    return outlines([
        [g + scale * np.array([x, y, side * z]) for x, y, z in line]
        for side in [-1, 1] for line in [
            [(.72, .1, 0), (.05, .1, .03 + .55 * opening), (-.55, .1, .06 + opening)],
            [(.72, 0, 0), (-.6, 0, .62)],
            [(.65, .45, 0), (-.5, .45, .45)],
            [(-.72 + .18 * math.cos(a), .15 + .12 * math.sin(a), .3 + opening + .12 * math.sin(a))
             for a in np.linspace(0, math.tau, 11)],
        ]
    ])


def glottal_scope(path):
    blob = path.read_bytes()
    magic, version, sample_rate, hop, count, width, n_artic, n_ph, n_or, n_scope = struct.unpack_from('<4s9I', blob)
    start = 11 + n_artic + 3 * (n_ph + n_or)
    if magic != b'CHTL' or version != 1 or width != start + 2 * n_scope or not count or not n_scope:
        raise ValueError('Unsupported CHIMERA telemetry layout')
    frames = np.frombuffer(blob, '<f4', offset=48).reshape(count, width)
    return (sample_rate / hop,
            np.nan_to_num(frames[:, start:start + n_scope], nan=0., posinf=0., neginf=0.),
            frames[:, 2])


# Fixed structures are encoded once. Every animated part uses the same 50 Hz clock.
PARTS = [
    (airway, '#4fb6f2', .75, True), (tongue, '#5be381', .88, True),
    (velum, '#eef6f8', .88, True), (larynx, '#3487c4', .88, True),
    (hard_palate, '#3487c4', .72, False), (nasal_cavity, '#1f5f8c', .72, False),
    (mandible, '#ff5d40', .86, True), (hyoid, '#3487c4', .78, True),
    (vocal_folds, '#eef6f8', .93, True), (lip_grid, '#ff73cf', .95, True),
]


def bake(source, scope_rate, scope, velum_port):
    # Store every other 100 Hz sample, with interpolation during playback.
    rate = source['rate'] / 2
    frames = source['frames'][::2]
    for i, frame in enumerate(frames):
        time = i / rate
        # Original scope's 1.8-second slow view, deterministic when seeking.
        phase = int(time / 1.8 % 1 * scope.shape[1])
        frame['glottalArea'] = scope[min(int(time * scope_rate), len(scope) - 1), phase]
    neutral = frames[0]
    mouth = (point(neutral['upperLip']) + point(neutral['lowerLip'])) / 2
    lips = [
        [frame['upperLip']['y'], frame['lowerLip']['y'], frame['upperLip']['x'],
         frame['lowerLip']['x'], frame['lipWidth'], frame['jaw']]
        for frame in frames
    ]
    parts = []
    for build_part, color, opacity, animated in PARTS:
        first, edges = build_part(neutral)
        samples = [first]
        for frame in (frames[1:] if animated else []):
            points, frame_edges = build_part(frame)
            if frame_edges != edges:
                raise ValueError(f'{build_part.__name__} changed wire topology')
            samples.append(points)
        packed = np.rint(np.array(samples) * PRECISION)
        if not np.isfinite(packed).all() or np.max(np.abs(packed)) > 32767:
            raise ValueError(f'{build_part.__name__} contains invalid coordinates')
        parts.append({
            'name': build_part.__name__,
            'color': color,
            'opacity': opacity,
            'edges': edges,
            'points': len(first),
            'samples': base64.b64encode(packed.astype('<i2').tobytes()).decode(),
            **({'lipColumns': LIP_COLUMNS} if build_part is lip_grid else {}),
        })
    return {
        'rate': rate, 'frames': len(frames), 'precision': PRECISION,
        'mouth': mouth.tolist(), 'lips': lips, 'parts': parts,
        'velumPort': np.interp(np.arange(len(frames)) / rate, np.arange(len(velum_port)) / scope_rate,
                               velum_port).round(5).tolist(),
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('geometry', type=Path)
    parser.add_argument('telemetry', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    track = bake(json.loads(args.geometry.read_text()), *glottal_scope(args.telemetry))
    args.output.write_text(json.dumps(track, separators=(',', ':')) + '\n')
