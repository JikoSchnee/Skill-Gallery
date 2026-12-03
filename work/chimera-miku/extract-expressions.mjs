import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Usage: node extract-expressions.mjs <mmdparser module> <YYB PMX> <parsed YYB JSON> [--motion]
const [parserPath, modelPath, referencePath, mode] = process.argv.slice(2);
if (!referencePath) throw new Error('Expected the parser, PMX and parsed YYB JSON paths');
const {default: parser} = await import(pathToFileURL(resolve(parserPath)));
const modelBytes = Uint8Array.from(readFileSync(modelPath));
const model = new parser.Parser().parsePmx(modelBytes.buffer, true);
const reference = JSON.parse(readFileSync(referencePath, 'utf8'));
if (model.vertices.length !== reference.vertices.length || model.vertices.some(({position}, i) =>
    position.some((value, axis) => value !== reference.vertices[i].position[axis]))) {
    throw new Error('The PMX vertex order differs from the preview model');
}

const channels = [
    ['blink', 'まばたき'],
    ['smileEyes', '笑い目'],
    ['smileBrows', 'にこり'],
    ['raiseBrows', '上'],
];
const expressions = channels.map(([name, source]) => {
    const morph = model.morphs.find(m => m.name === source && m.type === 1);
    if (!morph) throw new Error(`Missing YYB vertex morph ${source}`);
    const vertices = Buffer.alloc(morph.elements.length * 4);
    const deltas = Buffer.alloc(morph.elements.length * 12);
    morph.elements.forEach(({index, position}, i) => {
        vertices.writeUInt32LE(index, i * 4);
        position.forEach((value, axis) => deltas.writeFloatLE(value, i * 12 + axis * 4));
    });
    return {name, vertices: vertices.toString('base64'), deltas: deltas.toString('base64')};
});
function extractMotion() {
    const head = model.bones.findIndex(bone => bone.name === '頭');
    const neck = model.bones.findIndex(bone => bone.name === '首');
    const eyes = ['右目', '左目'].map(name => model.bones.findIndex(bone => bone.name === name));
    if ([head, neck, ...eyes].some(index => index < 0)) throw new Error('Missing YYB motion bones');

    function followsHead(index) {
        while (index >= 0) {
            if (index === head) return true;
            index = model.bones[index].parentIndex;
        }
        return false;
    }

    const influence = model.bones.map((_, i) => followsHead(i) ? 1 : Number(i === neck) * .45);
    const weights = Buffer.from(model.vertices.map(vertex => Math.round(255 * Math.min(1,
        vertex.skinIndices.reduce((sum, bone, i) => sum + (influence[bone] ?? 0) * vertex.skinWeights[i], 0)
    ))));
    return {
        pivot: model.bones[head].position,
        headWeights: weights.toString('base64'),
        eyes: eyes.map(bone => {
            const vertices = model.vertices.flatMap((vertex, index) =>
                vertex.skinIndices.includes(bone) ? [index] : []);
            const packed = Buffer.alloc(vertices.length * 4);
            vertices.forEach((vertex, i) => packed.writeUInt32LE(vertex, i * 4));
            return {pivot: model.bones[bone].position, vertices: packed.toString('base64')};
        }),
    };
}

process.stdout.write(JSON.stringify(mode === '--motion' ? extractMotion() : expressions) + '\n');
