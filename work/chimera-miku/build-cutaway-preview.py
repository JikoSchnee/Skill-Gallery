"""Build the self-contained YYB cutaway viewer from the downloaded PMX and a CHIMERA mouth track."""
import argparse, base64, io, json, math, struct
from pathlib import Path
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser()
parser.add_argument('--track', type=Path, default=Path(__file__).parent/'senbonzakura/lip-track.json')
parser.add_argument('--mouth', type=Path, default=Path(__file__).parent/'senbonzakura/yyb-mouth.vmd')
parser.add_argument('--audio', type=Path, default=Path(__file__).parent/'senbonzakura/chimera.wav')
parser.add_argument('--parsed', type=Path, default=Path('/private/tmp/yyb-parsed.json'))
parser.add_argument('--render', type=Path, default=Path('/private/tmp/yyb-cutaway-render.js'))
parser.add_argument('--output', type=Path, default=Path(__file__).parent/'senbonzakura/cutaway.html')
args = parser.parse_args()
root = Path(__file__).resolve().parent
model = json.loads(args.parsed.read_text())
model_folder = Path('/Users/jikoschnee/Downloads/YYB Hatsune Miku_10th')
track = json.loads(args.track.read_text())
assert track['keys'] == ['upperY', 'lowerY', 'upperX', 'lowerX', 'lipWidth', 'jaw']

def encode(raw): return base64.b64encode(raw).decode()
def packed(values, dtype='<f4'):
    return encode(np.asarray(values, dtype=dtype).tobytes())

vertices = model['vertices']
data = {key: packed([p[key] for p in vertices]) for key in ('position', 'normal', 'uv')}
data['indices'] = packed([face['indices'] for face in model['faces']], '<u4')
data['targets'] = []
for vowel in 'あいうえお':
    morph = next(m for m in model['morphs'] if m['name'] == vowel)
    deltas = np.zeros((len(vertices), 3))
    for element in morph['elements']:
        deltas[element['index']] = element['position']
    data['targets'].append(packed(deltas))

images, image_index, groups, offset = [], {}, [], 0
for material in model['materials']:
    texture = model_folder / model['textures'][material['textureIndex']].replace('\\', '/')
    if texture not in image_index:
        image_index[texture] = len(images)
        im = Image.open(texture).convert('RGBA')
        im.thumbnail((1536, 1536))
        buffer = io.BytesIO()
        im.save(buffer, 'WEBP', quality=96)
        images.append('data:image/webp;base64,' + encode(buffer.getvalue()))
    count = material['faceCount'] * 3
    groups.append([material['name'], offset, count, image_index[texture]])
    offset += count
data.update(images=images, groups=groups, morphRate=track['rate'])

mouth = args.mouth.read_bytes()
count = struct.unpack_from('<I', mouth, 54)[0]
weights = [dict((name.rstrip(b'\0').decode('cp932'), value) for name, _, value in rows)
           for rows in ([struct.unpack_from('<15sIf', mouth, 58 + row * 23)] for row in range(count))]
timeline = {}
for row, (name, index, value) in enumerate(struct.iter_unpack('<15sIf', mouth[58:58 + 23 * count])):
    timeline.setdefault(index, {})[name.rstrip(b'\0').decode('cp932')] = value
data['weights'] = [timeline.get(i, {}) for i in range(max(timeline) + 1)]
data['duration'] = len(track['frames']) / track['rate']

audio = 'data:audio/wav;base64,' + encode(args.audio.read_bytes())
html = (root / 'cutaway-shell.html').read_text()
html = html.replace('AUDIO_DATA', audio)
html = html.replace('MODEL_DATA', json.dumps(data, separators=(',', ':')))
html = html.replace('RENDER_SCRIPT', args.render.read_text().replace('</script', '<\\/script'))
args.output.write_text(html)
print(f'{args.output}: {len(weights)} mouth keys, {data["duration"]:.3f} s')
