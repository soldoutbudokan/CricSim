"""Batting gloves and arms, modelled as signed distance fields and meshed offline. Metres.
Glove frame: +y up the bat handle, +z from the handle toward the wrist, right hand."""
import numpy as np, sys, struct
from skimage.measure import marching_cubes
import fast_simplification, trimesh
from scipy import ndimage as nd
rng=np.random.default_rng(5)
V=lambda *a:np.array(a,float)
hexc=lambda h:np.array([int(h[i:i+2],16) for i in (1,3,5)])/255.
def smin(a,b,k): h=np.clip(.5+.5*(b-a)/k,0,1); return b+(a-b)*h-k*h*(1-h)
def cap(P,a,b,r0,r1=None):
    r1=r0 if r1 is None else r1; d=b-a; t=np.clip((P-a)@d/(d@d),0,1); return np.linalg.norm(P-a-t[...,None]*d,axis=-1)-(r0+(r1-r0)*t)
def rbox(P,c,ax,h,r):
    """Rounded box: axes are the rows of ax, half extents h, corner radius r."""
    q=np.abs((P-c)@ax.T)-(np.array(h)-r); return np.linalg.norm(np.maximum(q,0),axis=-1)+np.minimum(q.max(-1),0)-r
def noise(P,s,seed):
    r=np.random.default_rng(seed); q=P*s; i=np.floor(q).astype(int); f=q-i; f=f*f*(3-2*f); L=r.random((64,64,64)); o=0
    for a in (0,1):
        for b in (0,1):
            for c in (0,1):
                w=(f[...,0] if a else 1-f[...,0])*(f[...,1] if b else 1-f[...,1])*(f[...,2] if c else 1-f[...,2]); o=o+w*L[(i[...,0]+a)%64,(i[...,1]+b)%64,(i[...,2]+c)%64]
    return o
pol=lambda th,r,y:V(np.sin(np.radians(th))*r,y,np.cos(np.radians(th))*r)
def frame(th): # tangent (increasing th), up, outward
    t=np.radians(th); return np.array([[np.cos(t),0,-np.sin(t)],[0,1,0],[np.sin(t),0,np.cos(t)]])
