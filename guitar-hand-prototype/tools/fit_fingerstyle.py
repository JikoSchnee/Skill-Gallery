"""Fit a stationary picking wrist and bounded finger hinges for free strokes."""
from hand_math import *
# Undo the fretting-hand reflection before fitting the picking side.
flip=np.diag([1,1,-1])
for _,base,rest,_,_ in chains:
    base[:]=flip@base
    rest[0]=flip@rest[0]
# Use the fleshy face opposite the thumbnail, behind the tip.
thumb_skin=vertices(0,'thumb_dist')
thumb_nail=vertices(1,'thumb_dist')
dorsal=thumb_nail.mean(axis=0)-thumb_skin.mean(axis=0)
dorsal[1]=0
dorsal=unit(dorsal)
length=thumb_skin[:,1].max()
band=thumb_skin[(thumb_skin[:,1]>.52*length)&(thumb_skin[:,1]<.78*length)]
pad=band[np.argmin(band@dorsal)]
chains[4][4][-1]=pad*scale
strings=[3,2,1,None,4]
def target(i,string,height):
    return np.array([[7.6,8.35,9.1,10.1,6.65][i],(string-3.5)*.36,height])
lo=np.array([-32,-15,-12,3,2])*degrees
hi=np.array([32,15,88,95,70])*degrees
thumblo=np.array([-70,-55,-45,-15,-10])*degrees
thumbhi=np.array([70,55,80,75,65])*degrees
rest=np.array([0,0,25,33,18])*degrees
loall=np.r_[5,-1,1.1,-.95,-.8,-.9,np.tile(lo,4),thumblo]
hiall=np.r_[11,5,4,.95,.8,.9,np.tile(hi,4),thumbhi]
def wrist(v):return R.from_rotvec(v[3:6]).as_matrix()@np.diag([1,-1,-1])
# Werner, fbGm89Jrh9M: hq1 (front), hq3 (player). Use the string line
# as horizontal in both projections. These are approximate visual targets.
palm_basis=np.array([x,y,z])
to_wrist=palm_basis@unit(position('radius_ulna')-center)
# Use the dorsal normal of the neutral palm, independent of fingertip positions.
dorsal_sign=np.sign((palm_basis@world('midd_dist')[:3,:3]@np.array([1.,0,0]))[2])
palm_normal=np.array([0,0,dorsal_sign])
def residual(v):
    errors=[]
    ends=[]
    for i,string in enumerate(strings):
        a=v[6+i*5:11+i*5];p,_=digit(i,a,wrist(v),v[:3])
        ends.append(p)
        if string is None:
            # Little finger follows the ring finger loosely, outside the treble edge.
            # Couple joint motion loosely instead of aiming the little fingertip
            # at an elevated world-space target.
            ring=v[16:21]
            errors.extend((a-ring-[.025,0,0,.06,.03])*2.5)
            errors.append(4*max(0,p[-1,2]-ends[2][-1,2]-.20))
        else:
            errors.extend((p[-1]-target(i,string,.38))*[10,65 if i<3 else 12,20])
        if i in (1,2):
            # Keep the proximal shafts in separate lanes. Knuckles are fixed
            # anatomical anchors; maintain their ordering through the first joint.
            previous=ends[i-1]
            across=unit(p[0]-previous[0])
            for fraction in (.35,.7,1.):
                gap=(1-fraction)*(p[0]-previous[0])+fraction*(p[1]-previous[1])
                errors.append(18*max(0,.97*np.linalg.norm(p[0]-previous[0])-gap@across))
        if 0<i<3:
            gaps=np.linalg.norm(p[1:]-ends[i-1][1:],axis=1)
            errors.extend(12*np.maximum(.82-gaps,0))
        errors.extend((a-rest)*.32)
        errors.extend(np.maximum(.48-p[:-1,2],0)*4)
    # In the board frame +X points to the bridge, +Y to the bass edge.
    # Fit the arm approach in the board plane AND its elevation above the soundboard.
    arm=wrist(v)@to_wrist
    back=wrist(v)@palm_normal
    return np.r_[errors,22*(arm-unit(np.array([.18,.97,.16]))),16*(back-unit(np.array([-.22,-.12,.97]))),v[3:6]*.7]
v=least_squares(residual,np.r_[8,2,2,0,0,0,np.tile(rest,5)],bounds=(loall,hiall),max_nfev=90).x
for i in range(3):
    tip=digit(i,v[6+i*5:11+i*5],wrist(v),v[:3])[0][-1]
    print('rest',names[i], 'lateral offset / string spacing', round((tip[1]-target(i,strings[i],.38)[1])/.36,3))
def quats(i,a):
    _,qs=digit(i,a,wrist(v),v[:3]);return {k:R.from_matrix(q).as_quat().tolist() for k,q in zip(chains[i][0],qs)}
out={'rotation':R.from_matrix(wrist(v)@np.array([x,y,z])).as_quat().tolist(),'origin':v[:3].tolist(),'center':center.tolist(),'scale':float(scale),'home':{},'notes':{}}
for i in range(5):out['home'].update(quats(i,v[6+i*5:11+i*5]))
for string,i in [(1,2),(2,1),(3,0),(4,4),(5,4),(6,4)]:
    a=v[6+i*5:11+i*5];poses=[]
    for height,travel in [(.145,0),(.48,-.25 if i==4 else .25)]:
        goal=target(i,string,height)+[0,travel,0]
        def err(q):
            p,_=digit(i,q,wrist(v),v[:3]);return np.r_[(p[-1]-goal)*[2 if i==4 else 25,25,25],(q-a)*.12,np.maximum(.32-p[:-1,2],0)*2]
        q=least_squares(err,a,bounds=(thumblo if i==4 else lo,thumbhi if i==4 else hi)).x
        print(string,height,np.linalg.norm(err(q)[:3])/25)
        p,_=digit(i,q,wrist(v),v[:3])
        poses.append({'bones':quats(i,q),'shift':[0,float(goal[1]-p[-1,1]),float(goal[2]-p[-1,2])]})
    # A small wrist adjustment completes a bass stroke at the thumb's reach limit.
    out['notes'][string]=poses
(WEB/'fingerstyle.json').write_text(json.dumps(out))
