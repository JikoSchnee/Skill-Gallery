import {Euler, MathUtils, Matrix4, Vector3} from 'three';

export function animateHead(source, rendered, motion, sound, decode, [bpm, firstBeat] = [154, .27]) {
    const weights = decode(motion.headWeights, Uint8Array);
    const moving = Array.from(weights.keys()).filter(index => weights[index]);
    const pivot = new Vector3().fromArray(motion.pivot);
    const eyes = motion.eyes.map(eye => ({
        pivot: new Vector3().fromArray(eye.pivot),
        vertices: decode(eye.vertices, Uint32Array),
    }));
    const eyeCenter = eyes[0].pivot.clone().lerp(eyes[1].pivot, .5);
    const [start, end] = sound;
    const point = new Vector3();
    const rotation = new Euler(0, 0, 0, 'YXZ');
    const eyeRotation = new Euler(0, 0, 0, 'YXZ');
    const inverseHead = new Matrix4();
    const offset = new Vector3();
    const previous = {yaw: 0, pitch: 0, time: performance.now()};

    return function update(time, camera, matrix, snap) {
        const beat = (time - firstBeat) * bpm / 60;
        const phrase = MathUtils.smoothstep(time, start, start + .40) *
            (1 - MathUtils.smoothstep(time, end - .35, end + .10));
        rotation.set(
            phrase * (.011 * Math.sin(beat * Math.PI + .25) + .007 * Math.sin(beat * Math.PI / 4)),
            phrase * .027 * Math.sin(beat * Math.PI / 6 - .3),
            phrase * .033 * Math.sin(beat * Math.PI / 4 + .65),
        );
        matrix.makeRotationFromEuler(rotation);
        matrix.setPosition(offset.copy(pivot).sub(point.copy(pivot).applyMatrix4(matrix)));

        // The eyes follow the camera gently in the head's frame. Ease back to
        // center when orbiting behind the character.
        inverseHead.copy(matrix).invert();
        point.copy(camera.position).applyMatrix4(inverseHead).sub(eyeCenter).normalize();
        const frontal = MathUtils.smoothstep(point.z, .05, .60);
        const targetYaw = frontal * MathUtils.clamp(Math.atan2(point.x, point.z) * .27, -.13, .13);
        const targetPitch = frontal * MathUtils.clamp(-Math.asin(MathUtils.clamp(point.y, -1, 1)) * .30, -.080, .080);
        const now = performance.now();
        const blend = snap ? 1 : 1 - Math.exp(-Math.min((now - previous.time) / 1000, .08) * 13);
        previous.time = now;
        previous.yaw = MathUtils.lerp(previous.yaw, targetYaw, blend);
        previous.pitch = MathUtils.lerp(previous.pitch, targetPitch, blend);
        eyeRotation.set(previous.pitch, previous.yaw, 0);

        const xyz = rendered.array;
        xyz.set(source.array);
        for (const eye of eyes) {
            for (const index of eye.vertices) {
                point.fromBufferAttribute(source, index).sub(eye.pivot).applyEuler(eyeRotation).add(eye.pivot);
                rendered.setXYZ(index, point.x, point.y, point.z);
            }
        }
        for (const index of moving) {
            const weight = weights[index] / 255;
            const i = index * 3;
            point.fromArray(xyz, i).applyMatrix4(matrix);
            xyz[i] = MathUtils.lerp(xyz[i], point.x, weight);
            xyz[i + 1] = MathUtils.lerp(xyz[i + 1], point.y, weight);
            xyz[i + 2] = MathUtils.lerp(xyz[i + 2], point.z, weight);
        }
        rendered.needsUpdate = true;
    };
}
