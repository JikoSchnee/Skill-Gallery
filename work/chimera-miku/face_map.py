"""Map CHIMERA controls onto the YYB lip loops, cheek skin, and lower teeth."""
import wave
import numpy as np


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def face_map(model, groups, positions, indices, track, audio_path, pack):
    # Use the authored opening once to identify the upper and lower skin/cavity
    # loops. The sculpt is a registration aid, and never a playback target.
    reference = next(m for m in model['morphs'] if m['name'] == 'あ')
    opening = np.zeros(len(positions))
    for element in reference['elements']:
        opening[element['index']] = element['position'][1]

    by_material = {
        name: np.unique(indices[offset:offset + count])
        for name, offset, count, _ in groups
    }
    x, y, z = positions.T
    center = (np.abs(x) < .001) & (z > 1.15) & (np.abs(y - 17.68) < .006)
    rim = by_material['face01'][center[by_material['face01']]]
    upper_rim = rim[np.argmax(opening[rim])]
    lower_rim = rim[np.argmin(opening[rim])]
    upper = np.clip(opening / opening[upper_rim], 0, 1)
    lower = np.clip(opening / opening[lower_rim], 0, 1)
    weights = np.zeros((len(positions), 5))
    skin = np.unique(np.r_[by_material['face01'], by_material['oral cavity']])
    weights[skin, 0] = upper[skin]
    weights[skin, 1] = lower[skin] * smooth(17.42, 17.66, y[skin])
    weights[skin, 2] = lower[skin]
    # Spread the mouth corners while feathering into the cheek and philtrum.
    weights[skin, 3] = (
        (1 - smooth(.22, .48, np.abs(x[skin])))
        * (1 - smooth(.045, .205, np.abs(y[skin] - 17.68)))
        * smooth(.59, .9, z[skin])
    )
    # Pin the mouth corners during lip contact, with the same falloff on
    # both sides of the skin/lining seam.
    weights[skin, 4] = (
        smooth(.09, .14, np.abs(x[skin]))
        * (1 - smooth(.24, .38, np.abs(x[skin])))
        * (1 - smooth(.042, .12, np.abs(y[skin] - 17.68)))
        * smooth(.84, .95, z[skin])
    )

    lower_teeth = by_material['tooth'][opening[by_material['tooth']] < 0]
    weights[lower_teeth, 2] = 1
    # Keep the root seated against the back of the mouth while the front
    # follows the mandible.
    tongue = by_material['tongue']
    weights[tongue, 2] = smooth(.60, .99, z[tongue])

    # Match weights at duplicate UV/material boundary vertices.
    points, inverse = np.unique(np.round(positions, 5), axis=0, return_inverse=True)
    welded = np.zeros((len(points), weights.shape[1]))
    np.maximum.at(welded, inverse, weights)
    weights = welded[inverse]
    active = np.flatnonzero(np.any(weights, axis=1))

    with wave.open(str(audio_path)) as audio:
        samples = np.frombuffer(audio.readframes(audio.getnframes()), '<i2').astype(np.int32)
        audible = np.flatnonzero(np.abs(samples) > 100)
        start, end = (audible[[0, -1]] / audio.getframerate()).tolist()

    # Midline tip of the YYB nose, above the upper lip and below the eyes.
    nose = by_material['face01']
    nose = nose[(np.abs(x[nose]) < .02) & (y[nose] > y[upper_rim] + .18) & (y[nose] < y[upper_rim] + .9)]
    nose_tip = positions[nose[np.argmax(z[nose])]]
    return {
        'noseTip': nose_tip.tolist(),
        'vertices': pack(active, '<u4'),
        'weights': pack(weights[active]),
        'lowerRim': positions[lower_rim, 1:].tolist(),
        'lipRims': [int(upper_rim), int(lower_rim)],
        'sound': [start, end],
        **track,
    }
