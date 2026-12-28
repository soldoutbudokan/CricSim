import numpy as np
from PIL import Image
from numba import njit, prange
rg=np.random.default_rng(5)
def up(a,h,w):
    im=Image.fromarray(a.astype(np.float32),mode='F'); return np.asarray(im.resize((w,h),Image.BICUBIC))
def fbm(h,w,ch,cw,oct=6,gain=.55):
    r=np.zeros((h,w),np.float32);a=1;t=0
    for i in range(oct):
        if ch*2**i>h*2: break
        r+=a*up(rg.random((min(h,int(ch*2**i))+3,min(w,int(cw*2**i))+3)),h,w);t+=a;a*=gain
    return r/t
def tfbm(n,c,oct,gain=.55):  # tileable
    r=np.zeros((n,n));a=1;t=0
    for i in range(oct):
        k=c*2**i; g=rg.random((k,k)); x=np.arange(n)*k/n; i0=x.astype(int);f=x-i0;f=f*f*(3-2*f);i1=(i0+1)%k
        A=g[i0][:,i0];B=g[i0][:,i1];C=g[i1][:,i0];D=g[i1][:,i1];r+=a*((A*(1-f)+B*f)*(1-f)[:,None]+(C*(1-f)+D*f)*f[:,None]);t+=a;a*=gain
    return r/t
W,H=512,4096
X,Z=np.meshgrid((np.arange(W)+.5)/W*3.4-1.7,(np.arange(H)+.5)/H*24.6-21.3)
def g(cx,cz,rx,rz,rot=0):
    c,s=np.cos(rot),np.sin(rot);dx,dz=X-cx,Z-cz;return np.exp(-((dx*c+dz*s)/rx)**2-((-dx*s+dz*c)/rz)**2)
def stamp(A,cx,cz,rx,rz,rot,amp,hard=1.):
    r=max(rx,rz)*3; j0=max(0,int((cz-r+21.3)/24.6*H));j1=min(H,int((cz+r+21.3)/24.6*H)+1);i0=max(0,int((cx-r+1.7)/3.4*W));i1=min(W,int((cx+r+1.7)/3.4*W)+1)
    if j1<=j0 or i1<=i0: return
    x,z=X[j0:j1,i0:i1]-cx,Z[j0:j1,i0:i1]-cz;c,s=np.cos(rot),np.sin(rot);d=((x*c+z*s)/rx)**2+((-x*s+z*c)/rz)**2
    A[j0:j1,i0:i1]=np.maximum(A[j0:j1,i0:i1],amp*np.clip(np.exp(-d**hard)*1.15,0,1))
n1=fbm(H,W,24,4);n2=fbm(H,W,160,24,5);n3=fbm(H,W,60,2,5)
# wear: bare, scuffed soil
wear=.55*g(-.12,.25,.55,.75)+.35*g(.25,-.2,.5,.7)
for side in(-1,1): wear+=.60*g(side*.47,-17.75,.24,.40)+.40*g(side*.45,-19.15,.25,.45)+.30*g(side*.72,-15.6,.26,1.7,side*.10)+.22*g(side*.3,-18.4,.35,.8)
wear=wear*(.45+1.1*n2)
scuff=np.zeros((H,W),np.float32)
for i in range(130):  # sprig drags and scrapes at both ends
    if rg.random()<.5: cx,cz=rg.normal(-.08,.36),rg.normal(.25,.5)
    else: s=rg.choice([-1,1]);cx,cz=s*rg.normal(.47,.2),rg.choice([-17.7,-19.1,-16.2],p=[.5,.25,.25])+rg.normal(0,.35)
    stamp(scuff,cx,cz,.010+rg.random()*.022,.05+rg.random()*.09,rg.normal(0,.7),.35+rg.random()*.5,1.4)
wear=np.clip(wear+scuff*(.5+n2),0,1)
# ball marks: small bruises, densest on a good length
ball=np.zeros((H,W),np.float32)
for i in range(230):
    cz=rg.normal(-4.6,1.5) if rg.random()<.7 else rg.uniform(-12,-1);cx=rg.normal(.12,.34);stamp(ball,cx,cz,.016+rg.random()*.010,.022+rg.random()*.03,rg.normal(0,.15),.25+rg.random()*.6,2)
tone=.5+.55*(n1-.5)+.55*(n3-.5); 
for x0 in(-1.05,-.35,.35,1.05): tone+=.045*np.cos((X-x0)/.35*np.pi)*(.6+.8*n1)
tone=tone-.34*ball*(.6+.8*n2)-.12*g(0,-4.8,.7,2.4)
green=np.clip((np.abs(X)-1.12)/.42,0,1)**1.5*.8+np.clip((n1-.50)*2.2,0,.55)*np.clip(1.25-wear*2,0,1)+.12
green=np.clip(green*(1-.85*wear)*(.55+.9*n2),0,1)
Image.fromarray((np.clip(np.stack([wear,green,tone],2),0,1)*255).astype('u1')).save('mask.png')
@njit(parallel=True)
def vor(n,px,py,wx,wy):
    o=np.empty((n,n))
    for j in prange(n):
        for i in range(n):
            x=(i/n+wx[j,i])%1;y=(j/n+wy[j,i])%1;a=9.;b=9.;ax=ay=bx=by=0.
            for k in range(len(px)):
                dx=px[k]-x;dy=py[k]-y;dx-=np.round(dx);dy-=np.round(dy);d=dx*dx+dy*dy
                if d<a: b=a;bx=ax;by=ay;a=d;ax=dx;ay=dy
                elif d<b: b=d;bx=dx;by=dy
            ex=bx-ax;ey=by-ay;l=np.sqrt(ex*ex+ey*ey)+1e-9;o[j,i]=((ax+bx)*ex+(ay+by)*ey)*.5/l
    return o
n=1024
wx=(tfbm(n,8,5)-.5)*.05;wy=(tfbm(n,8,5)-.5)*.05
p=rg.random((90,2));q=rg.random((420,2));d1=vor(n,p[:,0],p[:,1],wx,wy);d2=vor(n,q[:,0],q[:,1],wx*.7,wy*.7);v=tfbm(n,6,4)
c1=np.exp(-(d1/(.0007+.0016*np.clip(v*2-.7,0,1)))**2);c2=np.exp(-(d2/.0007)**2)*np.clip((v-.45)*4,0,1)*.6
Image.fromarray((np.clip(np.maximum(c1*np.clip((v-.3)*4,0,1),c2),0,1)*255).astype('u1')).save('crack.png')
m=np.stack([tfbm(512,4,7),tfbm(512,4,7),tfbm(512,10,6)],2);m=(m-m.mean((0,1)))/m.std((0,1))*.17+.5
Image.fromarray((np.clip(m,0,1)*255).astype('u1')).save('macro.png')
