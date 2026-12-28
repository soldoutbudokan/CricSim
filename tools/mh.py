import numpy as np, gzip, json, re, os
D=os.path.join(os.environ['MPFB2_DATA'],'')  # the CC0 data/mpfb2 directory of the MakeHuman base mesh
def load_obj():
    V=[];UV=[];groups={};cur=None
    for l in open(D+'3dobjs/base.obj'):
        s=l.split()
        if not s: continue
        if s[0]=='v': V.append([float(x) for x in s[1:4]])
        elif s[0]=='vt': UV.append([float(x) for x in s[1:3]])
        elif s[0]=='g': cur=groups.setdefault(s[1],[])
        elif s[0]=='f': cur.append([tuple(int(a)-1 for a in p.split('/')[:2]) for p in s[1:]])
    return np.array(V),np.array(UV),groups
def target(name):
    p=D+'targets/'+name+'.target.gz'; d=np.zeros((19158,3))
    for l in gzip.open(p,'rt'):
        s=l.split()
        if len(s)==4 and s[0][0]!='#': d[int(s[0])]=[float(x) for x in s[1:]]
    return d
def human(race=dict(caucasian=.45,asian=.2,african=.35),muscle=.68,weight=.5,height=.35,prop=.8,extra={}):
    V,UV,G=load_obj()
    for r,w in race.items(): V=V+w*target(f'macrodetails/{r}-male-young')
    m=(muscle-.5)*2; ms={'averagemuscle':1-m,'maxmuscle':m} if m>=0 else {'averagemuscle':1+m,'minmuscle':-m}
    k=(weight-.5)*2; ws={'averageweight':1-k,'maxweight':k} if k>=0 else {'averageweight':1+k,'minweight':-k}
    for a,x in ms.items():
        for b,y in ws.items():
            if x*y<=0: continue
            V=V+x*y*target(f'macrodetails/universal-male-young-{a}-{b}')
            V=V+x*y*height*target(f'macrodetails/height/male-young-{a}-{b}-maxheight')
            V=V+x*y*(prop-.5)*2*target(f'macrodetails/proportions/male-young-{a}-{b}-idealproportions')
    for n,w in extra.items(): V=V+w*target(n)
    V=V*.1; return V,UV,G
VG=json.load(open(D+'mesh_metadata/basemesh_vertex_groups.json'))
def idx(g): return np.concatenate([np.arange(a,b+1) for a,b in VG[g]])
def joint(V,n): return V[idx(n)].mean(0)
def weights():
    w=json.load(open(D+'rigs/standard/weights.game_engine.json'))['weights']; names=sorted(w); W=np.zeros((19158,len(names)))
    for j,n in enumerate(names):
        for i,x in w[n]: W[i,j]=x
    return names,W
def tris(faces):
    out=[]
    for f in faces:
        for k in range(1,len(f)-1): out.append([f[0][0],f[k][0],f[k+1][0]])
    return np.array(out)
def normals(V,T):
    n=np.zeros_like(V); a,b,c=V[T[:,0]],V[T[:,1]],V[T[:,2]]; f=np.cross(b-a,c-a)
    for k in range(3): np.add.at(n,T[:,k],f)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
def dump(path,parts):
    # quick viewer file: list of (V,T,color)
    json.dump([dict(p=np.round(V,5).ravel().tolist(),i=T.ravel().tolist(),c=c) for V,T,c in parts],open(path,'w'))
