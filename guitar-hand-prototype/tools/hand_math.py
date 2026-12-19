"""Fit anatomical hinge angles to the web demo's string contacts (NumPy/SciPy)."""
import json
import struct
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as R

WEB = Path(__file__).resolve().parents[2] / 'public/guitar-chords'
raw = (WEB/'hand.glb').read_bytes()
length = struct.unpack_from('<I', raw, 12)[0]
doc = json.loads(raw[20:20+length])
data = raw[28+length:]
def accessor(i):
    a = doc['accessors'][i]
    v = doc['bufferViews'][a['bufferView']]
    dtype = {5126:'<f4',5123:'<u2',5121:'u1'}[a['componentType']]
    return np.frombuffer(data, dtype, count=a['count']*{'VEC3':3,'VEC4':4,'MAT4':16}[a['type']],offset=v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(a['count'],-1)
def unit(v): return v/np.linalg.norm(v)
def rot(axis,angle): return R.from_rotvec(axis*angle).as_matrix()
nodes=doc['nodes']
ids={n['name']:i for i,n in enumerate(nodes)}
skin=doc['skins'][0]
inverse=accessor(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
def vertices(mesh,bone):
    a=doc['meshes'][mesh]['primitives'][0]['attributes']
    idx=skin['joints'].index(ids[bone])
    mask=np.sum((accessor(a['JOINTS_0'])==idx)*accessor(a['WEIGHTS_0']),axis=1)>.60
    p=accessor(a['POSITION'])[mask]
    return p@inverse[idx,:3,:3].T+inverse[idx,:3,3]
def world(name): return np.linalg.inv(inverse[skin['joints'].index(ids[name])])
def position(name): return world(name)[:3,3]
x=unit(position('pinky_prox')-position('index_prox'))
center=(position('pinky_prox')+position('index_prox'))/2
y=unit(center-position('radius_ulna'));z=unit(np.cross(x,y));y=np.cross(z,x)
frame=np.array([x,y,-z]) # Left hand, dorsal side visible from positive board Z.
scale=3.25/np.linalg.norm(position('index_prox')-position('pinky_prox'))
names=['index','midd','ring','pinky','thumb']
chains=[]
for name in names:
    parts=['meta','prox','dist'] if name=='thumb' else ['prox','midd','dist']
    keys=[name+'_'+p for p in parts]
    last=keys[-1]
    skinpts=vertices(0,last)
    nails=vertices(1,last)
    dorsal=nails.mean(axis=0)-skinpts.mean(axis=0)
    dorsal[1]=0
    dorsal=unit(dorsal)
    # Distal pad near the apex, on the skin side of the nail.
    pad=skinpts[np.argmax(skinpts[:,1]-.35*(skinpts@dorsal))]
    flex=unit(np.cross([0,1,0],-dorsal))
    global_axis=world(last)[:3,:3]@flex
    axes=[unit(world(k)[:3,:3].T@global_axis) for k in keys]
    offsets=[nodes[ids[k]]['translation'] for k in keys[1:]]+[pad]
    base=world(keys[0]); bases=frame@(base[:3,3]-center)*scale
    matrices=[frame@base[:3,:3]]+[R.from_quat(nodes[ids[k]]['rotation']).as_matrix() for k in keys[1:]]
    chains.append((keys,bases,matrices,axes,np.array(offsets)*scale))
    print(name,'nail',dorsal.round(2),'base',bases.round(2),'lengths',np.linalg.norm(offsets,axis=1).round(1),flush=True)
from scipy.sparse import lil_matrix
from threadpoolctl import threadpool_limits
threadpool_limits(1)
degrees=np.pi/180
chords={'C':[(1,2),(2,4),(3,5)],'Am':[(1,2),(2,4),(2,3)],'D':[(2,3),(2,1),(3,2)],'Em':[None,(2,5),(2,4)],'G':[(2,5),(3,6),(3,1)],'A':[(2,4),(2,3),(2,2)],'Bm':[(2,5),(3,2),(4,3)],'F#m':[(2,6),(2,3),(2,2)]}
def contact(note):
    f,s=note
    return np.array([-4.5+8.5*(1-2**(-f/12))/(1-2**(-5/12))-.2,(s-3.5)*.36,.145])
surfaces=[[vertices(0,k)*scale for k in chain[0]] for chain in chains]
def digit(i,angles,wrist,origin,clouds=None):
    keys,base,rest,axes,offsets=chains[i]
    p=origin+wrist@base
    basis=wrist.copy()
    points=[p]
    rotations=[]
    spread,twist,*curl=angles
    for j in range(3):
        hinge=rot(axes[j],curl[j])
        if j==0:
            side=unit(np.cross(axes[j],[0,1,0]))
            hinge=rot(side,spread)@rot(np.array([0,1.,0]),twist)@hinge
        rotations.append(hinge)
        basis=basis@rest[j]@hinge
        if clouds is not None: clouds.append(surfaces[i][j]@basis.T+p)
        p=p+basis@offsets[j]
        points.append(p)
    return np.array(points),rotations
