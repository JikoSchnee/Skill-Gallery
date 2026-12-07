from hand_math import *
solutions={}
def fit(name,notes):
    targets=[contact(n) if n else None for n in notes]+[None,None]
    anchor=np.mean([p[0]-chains[i][1][0] for i,p in enumerate(targets) if p is not None])
    ref=np.r_[anchor,-1.8,.45,65*degrees,0.,0.]
    initial=np.r_[ref,np.tile(np.array([0,0,22,55,32])*degrees,5)]
    low=np.r_[anchor-2,-3.6,-.4,15*degrees,-.8,-1,np.tile(np.array([-35,-20,-12,4,2])*degrees,4),np.array([-85,-85,-55,-10,-10])*degrees]
    high=np.r_[anchor+2,-1.05,1.6,115*degrees,.8,1,np.tile(np.array([35,20,85,108,78])*degrees,4),np.array([85,85,90,85,80])*degrees]
    if name=='Am':
        # C and Am share the wrist frame, index and middle contacts.
        fixed=list(range(16))
        initial[fixed]=solutions['C'][fixed]
        low[fixed]=initial[fixed]-1e-8
        high[fixed]=initial[fixed]+1e-8
    def evaluate(v,export=False):
        origin=v[:3];wrist=R.from_euler('xyz',v[3:6]).as_matrix()
        blocks=[];bones={}
        for i,goal in enumerate(targets):
            angles=v[6+5*i:11+5*i];clouds=[];p,rots=digit(i,angles,wrist,origin,clouds)
            bones.update({k:R.from_matrix(q).as_quat().tolist() for k,q in zip(chains[i][0],rots)})
            thumb=i==4
            if thumb: goal=np.array([origin[0]-.55,.04,(-.81 if name=='G' else -.71)])
            if goal is None: goal=np.array([p[0,0]+.08,-.95,.97])
            active=i<3 and targets[i] is not None
            dist=(p[-1]-goal)*(35 if active or thumb else .7)
            # Keep the proximal segments above the playing surface where they overlap it.
            samples=np.vstack([(1-t)*p[:-1]+t*p[1:] for t in (.25,.55,.85)])
            inside=np.clip((samples[:,1]+1.38)*5,0,1)
            clearance=np.maximum(0,(samples[:,2]+.8 if thumb else .37-samples[:,2]))*inside
            # Evaluate the most exposed skin in each phalanx, including pad thickness.
            obstacles=[]
            open_strings={'C':[1,3],'Am':[1,5],'D':[4],'Em':[1,2,3,6],'G':[2,3,4],'A':[1,5],'Bm':[],'F#m':[]}[name]
            for cloud in clouds:
                y,z=cloud[:,1],cloud[:,2]
                vertical=z+.67 if thumb else .048-z
                obstacles.append(max(0,np.minimum(1.155-abs(y),vertical).max()))
                if thumb:
                    obstacles.append(0)
                else:
                    dy=np.min(np.abs(y[:,None]-(np.array(open_strings)-3.5)*.36),axis=1) if open_strings else np.full(len(y),10.)
                    obstacles.append(max(0,np.minimum(.045-dy,.175-z).max()))
            blocks.append(np.r_[dist,clearance*3,np.array(obstacles)*20,(angles-initial[6+5*i:11+5*i])*.13,(angles[4]-.65*angles[3])*.35])
        if export:
            # Parent reflection sits outside the rigid rotation in the scene graph.
            return {'position':origin.tolist(),'wrist':R.from_matrix(wrist).as_quat().tolist(),'bones':bones}
        return np.concatenate([*blocks,(v[:6]-ref)*[.1,.12,.12,.25,.25,.25]])
    block=24
    sparsity=lil_matrix((block*5+6,len(initial)))
    sparsity[:,:6]=1
    for i in range(5): sparsity[i*block:(i+1)*block,6+i*5:11+i*5]=1
    if name=='C':
        def paired(v):
            other=v[:31].copy()
            other[16:21]=v[31:]
            original=targets[2]
            targets[2]=contact((2,3))
            alt=evaluate(other)[2*block:3*block]
            targets[2]=original
            return np.r_[evaluate(v[:31]),alt]
        both=least_squares(paired,np.r_[initial,initial[16:21]],bounds=(np.r_[low,low[16:21]],np.r_[high,high[16:21]]),max_nfev=90)
        initial=both.x[:31]
        low[:16]=initial[:16]-1e-8
        high[:16]=initial[:16]+1e-8
        solutions['AmRing']=both.x[31:]
    if name=='Am': initial[16:21]=solutions['AmRing']
    result=least_squares(evaluate,initial,bounds=(low,high),jac_sparsity=sparsity.tocsr(),max_nfev=100,ftol=1e-6)
    solutions[name]=result.x.copy()
    out=evaluate(result.x,True)
    print(name,'errors',[(np.linalg.norm(result.fun[i*block:i*block+3])/35).round(3) for i in range(3)],flush=True)
    lifted={}
    for i,goal in enumerate(targets[:3]):
        if goal is None: continue
        sl=slice(6+i*5,11+i*5)
        angles=result.x[sl].copy()
        wrist=R.from_quat(out['wrist']).as_matrix()
        def release(a):
            path,_=digit(i,a,wrist,result.x[:3])
            return np.r_[path[-1]-goal-[0,0,.32],.012*(a-angles)]
        a=least_squares(release,angles,bounds=(np.minimum(angles,[-.62,-.35,-.21,.06,.03]),np.maximum(angles,[.62,.35,1.5,1.9,1.38]))).x
        _,rotations=digit(i,a,wrist,result.x[:3])
        lifted.update({k:R.from_matrix(q).as_quat().tolist() for k,q in zip(chains[i][0],rotations)})
    out['lifted']=lifted
    return out
if __name__=='__main__':
    poses={n:fit(n,notes) for n,notes in chords.items()}
    (WEB/'poses.json').write_text(json.dumps({'scale':float(scale),'center':center.tolist(),'basis':np.array([x,y,z]).tolist(),'poses':poses},indent=1))
