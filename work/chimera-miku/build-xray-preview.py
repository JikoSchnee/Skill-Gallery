"""Build the self-contained YYB interior toggle viewer from the original PMX and CHIMERA tracks."""
import base64, io, json, struct
from pathlib import Path
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parent
model=json.load(open('/private/tmp/yyb-parsed.json'))
texture_folder=Path('/Users/jikoschnee/Downloads/YYB Hatsune Miku_10th')
track=json.loads((root/'senbonzakura/lip-track.json').read_text())
assert track['rate']==100
encode=lambda raw:base64.b64encode(raw).decode()
packed=lambda values,dtype='<f4':encode(np.asarray(values,dtype=dtype).tobytes())
vertices=model['vertices']
data={key:packed([p[key] for p in vertices]) for key in ('position','normal','uv')}
data['indices']=packed([face['indices'] for face in model['faces']],'<u4')
data['targets']=[]
for vowel in 'あいうえお':
    morph=next(m for m in model['morphs'] if m['name']==vowel)
    delta=np.zeros((len(vertices),3))
    for element in morph['elements']:delta[element['index']]=element['position']
    data['targets'].append(packed(delta*3.0))  # YYB's lip morphs are authored subtly for MMD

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
mouth=(root/'senbonzakura/yyb-mouth.vmd').read_bytes()
count=struct.unpack_from('<I',mouth,54)[0]
timeline={}
for name,index,value in struct.iter_unpack('<15sIf',mouth[58:58+23*count]):
    timeline.setdefault(index,{})[name.rstrip(b'\0').decode('cp932')]=value
# The mouth VMD is sampled at 30 fps. The articulation file's 100 Hz rate must not be used here.
data['weights']=[timeline.get(i,{}) for i in range(max(timeline)+1)]
audio='data:audio/wav;base64,'+encode((root/'senbonzakura/chimera.wav').read_bytes())
html=(root/'xray-shell.html').read_text().replace('AUDIO_DATA',audio).replace('MODEL_DATA',json.dumps(data,separators=(',',':')))
html=html.replace('RENDER_SCRIPT',(Path('/private/tmp/yyb-xray-render.js')).read_text().replace('</script','<\\/script'))
(target:=root/'senbonzakura/xray.html').write_text(html)
print(f'{target}: {len(data["weights"])} frames at 30 fps')
