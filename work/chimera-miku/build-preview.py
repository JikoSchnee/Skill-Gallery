"""Rebuild the sent preview from the original YYB PMX and current CHIMERA mouth track."""
import base64, io, json, subprocess
from pathlib import Path
import numpy as np
from PIL import Image
from face_map import face_map
from oral_fit import fit_oral_wires
root=Path(__file__).resolve().parent
model=json.load(open('/private/tmp/yyb-parsed.json'))
texture_folder=Path('/Users/jikoschnee/Downloads/YYB Hatsune Miku_10th')
encode=lambda raw:base64.b64encode(raw).decode()
packed=lambda values,dtype='<f4':encode(np.asarray(values,dtype=dtype).tobytes())
vertices=model['vertices']
data={key:packed([p[key] for p in vertices]) for key in ('position','normal','uv')}
indices=np.array([face['indices'] for face in model['faces']]).ravel()
data['indices']=packed(indices,'<u4')
images,image_index,groups,offset=[],{},[],0
for material in model['materials']:
    path=texture_folder/model['textures'][material['textureIndex']].replace('\\','/')
    if path not in image_index:
        image_index[path]=len(images)
        im=Image.open(path).convert('RGBA');im.thumbnail((1536,1536))
        buffer=io.BytesIO();im.save(buffer,'WEBP',quality=96)
        images.append('data:image/webp;base64,'+encode(buffer.getvalue()))
    count=material['faceCount']*3
    groups.append([material['name'],offset,count,image_index[path]]);offset+=count
data.update(images=images,groups=groups)

audio_path=root/'senbonzakura/chimera.wav'
wire=json.loads((root/'senbonzakura/chimera-wire.json').read_text())
face_track={'rate':wire['rate'],'frames':wire.pop('lips')}
data['face']=face_map(model,groups,np.array([v['position'] for v in vertices]),indices,face_track,audio_path,packed)
data['headMotion']=json.loads((root/'senbonzakura/head-motion.json').read_text())
data['face']['expressions']=json.loads((root/'senbonzakura/expressions.json').read_text())
fit_oral_wires(model,wire,groups,indices,data['face'])
audio='data:audio/wav;base64,'+encode(audio_path.read_bytes())
html=(root/'preview-shell.html').read_text().replace('AUDIO_DATA',audio).replace('MODEL_DATA',json.dumps(data,separators=(',',':')))
html=html.replace('CHIMERA_WIRE_DATA',json.dumps(wire,separators=(',',':')))
project=root.parent.parent
bundle=subprocess.check_output([
    project/'node_modules/.bin/esbuild', root/'preview-view.js',
    '--bundle', '--format=esm', '--minify',
], cwd=project, text=True)
(root/'preview-view-built.js').write_text(bundle)
html=html.replace('RENDER_SCRIPT',bundle.replace('</script','<\\/script'))
target=root/'senbonzakura/preview.html'
target.write_text(html)
(project/'public/demos/chimera-miku/senbonzakura/preview.html').write_text(html)
print(f'{target}: {len(data["face"]["frames"])} CHIMERA control frames at {wire["rate"]:g} fps')