PAD,LEATHER,PALM,TRIM,BAND,LINING=range(6)
def glove(P):
    parts=[]; add=lambda d,m:parts.append((d,m))
    ys=[.0345,.0115,-.0120,-.0345]; lean=[2,0,-3,-9]
    hand=None
    U=lambda a,b,k:b if a is None else smin(a,b,k)
    wrist=V(.036,-.002,.098)
    for f,y in enumerate(ys):
        L=lean[f]; k=[pol(94+L,.0375,y*1.02),pol(146+L,.0325,y),pol(203+L,.0295,y*.98),pol(252+L,.0278,y*.95),pol(300+L,.0268,y*.92)]
        base=V(.0445,y*.80,.050)
        hand=U(hand,cap(P,wrist+V(0,y*.45,0),base,.0145,.0135),.012); hand=smin(hand,cap(P,base,k[0],.0130,.0112),.010)
        for a,b,r in zip(k[:-1],k[1:],(.0112,.0106,.0100,.0092)): hand=smin(hand,cap(P,a,b,r),.004)
        # split rolls down the back of each finger
        for j,(th,r,half) in enumerate(((108,.0520,.0152),(151+3*((f%2)*2-1),.0482,.0138+.0016*(f%2)),(196,.0452,.0136-.0014*(f%2)),(239,.0425,.0122))):
            add(rbox(P,pol(th+L,r,y*(1.03-.02*j)),frame(th+L),(half,.0112,.0098-.0006*j),.0074),PAD)
        # two longer bars over the back of the hand, following it to the cuff
        for j,(c,h) in enumerate(((V(.0610,y*.97,.0190),.0165),(V(.0612,y*.86,.0540),.0165))):
            d=V(-.02+(-.10)*j,-.07*np.sign(y)*j,1.); d/=np.linalg.norm(d); o=np.cross(V(0,1,0),d); o/=np.linalg.norm(o); add(rbox(P,c,np.array([d,np.cross(d,o),o]),(h,.0110,.0088),.0070),PAD)
    # heel of the palm fills in against the handle
    hand=smin(hand,cap(P,V(.026,.026,.038),V(.024,-.030,.040),.0190,.0180),.014)
    # thumb: crosses the near side of the handle
    t=[V(.034,.014,.064),V(.012,.032,.045),V(-.012,.038,.0290),V(-.0295,.034,.004)]
    for a,b,r in zip(t[:-1],t[1:],(.0165,.0128,.0112)): hand=smin(hand,cap(P,a,b,r),.007)
    for a,b,w,o_ in ((t[0]*.45+t[1]*.55,t[1]*.62+t[2]*.38,.0135,.0135),(t[1]*.40+t[2]*.60,t[2]*.42+t[3]*.58,.0132,.0122),(t[2]*.38+t[3]*.62,t[3]+V(-.004,.001,-.012),.0122,.0112)):
        d=b-a; l=np.linalg.norm(d); d/=l; mid=(a+b)/2; out=V(mid[0],0,mid[2]); out/=np.linalg.norm(out); out=out*.72+V(0,.70,0); out-=d*(out@d); out/=np.linalg.norm(out)
        add(rbox(P,mid+out*o_,np.array([d,np.cross(out,d),out]),(l/2+.0035,w,.0088),.0072),PAD)
    # cuff: an oval gauntlet, flared, with a rolled hem and a closing strap
    ax=V(.05,-.02,1.); ax/=np.linalg.norm(ax); c0=V(.037,-.001,.082); q=P-c0; s=q@ax; e=np.cross(V(0,1,0),ax); e/=np.linalg.norm(e); u=np.cross(ax,e); ex=q@e; uy=q@u
    fl=.0300+.035*np.clip(s,0,.07); ang=np.arctan2(uy*1.0,ex); rr=np.sqrt((ex*1.10)**2+(uy*.90)**2)
    wr=.0009*np.sin(ang*9+s*60)+.0012*(noise(P,55,3)-.5)*2
    shell=np.maximum(np.abs(rr-fl-wr)-.0032,np.maximum(-s-.004,s-.066)); add(shell,LEATHER)
    hem=np.maximum(np.abs(rr-fl)-.0042,np.abs(s-.0615)-.0060)-.0006; add(hem,TRIM)
    strap=np.maximum(np.abs(rr-fl-.0042)-.0016,np.abs(s-.036)-.0125)-.0008; add(strap,BAND)
    tab=rbox(P,c0+ax*.036+e*.0375+u*.004,np.array([ax,u,e]),(.0135,.0165,.0030),.0024); add(tab,TRIM)
    inner=np.maximum(rr-fl+.004,np.maximum(-s+.004,s-.058)); add(np.where(s>.0,np.maximum(rr-fl+.0035,np.abs(s-.012)-.010),1.),LINING)
    # soft gusset leather between back pads and hand
    back=None
    for y in (.030,.008,-.014,-.034): back=U(back,cap(P,V(.0475,y,.004),V(.0465,y*.85,.070),.0112),.010)
    hand=smin(hand,back,.008)
    grip=np.sqrt((P[...,0])**2+(P[...,2]*1.12)**2)-.0163
    hand=np.maximum(hand,-grip)   # never through the handle
    hand=hand+.0008*(noise(P,140,9)-.5)*2*(np.abs(P[...,1])<.09)
    add(hand,LEATHER)
    D=np.stack([p[0] for p in parts],-1); m=np.array([p[1] for p in parts]); i=D.argmin(-1); two=np.partition(D,1,-1)
    return D.min(-1),m[i],two[...,1]-two[...,0]
def forearm(P):
    """y=0 at the wrist, y=.285 at the elbow; +x is the thumb side, +z the back of the arm."""
    y=P[...,1]; t=np.clip(y/.285,-.2,1.3)
    rx=np.interp(t,[-.2,0,.12,.35,.62,.82,1,1.15],[.0265,.0268,.0275,.0360,.0445,.0460,.0410,.034]); rz=np.interp(t,[-.2,0,.12,.35,.62,.82,1,1.15],[.0215,.0215,.0235,.0315,.0385,.0395,.0390,.034])
    cx=np.interp(t,[0,.5,.8,1],[0,.003,.005,0]); x=P[...,0]-cx; z=P[...,2]
    d=(np.sqrt((x/rx)**2+(z/rz)**2)-1)*np.minimum(rx,rz)*.93
    d=smin(d,cap(P,V(.020,.262,-.006),V(.012,.105,-.012),.0290,.0185),.018)   # brachioradialis
    d=smin(d,cap(P,V(-.020,.250,-.004),V(-.010,.110,-.006),.0268,.0170),.016) # flexors
    d=smin(d,cap(P,V(.004,.245,.014),V(.004,.02,.010),.0240,.0125),.014)      # extensors
    d=smin(d,np.linalg.norm(P-V(-.004,.288,.026),axis=-1)-.0185,.016)          # point of the elbow
    d=smin(d,np.linalg.norm(P-V(-.021,.010,.010),axis=-1)-.0085,.012)          # wrist bone
    d=np.maximum(d,np.linalg.norm(P-V(0,.10,0),axis=-1)-.236)
    d=np.maximum(d,-(y+.025))
    m=np.full(d.shape,PALM); a=np.arctan2(z,x)
    band=np.maximum((np.sqrt((x/(rx+.0050))**2+(z/(rz+.0050))**2)-1)*np.minimum(rx,rz),np.abs(y-.078)-.026)
    band=band-.0022*np.clip(1-((y-.078)/.030)**2,0,1)+.0007*np.sin(y*900)
    # the sleeveless part ends; towelling band sits clear of the cuff
    g=np.minimum(d,band); m=np.where(band<d,BAND,m); return g,m,np.abs(band-d)
