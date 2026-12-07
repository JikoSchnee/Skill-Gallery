"""Fit the three treble-string strokes in the stationary palm frame."""
from hand_math import WEB, chains, world, position, nodes, ids, unit, rot, R, np, json, least_squares

path = WEB/'fingerstyle.json'
pose = json.loads(path.read_text())
scale_length = 8.5/(1-2**(-5/12))
spacing = .36 + .84*(52.5*scale_length/648/5-.36)
import sys
from hand_math import vertices
bass='--bass' in sys.argv
for string, i in ([(4,4),(5,4),(6,4)] if bass else [(3,0),(2,1),(1,2)]):
    keys, _, _, axes, offsets = chains[i]
    if bass:
        skin=vertices(0,keys[-1])
        dorsal=vertices(1,keys[-1]).mean(axis=0)-skin.mean(axis=0)
        dorsal[1]=0
        length=skin[:,1].max()
        band=skin[(skin[:,1]>.52*length)&(skin[:,1]<.78*length)]
        offsets=offsets.copy()
        offsets[-1]=band[np.argmin(band@unit(dorsal))]*pose['scale']
    for stage, frame in enumerate(pose['notes'][str(string)]):
        original = [R.from_quat(frame['bones'][k]).as_matrix() for k in keys]
        root = R.from_quat(pose['rotation']).as_matrix()
        def solve(a):
            p = pose['origin'] + root @ (position(keys[0])-pose['center'])*pose['scale']
            basis = root @ world(keys[0])[:3,:3]
            rotations = []
            for j,k in enumerate(keys):
                if j:
                    basis = basis @ R.from_quat(nodes[ids[k]]['rotation']).as_matrix()
                adjustment = rot(axes[j],a[j])
                if j==0:
                    adjustment = rot(unit(np.cross(axes[j],[0,1,0])),a[3]) @ adjustment
                q = original[j] @ adjustment
                rotations.append(q)
                basis = basis @ q
                p += basis @ offsets[j]
            return p, rotations
        goal = solve(np.zeros(4))[0].copy()
        goal[1:] = [(string-3.5)*spacing+((-.25 if bass else .25) if stage else 0), .48 if stage else .145]
        def residual(a):
            return np.r_[(solve(a)[0]-goal)*[.3,50,50],a*.15]
        result = least_squares(residual,np.zeros(4),bounds=(-.75,.75))
        point, rotations = solve(result.x)
        error = np.linalg.norm(point[1:]-goal[1:])
        print(string,stage,'transverse error',round(error,4))
        if not stage and error>.02: raise ValueError('unreachable contact')
        frame['bones'] = {k:R.from_matrix(q).as_quat().tolist() for k,q in zip(keys,rotations)}
        frame['shift'] = [0,0,0]
path.write_text(json.dumps(pose))
