"""Register the CHIMERA oral wire meshes in the neutral YYB model coordinates."""
import base64
import numpy as np


def wire_points(part, precision):
    raw = np.frombuffer(base64.b64decode(part['samples']), '<i2')
    return raw.reshape(-1, part['points'], 3).astype(float) / precision


def put_wire(part, points, precision):
    part['modelSpace'] = True
    part['samples'] = base64.b64encode(np.rint(points * precision).astype('<i2').tobytes()).decode()


def fit_throat(wire, face):
    parts = {p['name']: p for p in wire['parts']}
    precision = wire['precision']
    mouth_x, mouth_y = wire['mouth']
    scale = .16
    origin = np.array([0, 17.70 - scale * mouth_y, 1.06 - scale * mouth_x])

    def model_space(points):
        return points[..., [2, 1, 0]] * [-scale, scale, scale] + origin

    palate = wire_points(parts['hard_palate'], precision).reshape(-1, 9, 3)
    soft = model_space(wire_points(parts['velum'], precision)).reshape(-1, 11, 7, 3)
    edge = np.array([np.interp(np.linspace(0, 8, 7), np.arange(9), palate[0, :, k])
                     for k in range(3)]).T
    soft += np.linspace(1, 0, 11)[None, :, None, None] * (edge - soft[:, :1])
    airway = model_space(wire_points(parts['airway'], precision)).reshape(len(soft), -1, 16, 3)
    theta = np.arange(16) * np.pi / 8
    # Rebuild the bend from whole elliptical cross-sections perpendicular to
    # the roof curve. Carry CHIMERA's aperture and width through the bend.
    for raw, velum in zip(airway, soft):
        roof = np.vstack((raw[2, 0], raw[3, 0], velum[7::-1, 3], palate[1:, 4]))
        distance = np.r_[0, np.cumsum(np.linalg.norm(np.diff(roof, axis=0), axis=1))]
        stations = np.r_[0, distance[1], np.linspace(distance[2], distance[-2], len(raw) - 4)]
        anchors = np.column_stack([np.interp(stations, distance, coord) for coord in roof.T])
        tangent = np.gradient(anchors, axis=0)
        outward = np.column_stack((np.zeros(len(tangent)), tangent[:, 2], -tangent[:, 1]))
        outward /= np.maximum(np.linalg.norm(outward, axis=1, keepdims=True), 1e-9)
        spans = np.linalg.norm(raw[2:, 0] - raw[2:, 8], axis=1)
        widths = np.ptp(raw[2:, :, 0], axis=1) / 2
        for i, (anchor, normal, span, width) in enumerate(zip(anchors, outward, spans, widths)):
            weight = min(i / 2, 1)
            span = (1 - weight) * span + weight * min(span, .18)
            section = anchor - (1 - np.cos(theta))[:, None] * normal * (span / 2)
            section[:, 0] += width * np.sin(theta)
            raw[i + 2] += weight * (section - raw[i + 2])
    put_wire(parts['velum'], soft, precision)
    put_wire(parts['airway'], airway, precision)

    # Anchor the nasal passage at both the nose tip and the throat inlet.
    nasal = model_space(wire_points(parts['nasal_cavity'], precision))
    front = nasal[0, nasal[0, :, 2].argmax()].copy()
    tip = np.array(face['noseTip']) - [0, 0, .042]
    height = (tip[1] - face['lowerRim'][0]) / ((11.3 - 7.6) * .774 * scale)
    nasal = tip + (nasal - front) * [.78, height, .84]
    rear = np.array([0, *nasal[0, 0, 1:]])
    valve = soft[:, 9, 3]
    inlet = valve[0] + [0, .075, 0]
    # Feather the rear registration into the nasal walls without moving the nose tip.
    rear_weight = np.clip((tip[2] - nasal[..., 2]) / (tip[2] - rear[2]), 0, 1) ** 2
    nasal += rear_weight[..., None] * (inlet - rear)
    put_wire(parts['nasal_cavity'], nasal, precision)

    port = np.sqrt(np.clip(wire.pop('velumPort'), 0, .27) / .27)
    branch = np.empty((len(soft), 4, 12, 3))
    phase = np.arange(12) * np.pi / 6
    for row, fraction in enumerate(np.linspace(0, 1, 4)):
        end = valve + (1 - port[:, None]) * [0, .022, 0]
        center = inlet + fraction * (end - inlet)
        radius = (1 - fraction) * .055 + fraction * .047 * port
        branch[:, row] = center[:, None, :] + radius[:, None, None] * np.column_stack(
            (np.sin(phase), np.zeros_like(phase), np.cos(phase)))
    edges = []
    for row in range(4):
        for side in range(12):
            index = 12 * row + side
            edges.extend([index, 12 * row + (side + 1) % 12])
            if row:
                edges.extend([index - 12, index])
    part = {'name': 'nasopharynx', 'color': '#4c97ae', 'opacity': .75, 'points': 48, 'edges': edges}
    put_wire(part, branch, precision)
    wire['parts'].append(part)