def upper(P):
    """y=0 at the elbow, y=.40 at the shoulder. Bare to .09, then a loose playing sleeve."""
    y=P[...,1]; t=np.clip(y/.40,-.2,1.); rx=np.interp(t,[-.15,0,.3,.6,1],[.037,.0405,.0455,.0520,.058]); rz=np.interp(t,[-.15,0,.3,.6,1],[.035,.0385,.0460,.0540,.060])
    d=(np.sqrt((P[...,0]/rx)**2+(P[...,2]/rz)**2)-1)*np.minimum(rx,rz)*.93; d=np.maximum(d,-(y+.045)); d=np.maximum(d,y-.02)
    d=np.maximum(d,.0-(np.linalg.norm(P-V(0,.34,0),axis=-1)*-1+.385)) if 0 else d
    a=np.arctan2(P[...,2],P[...,0]); sx=np.interp(y,[-.06,0,.1,.3],[.0535,.0545,.0580,.0640]); sz=np.interp(y,[-.06,0,.1,.3],[.0500,.0525,.0575,.0660])
    ridge=lambda q:.5-.5*np.cos(2*np.pi*q)
    spiral=y*13+a*.55+1.1*noise(P,14,4); cross_=y*9-a*.8+1.3*noise(P,11,6)
    fold=.0075*(ridge(spiral)**1.7-.40)*np.exp(-((y-.06)/.085)**2)*(.6+.4*np.sin(a+1.1))+.0060*(ridge(cross_)**1.6-.40)*np.exp(-((y-.22)/.14)**2)+.0014*(noise(P,26,7)-.5)*2+.0030*np.sin(a*3+.7)*np.exp(-((y+.04)/.03)**2)
    r=np.sqrt((P[...,0]/sx)**2+(P[...,2]/sz)**2); s=(r-1)*np.minimum(sx,sz)*.9-fold
    hem=-.040+.004*np.sin(a+.6); sl=np.maximum(s,np.maximum(hem-y,y-.78))
    hemr=np.maximum(np.abs(s-.0004)-.0016,np.abs(y-hem-.010)-.010)-.0004
    g=np.minimum(np.minimum(d,sl),hemr); m=np.where(d<np.minimum(sl,hemr),PALM,PAD); return g,m,np.abs(d-np.minimum(sl,hemr))
def mesh(f,lo,hi,h,tris,ao_n=80,ao_d=.05):
    ax=[np.arange(a,b,h) for a,b in zip(lo,hi)]; G=np.stack(np.meshgrid(*ax,indexing='ij'),-1); D=np.empty(G.shape[:3],'f4')
    for i in range(0,G.shape[0],12): D[i:i+12]=f(G[i:i+12])[0]
    D=nd.gaussian_filter(D,.6); v,t,_,_=marching_cubes(D,0,spacing=(h,)*3); v=v+np.array(lo); t=t[:,::-1] if 0 else t
    m=trimesh.Trimesh(v,t,process=False); parts=m.split(only_watertight=False); keep=[p for p in parts if len(p.faces)>300]; m=trimesh.util.concatenate(keep)
    vv,tt=fast_simplification.simplify(m.vertices.astype('f4'),m.faces.astype('u4'),target_count=tris,agg=4); vv=np.array(vv,float); tt=np.array(tt)
    e=h*.8; n=np.stack([f(vv+V(*(np.eye(3)[k]*e)))[0]-f(vv-V(*(np.eye(3)[k]*e)))[0] for k in range(3)],-1); n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
    fn=np.cross(vv[tt[:,1]]-vv[tt[:,0]],vv[tt[:,2]]-vv[tt[:,0]])
    if (fn*n[tt].mean(1)).sum()<0: tt=tt[:,::-1]
    mt=trimesh.Trimesh(vv,tt,process=False); k=np.arange(ao_n)+.5; z=np.sqrt(1-k/ao_n); ph=k*2.39996; loc=np.c_[np.cos(ph)*np.sqrt(1-z*z),np.sin(ph)*np.sqrt(1-z*z),z]
    up=np.where(np.abs(n[:,1:2])<.9,V(0,1,0),V(1,0,0)); b1=np.cross(up,n); b1/=np.linalg.norm(b1,axis=1,keepdims=True); b2=np.cross(n,b1)
    dirs=(loc[None,:,0:1]*b1[:,None]+loc[None,:,1:2]*b2[:,None]+loc[None,:,2:3]*n[:,None]).reshape(-1,3); org=np.repeat(vv+n*.0012,ao_n,0)
    from trimesh.ray.ray_pyembree import RayMeshIntersector
    loc_,ri,_=RayMeshIntersector(mt).intersects_location(org,dirs,multiple_hits=False); dist=np.full(len(org),9.); dist[ri]=np.linalg.norm(loc_-org[ri],axis=1); ao=np.clip(dist.reshape(-1,ao_n)/ao_d,0,1).mean(1)
    return vv,tt,n,ao,*f(vv)[1:]
