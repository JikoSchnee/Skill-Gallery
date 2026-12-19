import {DynamicDrawUsage, MathUtils} from 'three';

const jawY = 18.18;
const jawZ = .18;

export function jawOffset(y, z, angle) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return [
        (y - jawY) * (cosine - 1) - (z - jawZ) * sine,
        (y - jawY) * sine + (z - jawZ) * (cosine - 1),
    ];
}

function expressionWeights(time) {
    const blink = Math.max(...[1.6, 4.8].map(center =>
        MathUtils.smoothstep(time, center - .058, center - .012) *
        (1 - MathUtils.smoothstep(time, center + .012, center + .102))));
    const smile = MathUtils.smoothstep(time, 2.3, 2.85) *
        (1 - MathUtils.smoothstep(time, 3.65, 4.2));
    const lift = MathUtils.smoothstep(time, 5.4, 5.7) *
        (1 - MathUtils.smoothstep(time, 5.9, 6.2));
    return {
        blink,
        smileEyes: .32 * smile * (1 - blink),
        smileBrows: .38 * smile,
        raiseBrows: .40 * lift,
    };
}

export function animateFace(position, rig, decode) {
    position.setUsage(DynamicDrawUsage);
    const rest = position.array.slice();
    const vertices = decode(rig.vertices, Uint32Array);
    const weights = decode(rig.weights, Float32Array);
    const expressions = (rig.expressions ?? []).map(({name, vertices, deltas}) => ({
        name, vertices: decode(vertices, Uint32Array), deltas: decode(deltas, Float32Array),
    }));
    const expressionVertices = new Set();
    for (const expression of expressions) {
        for (const index of expression.vertices) expressionVertices.add(index);
    }
    const [restUpperY, restLowerY, restUpperX, restLowerX] = rig.frames[0];
    const [start, end] = rig.sound;
    const controls = new Float32Array(6);
    let previousTime;
    let jawAngle = 0;

    return function update(time) {
        if (previousTime === time) return jawAngle;
        previousTime = time;

        const f = MathUtils.clamp(time * rig.rate, 0, rig.frames.length - 1);
        const index = Math.floor(f);
        const next = Math.min(index + 1, rig.frames.length - 1);
        for (let i = 0; i < controls.length; i++) {
            controls[i] = MathUtils.lerp(rig.frames[index][i], rig.frames[next][i], f - index);
        }

        const [upperY, lowerY, upperX, lowerX, width, jaw] = controls;
        const activity = MathUtils.smoothstep(time, start - .045, start + .02) *
            (1 - MathUtils.smoothstep(time, end, end + .055));
        // Convert measured lip edges into an aperture around their measured
        // midpoint. Closed (including compressed) CHIMERA poses keep the YYB seam closed.
        const halfShift = .04 * MathUtils.clamp(upperY + lowerY - restUpperY - restLowerY, -.7, .58);
        const aperture = upperY - lowerY;
        const gap = .116 * MathUtils.clamp(aperture, 0, 1.5);
        const upperRise = activity * (halfShift + .36 * gap);
        const lowerRise = activity * (halfShift - .64 * gap);
        // Release width and depth gradually as the two lip edges separate;
        // compressed consonants must keep the shared corners in contact.
        const separation = MathUtils.smoothstep(aperture, .015, .18);
        const freeLips = activity * separation;
        const upperForward = freeLips * .049 * MathUtils.clamp(upperX - restUpperX, -.25, .94);
        const lowerForward = freeLips * .049 * MathUtils.clamp(lowerX - restLowerX, -.25, .94);
        const spread = freeLips * MathUtils.clamp((width - .5) * .25, -.07, .12);
        const angle = activity * .067 * MathUtils.clamp(jaw - .17, 0, 1.43);
        const [rimDrop, rimRecoil] = jawOffset(...rig.lowerRim, angle);
        const lowerCorrection = lowerRise - rimDrop;
        const lowerDepthCorrection = lowerForward - .35 * rimRecoil;

        const xyz = position.array;
        // Restore expression vertices before applying the lip solve and layering
        // the native eye and brow offsets, including vertices shared by both.
        for (const index of expressionVertices) {
            const i = index * 3;
            xyz[i] = rest[i];
            xyz[i + 1] = rest[i + 1];
            xyz[i + 2] = rest[i + 2];
        }
        for (let i = 0; i < vertices.length; i++) {
            const vertex = vertices[i] * 3;
            const weight = i * 5;
            const x = rest[vertex], y = rest[vertex + 1], z = rest[vertex + 2];
            const release = 1 - weights[weight + 4] * (1 - separation);
            const upper = weights[weight] * release;
            const lower = weights[weight + 1] * release;
            const [drop, recoil] = jawOffset(y, z, angle * weights[weight + 2] * release);
            xyz[vertex] = x + x * weights[weight + 3] * spread;
            xyz[vertex + 1] = y + drop + upper * upperRise + lower * lowerCorrection;
            xyz[vertex + 2] = z + recoil + upper * upperForward + lower * lowerDepthCorrection;
        }
        const expressionsAtTime = expressionWeights(time);
        for (const {name, vertices, deltas} of expressions) {
            const strength = expressionsAtTime[name];
            if (!strength) continue;
            for (let i = 0; i < vertices.length; i++) {
                const vertex = vertices[i] * 3;
                xyz[vertex] += deltas[i * 3] * strength;
                xyz[vertex + 1] += deltas[i * 3 + 1] * strength;
                xyz[vertex + 2] += deltas[i * 3 + 2] * strength;
            }
        }
        position.needsUpdate = true;
        jawAngle = angle;
        return angle;
    };
}
