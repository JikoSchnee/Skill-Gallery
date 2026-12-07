"""Adjust only the picking thumb in the existing fingerstyle calibration."""
from hand_math import *

path=WEB/'fingerstyle.json'
out=json.loads(path.read_text())
keys,_,_,axes,_=chains[4]
skin_points=vertices(0,keys[-1])
dorsal=vertices(1,keys[-1]).mean(axis=0)-skin_points.mean(axis=0)
dorsal[1]=0
dorsal=unit(dorsal)
band=skin_points[(skin_points[:,1]>.52*skin_points[:,1].max())&(skin_points[:,1]<.78*skin_points[:,1].max())]
pad=band[np.argmin(band@dorsal)]
root=R.from_quat(out['rotation']).as_matrix()
def fit(bones,string,shift,release=False,home=False):
    original=[R.from_quat(bones[k]).as_matrix() for k in keys]
    def pose(a):
        basis=root@world(keys[0])[:3,:3]
        p=np.array(out['origin'])+shift+root@(position(keys[0])-center)*scale
        rotations=[]
        for j,k in enumerate(keys):
            if j: basis=basis@R.from_quat(nodes[ids[k]]['rotation']).as_matrix()
            delta=R.from_rotvec(a[:3]).as_matrix() if j==0 else rot(axes[j],a[j+2])
            q=original[j]@delta
            rotations.append(q);basis=basis@q
            offset=nodes[ids[keys[j+1]]]['translation'] if j<2 else pad
            p+=basis@np.array(offset)*scale
        return p,basis,rotations
    goal=pose(np.zeros(5))[0].copy()
    if not home:
        goal[1:]=[(string-3.5)*.36-(.25 if release else 0),.48 if release else .145]
    # The photo locates the thumb in front of the index, toward the nut
    # (negative local X). Let its pad roll through the bass string.
    goal[0] = {4: 6.08, 5: 5.6, 6: 4.95}[string]
    direction=unit(np.array([-1.,-.32 if release else -.10,.12 if release else -.12]))
    def residual(a):
        p,b,qs=pose(a)
        return np.r_[(p-goal)*[9,120,120],(b[:,1]-direction)*10,
                     max(0, .22-(b@dorsal)[2])*3,a*np.array([.55,.55,.55,1.4,2.0])]
    v=least_squares(residual,np.zeros(5),bounds=([-1.5]*3+[-.9,-.8],[1.5]*3+[.9,.8])).x
    p,b,qs=pose(v)
    print(string,'thumb axis',b[:,1].round(2),'contact x',round(p[0],2),'cross-string/depth error',np.round(p[1:]-goal[1:],3))
    for k,q in zip(keys,qs):bones[k]=R.from_matrix(q).as_quat().tolist()
fit(out['home'],4,np.zeros(3),home=True)
for string in (4,5,6):
    for i,frame in enumerate(out['notes'][str(string)]):
        fit(frame['bones'],string,np.array(frame['shift']),bool(i))
path.write_text(json.dumps(out))