def shade(kind,v,ao,mat,gap):
    if kind=='glove':
        C=np.array([hexc('#ece9e0'),hexc('#d9d5ca'),hexc('#c9b791'),hexc('#1f4a38'),hexc('#e6e3da'),hexc('#8f8b80')]); R=np.array([.62,.70,.74,.66,.82,.95])
        c=C[mat].copy(); r=R[mat].copy(); L=mat==LEATHER
        inner=np.hypot(v[:,0],v[:,2]*1.1)<.040; palm=L&inner&(v[:,2]<.075); c[palm]=C[PALM]; r[palm]=.76
        # green piping where the pads are sewn down, then grime from a season's use
        seam=np.exp(-(gap/.0011)**2)*((mat==PAD)|L); c*=1-.42*seam[:,None]
        g=noise(v,38,21)*.6+noise(v,110,22)*.4; dirt=np.clip((g-.44)*2.4,0,1)*(.55*(1-ao)+.16)+.10*np.clip(1-ao*1.3,0,1); c=c*(1-dirt[:,None])+hexc('#8d7a5a')*dirt[:,None]*.9
        bar=(mat==PAD)&(v[:,2]>.0395)&(v[:,2]<.0425)&(v[:,0]>.05); c[bar]=C[TRIM]
    elif kind=='fore':
        S=hexc('#94694c'); c=np.where((mat==BAND)[:,None],hexc('#e9e6dc'),S); r=np.where(mat==BAND,.96,.60)
        sk=mat!=BAND; hair=noise(v*np.array([1,.18,1]),420,34); mott=noise(v,60,31)*.5+noise(v,200,32)*.5; c[sk]*=(1+.26*(mott[sk]-.5)-.16*np.clip(hair[sk]-.55,0,1)*2)[:,None]; red=np.clip(noise(v,24,33)-.45,0,1); c[sk]+=np.c_[red*.03,red*-.015,red*-.02][sk]
        st=(mat==BAND)&(np.abs(v[:,1]-.078)<.0055); c[st]=hexc('#1f4a38')
        pale=np.clip((-v[:,2]-.005)/.03,0,1)*sk; c+=pale[:,None]*np.array([.035,.03,.028])
    else:
        S=hexc('#94694c'); c=np.where((mat==PALM)[:,None],S,hexc('#29483c')); r=np.where(mat==PALM,.55,.86); tr=(mat==PAD)&(np.abs(v[:,1]+.019)<.0022); c[tr]*=.62; kn=noise(v,70,41); c[mat==PAD]*=(1+.14*(kn[mat==PAD]-.5))[:,None]
    c=np.clip(c,0,1)*(.30+.70*np.clip(ao*1.12,0,1))[:,None]**.8
    return np.clip(c,0,1),r
def pack(path,items):
    b=b'KIT1'+struct.pack('<I',len(items))
    for v,t,n,c,r in items:
        lo=v.min(0); sc=(v.max(0)-lo)/65535; b+=struct.pack('<II6f',len(v),len(t),*lo,*sc)
        q=np.round((v-lo)/sc).astype('<u2'); b+=np.c_[q,np.zeros(len(v),'<u2')].astype('<u2').tobytes(); b+=np.c_[np.round(n*127),np.zeros(len(v))].astype('i1').tobytes(); b+=np.c_[np.round(c*255),np.round(r*255)].astype('u1').tobytes(); i=t.astype('<u2').tobytes(); b+=i+b'\0'*(-len(i)%4)
    open(path,'wb').write(b); print(path,len(b))
if __name__=='__main__':
    q=float(sys.argv[2]) if len(sys.argv)>2 else 1.; out=[]
    for kind,f,lo,hi,h,tr in (('glove',glove,(-.066,-.066,-.078),(.096,.074,.162),.00125*q,11000),('fore',forearm,(-.066,-.03,-.06),(.066,.345,.062),.0018,4600),('upper',upper,(-.092,-.075,-.092),(.092,.80,.092),.0022,7600)):
        v,t,n,ao,mat,gap=mesh(f,lo,hi,h,tr); c,r=shade(kind,v,ao,mat,gap); print(kind,len(v),len(t),v.min(0).round(3),v.max(0).round(3)); out.append((v,t,n,c,r))
    pack(sys.argv[1],out)
