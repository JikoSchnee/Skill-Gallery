"""Retarget a CHIMERA lip-track to the original MMD Miku v2 vertex morphs."""
import io, json, math, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image
here = Path(__file__).resolve().parent
model = Path(sys.argv[1])
stream = model.open('rb')
def read(fmt):
    return struct.unpack('<'+fmt, stream.read(struct.calcsize('<'+fmt)))
def name(n):
    return stream.read(n).split(b'\0')[0].decode('cp932')
assert stream.read(3)==b'Pmd'
read('f'); title=name(20); stream.read(256)
vertices=np.array([read('8f2H2B')[:8] for _ in range(read('I')[0])],dtype='<f4')
indices=np.frombuffer(stream.read(2*read('I')[0]),dtype='<u2').reshape(-1,3)[:,::-1].copy()
materials=[]
for _ in range(read('I')[0]):
    values=read('11f2BI'); texture=name(20)
    materials.append((values[:4],values[-1],texture))
stream.read(39*read('H')[0])
for _ in range(read('H')[0]):
    _,_,length,_,_=read('HHBHf');stream.read(2*length)
morph={}
for _ in range(read('H')[0]):
    label=name(20);n,kind=read('IB')
    rows=[read('I3f') for _ in range(n)]
    if not kind: base=[r[0] for r in rows]
    else: morph[label]=rows
print(title,list(morph))
labels=[l for l in 'あいうえお' if l in morph]
assert 'あ' in labels and len(labels)>=3
track=json.loads((here/'lip-track.json').read_text())
def visemes(frame):
    u,l,ux,lx,width,jaw=frame
    opening=np.clip((u-l-.02)/1.55,0,1)
    rounded=np.clip((.55-width)*1.8+((ux+lx)/2-6.45)*.38,0,1)
    spread=np.clip((width-.38)*1.5,0,1)*(1-rounded)
    broad=np.clip((jaw-.4)/1.15,0,1)
    w={'あ':(1-spread-rounded),'い':spread*(1-broad),'え':spread*broad,'う':rounded*(1-broad),'お':rounded*broad}
    for absent,fallback in [('え','い'),('お','う')]:
        if absent not in labels:w[fallback]+=w[absent]
    return [opening*w[k] for k in labels]
weights=np.array([visemes(f) for f in track['frames']],dtype='<f4')
# VMD's 30 fps timeline can be loaded directly onto the untouched PMD.
def sjis(s,n):return s.encode('cp932').ljust(n,b'\0')
vmd=bytearray(sjis('Vocaloid Motion Data 0002',30)+sjis(title,20)+struct.pack('<I',0))
keys=[]
for frame in range(math.ceil((len(weights)-1)*30/track['rate'])+1):
    t=min(frame*track['rate']/30,len(weights)-1);a=int(t)
    w=weights[a]*(1-t+a)+weights[min(a+1,len(weights)-1)]*(t-a)
    keys.extend(sjis(label,15)+struct.pack('<If',frame,v) for label,v in zip(labels,w))
vmd+=struct.pack('<I',len(keys))+b''.join(keys)+bytes(16)
(here/'miku-mouth.vmd').write_bytes(vmd)
# Offline preview GLB. Keep the original positions, normals, UVs and expression deltas.
doc={'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0,'name':'Miku'}],
     'bufferViews':[],'accessors':[],'materials':[],'animations':[]}
blob=bytearray()
def view(raw):
    while len(blob)%4:blob.append(0)
    i=len(doc['bufferViews']);doc['bufferViews'].append({'buffer':0,'byteOffset':len(blob),'byteLength':len(raw)});blob.extend(raw);return i
def acc(array,typ,ctype=5126):
    a=np.ascontiguousarray(array,dtype='<f4' if ctype==5126 else '<u2')
    obj={'bufferView':view(a.tobytes()),'componentType':ctype,'count':len(a),'type':typ}
    obj.update(min=np.atleast_1d(a.min(axis=0)).tolist(),max=np.atleast_1d(a.max(axis=0)).tolist())
    doc['accessors'].append(obj);return len(doc['accessors'])-1
vertices[:,[2,5]]*=-1
attrs={'POSITION':acc(vertices[:,:3],'VEC3'),'NORMAL':acc(vertices[:,3:6],'VEC3'),'TEXCOORD_0':acc(vertices[:,6:8],'VEC2')}
targets=[]
for label in labels:
    d=np.zeros((len(vertices),3))
    for i,x,y,z in morph[label]:d[base[i]]=[x,y,-z]
    targets.append({'POSITION':acc(d,'VEC3')})
prims=[];start=0
for col,count,tex in materials:
    pbr={'baseColorFactor':list(col),'metallicFactor':0,'roughnessFactor':1}
    if tex:
        img=io.BytesIO();Image.open(model.parent/tex).convert('RGB').save(img,'PNG')
        doc.setdefault('images',[]).append({'bufferView':view(img.getvalue()),'mimeType':'image/png'})
        doc.setdefault('textures',[]).append({'source':len(doc['images'])-1})
        pbr['baseColorTexture']={'index':len(doc['textures'])-1}
    doc['materials'].append({'pbrMetallicRoughness':pbr,'doubleSided':True})
    num=count//3
    prims.append({'attributes':attrs,'indices':acc(indices[start:start+num].flatten(),'SCALAR',5123),'material':len(prims),'targets':targets});start+=num
doc['meshes']=[{'primitives':prims,'extras':{'targetNames':labels},'weights':[0]*len(labels)}]
doc['animations']=[{'name':'CHIMERA','samplers':[{'input':acc(np.arange(len(weights))/track['rate'],'SCALAR'),'output':acc(weights.flatten(),'SCALAR')}],'channels':[{'sampler':0,'target':{'node':0,'path':'weights'}}]}]
while len(blob)%4:blob.append(0)
doc['buffers']=[{'byteLength':len(blob)}]
j=json.dumps(doc,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
(here/'classic.glb').write_bytes(struct.pack('<4sIIII',b'glTF',2,28+len(blob)+len(j),len(j),0x4e4f534a)+j+struct.pack('<II',len(blob),0x004e4942)+blob)
print(vertices[:,:3].min(0),vertices[:,:3].max(0),labels,weights.max(0))