def bind_chin(part, jaw, vertices, triangles):
    # Cast upward from below the jaw. The first skin triangle is the underside
    # of the chin at this lateral/depth coordinate, including along the cheeks.
    tri = vertices[triangles]
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    u, v = b - a, c - a
    det = u[:, 0] * v[:, 2] - u[:, 2] * v[:, 0]
    valid = np.abs(det) > 1e-10
    det = np.where(valid, det, 1)
    bindings = []
    for side in (0, len(jaw) // 2):
        for point in jaw[side:side + 6].copy():
            same = np.flatnonzero(np.all(np.isclose(jaw, point), axis=1))
            dx, dz = point[0] - a[:, 0], point[2] - a[:, 2]
            wb = (dx * v[:, 2] - dz * v[:, 0]) / det
            wc = (u[:, 0] * dz - u[:, 2] * dx) / det
            wa = 1 - wb - wc
            hit = valid & (wa >= -1e-6) & (wb >= -1e-6) & (wc >= -1e-6)
            if not hit.any():
                raise ValueError('Lower jaw landmark misses the YYB chin surface')
            face = np.argmin(np.where(hit, wa*a[:, 1] + wb*b[:, 1] + wc*c[:, 1], np.inf))
            weights = [wa[face], wb[face], wc[face]]
            for idx in same:
                bindings.append([int(idx), triangles[face].tolist(), weights])
    part['chinBindings'] = bindings


def fit_oral_wires(model, wire, groups, indices, rig):
    vertices = np.array([v['position'] for v in model['vertices']])
    meshes = {name: np.unique(indices[start:start + count]) for name, start, count, _ in groups}
    opening = next(m for m in model['morphs'] if m['name'] == 'あ')
    lower = {e['index'] for e in opening['elements'] if e['position'][1] < 0}
    lower_teeth = vertices[[i for i in meshes['tooth'] if i in lower]]
    upper_teeth = vertices[[i for i in meshes['tooth'] if i not in lower]]
    cavity = vertices[meshes['oral cavity']]
    face = vertices[meshes['face01']]
    tongue = vertices[meshes['tongue']]
    _, start, count, _ = next(g for g in groups if g[0] == 'face01')
    triangles = indices[start:start + count].reshape(-1, 3)
    for part in wire['parts']:
        name = part['name']
        if name not in ('hard_palate', 'mandible', 'tongue'):
            continue
        raw = np.frombuffer(base64.b64decode(part['samples']), '<i2')
        samples = raw.reshape(-1, part['points'], 3).astype(float) / wire['precision']
        # Convert CHIMERA forward/up/right into model right/up/forward.
        v = samples[..., [2, 1, 0]].copy()
        v[..., 0] *= -1
        x, y, z = v[..., 0], v[..., 1], v[..., 2]
        if name == 'hard_palate':
            z[:] = np.interp(z, [z.min(), z.max()], [cavity[:, 2].min() + .05, upper_teeth[:, 2].max() - .035])
            y[:] = np.interp(y, [y.min(), y.max()], [upper_teeth[:, 1].max(), cavity[:, 1].max() - .015])
            x *= .93 * np.abs(upper_teeth[:, 0]).max() / np.abs(x).max()
        elif name == 'mandible':
            # Bind once. The runtime rotates this rest mesh about the same hinge as the lower teeth.
            v = v[:1].copy()
            x, y, z = v[0].T
            front = np.argmax(z)
            chin = face[(np.abs(face[:, 0]) < .04) & (face[:, 2] > .9)]
            jaw_width = face[(np.abs(face[:, 1] - lower_teeth[:, 1].mean()) < .15), 0]
            x *= .80 * np.abs(jaw_width).max() / np.abs(x).max()
            y[:] = np.interp(y, [y.min(), y[front], y.max()],
                             [chin[:, 1].min() + .115, lower_teeth[:, 1].min(), 18.18])
            z[:] = np.interp(z, [z.min(), z.max()], [.18, lower_teeth[:, 2].max() - .035])
            # Taper the lower border inside the chin as the incisors rotate down.
            taper = np.clip((lower_teeth[:, 1].min() - y) / .22, 0, 1)
            x *= 1 - .28 * taper
            z -= .065 * taper
            bind_chin(part, v[0], vertices, triangles)
            # Seat the ascending branches under the model’s lateral head
            # contour, behind the cheeks and beside the rotation axis.
            side = face[(face[:, 0] > .78) & (face[:, 2] < .23) & (face[:, 1] > 18.10)]
            joint = side[np.argmin(np.linalg.norm(side[:, 1:] - [18.30, .12], axis=1))]
            rise = np.clip((y - 17.81) / (18.18 - 17.81), 0, 1)
            x += rise * (.92 * np.sign(x) * joint[0] - x)
            y += rise * ((joint[1] - .18) - y)
            z += rise * ((joint[2] - .035) - z)
        else:
            # Fit each slice to the measured tongue thickness and width at that depth.
            depth = tongue[:, 2]
            stations = np.linspace(depth.min(), depth.max(), 24)
            slices = [tongue[np.abs(depth - s) < .032] for s in stations]
            z[:] = np.interp(z, [z.min(), z.max()], [stations[0] + .012, stations[-1] - .012])
            width = np.interp(z, stations, [np.abs(s[:, 0]).max() for s in slices])
            floor = np.interp(z, stations, [s[:, 1].min() for s in slices])
            roof = np.interp(z, stations, [s[:, 1].max() for s in slices])
            x *= .94 * width / np.abs(x).max()
            y[:] = floor + (roof - floor) * np.interp(y, [y.min(), y.max()], [.10, .94])
        part['modelSpace'] = True
        part['samples'] = base64.b64encode(np.rint(v * wire['precision']).astype('<i2').tobytes()).decode()
    fit_throat(wire, rig)
