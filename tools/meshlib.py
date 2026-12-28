import numpy as np
from collections import defaultdict
def quads(faces): return np.array([[p[0] for p in f] for f in faces])
def compact(Q,*attrs):
    u,inv=np.unique(Q,return_inverse=True); return (inv.reshape(Q.shape),)+tuple(a[u] for a in attrs)
def catmull(Q,P,*attrs):
    """Catmull-Clark once; extra attributes are averaged linearly."""
    n=len(P); E={}; Ef=defaultdict(list)
    def eid(a,b):
        k=(a,b) if a<b else (b,a)
        if k not in E: E[k]=len(E)
        return E[k]
    qe=np.zeros_like(Q)
    for i,q in enumerate(Q):
        for k in range(4): e=eid(q[k],q[(k+1)%4]); qe[i,k]=e; Ef[e].append(i)
    ev=np.array(list(E.keys())); ne=len(ev); fp=P[Q].mean(1)
    cnt=np.array([len(Ef[e]) for e in range(ne)]); bd=cnt==1
    mid=P[ev].mean(1); ep=mid.copy()
    for e in range(ne):
        if not bd[e]: ep[e]=(P[ev[e,0]]+P[ev[e,1]]+fp[Ef[e]].sum(0))/4
    val=np.zeros(n); fs=np.zeros((n,3)); es=np.zeros((n,3)); 
    for k in range(4): np.add.at(val,Q[:,k],1); np.add.at(fs,Q[:,k],fp)
    ec=np.zeros(n)
    for k in range(2): np.add.at(es,ev[:,k],mid); np.add.at(ec,ev[:,k],1)
    v=np.maximum(val,1)[:,None]; NP=(fs/v+2*es/np.maximum(ec,1)[:,None]+(v-3)*P)/v
    bs=np.zeros((n,3)); bc=np.zeros(n)
    for k in range(2): np.add.at(bs,ev[bd,k],P[ev[bd,1-k]]); np.add.at(bc,ev[bd,k],1)
    on=bc>0; NP[on]=(6*P[on]+bs[on])/(6+bc[on])[:,None]
    np_=np.concatenate([NP,ep,fp]); out=[np.concatenate([a,a[ev].mean(1),a[Q].mean(1)]) for a in attrs]
    NQ=[]
    for i,q in enumerate(Q):
        for k in range(4): NQ.append([q[k],n+qe[i,k],n+ne+i,n+qe[i,(k-1)%4]])
    return (np.array(NQ),np_)+tuple(out)
def tri(Q): return np.concatenate([Q[:,[0,1,2]],Q[:,[0,2,3]]])
def clip(T,f,*attrs):
    """Keep f>=0, cutting triangles cleanly on f=0. attrs[0] is the position."""
    attrs=[list(a) for a in attrs]; f=list(f); cache={}; out=[]
    def cut(a,b):
        k=(a,b) if a<b else (b,a)
        if k not in cache:
            t=f[a]/(f[a]-f[b])
            for A in attrs: A.append(A[a]+(A[b]-A[a])*t)
            f.append(0.); cache[k]=len(f)-1
        return cache[k]
    for t in T:
        s=[f[i]>=0 for i in t]; c=sum(s)
        if c==3: out.append(list(t))
        elif c==0: continue
        else:
            k=s.index(True) if c==1 else s.index(False); a,b,d=t[k],t[(k+1)%3],t[(k+2)%3]
            ab,ad=cut(a,b),cut(a,d)
            if c==1: out.append([a,ab,ad])
            else: out+= [[ab,b,d],[ab,d,ad]]
    T=np.array(out); u,inv=np.unique(T,return_inverse=True)
    return (inv.reshape(-1,3),)+tuple(np.array(A)[u] for A in attrs)
def loops(T):
    E=set()
    for t in T:
        for k in range(3): E.add((t[k],t[(k+1)%3]))
    nx={a:b for a,b in E if (b,a) not in E}; L=[]
    while nx:
        s=next(iter(nx)); l=[s]; c=nx.pop(s)
        while c in nx and c!=s: l.append(c); c=nx.pop(c)
        L.append(l)
    return L
def smooth(T,P,it=5,lam=.5,mask=None):
    n=len(P); e=np.concatenate([T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]]); e=np.concatenate([e,e[:,::-1]]); c=np.bincount(e[:,0],minlength=n)[:,None]
    for _ in range(it):
        s=np.zeros_like(P); np.add.at(s,e[:,0],P[e[:,1]]); q=P+lam*(s/np.maximum(c,1)-P); P=np.where(mask[:,None],q,P) if mask is not None else q
    return P
def vnormals(T,P):
    n=np.zeros_like(P); a,b,c=P[T[:,0]],P[T[:,1]],P[T[:,2]]; f=np.cross(b-a,c-a)
    for k in range(3): np.add.at(n,T[:,k],f)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
class Part:
    def __init__(s,T,P,W,C,R): 
        n=len(P); s.T=np.asarray(T);s.P=np.asarray(P,float);s.W=W if W.ndim==2 else np.tile(W,(n,1)); s.C=np.tile(C,(n,1)) if np.ndim(C)==1 else C; s.R=np.full(n,R,float) if np.ndim(R)==0 else R
def hexc(h): h=h.lstrip('#'); c=np.array([int(h[i:i+2],16) for i in (0,2,4)])/255; return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def rot(axis,a):
    x,y,z=axis/np.linalg.norm(axis); c,s=np.cos(a),np.sin(a); C=1-c
    return np.array([[c+x*x*C,x*y*C-z*s,x*z*C+y*s],[y*x*C+z*s,c+y*y*C,y*z*C-x*s],[z*x*C-y*s,z*y*C+x*s,c+z*z*C]])
def lofted(secs,close=True,cap0=False,cap1=False):
    """secs: list of (m,3) rings -> triangles. rings counter-clockwise seen from the end they run toward."""
    m=len(secs[0]); P=np.concatenate(secs); T=[]
    for j in range(len(secs)-1):
        for i in range(m if close else m-1):
            a=j*m+i;b=j*m+(i+1)%m; T+=[[a,b,b+m],[a,b+m,a+m]]
    for on,j,fl in ((cap0,0,1),(cap1,len(secs)-1,0)):
        if on:
            c=len(P); P=np.concatenate([P,secs[j].mean(0)[None]])
            for i in range(m): a=j*m+i;b=j*m+(i+1)%m; T.append([c,b,a] if fl else [c,a,b])
    return np.array(T),P
def hashn(p,seed):
    q=np.floor(p).astype(np.int64); h=(q[...,0]*374761393+q[...,1]*668265263+q[...,2]*2147483647+seed*1274126177)&0xffffffff
    h=((h^(h>>13))*1274126177)&0xffffffff; h^=h>>16; return (h&0xffffff)/0xffffff
def vnoise(p,seed=0):
    f=p-np.floor(p); f=f*f*(3-2*f); b=np.floor(p); r=0
    for i in range(8):
        o=np.array([i&1,i>>1&1,i>>2&1]); w=np.prod(np.where(o,f,1-f),axis=-1); r=r+w*hashn(b+o,seed)
    return r*2-1
