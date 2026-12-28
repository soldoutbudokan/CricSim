# Renders three sky panoramas: single-scattering atmosphere plus ray-marched clouds.
# python3 -I sky.py out.png weather W H
import sys,numpy as np
from numba import njit,prange
from PIL import Image
out,kind,W,H=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4])
SUN={'clear':(-22,30,12),'overcast':(-14,30,-10),'evening':(-17,7.5,-30)}[kind];s=np.array(SUN,float);s/=np.linalg.norm(s)
K={'clear':0,'overcast':1,'evening':2}[kind]
@njit(fastmath=True)
def h3(x,y,z):
    n=(x*374761393+y*668265263+z*2147483647+1274126177)&0xffffffff
    n=((n^(n>>13))*1274126177)&0xffffffff
    n=((n^(n>>16))*2246822519)&0xffffffff
    return ((n^(n>>15))&0xffffff)/16777215.
@njit(fastmath=True)
def vn(x,y,z):
    i=np.floor(x);j=np.floor(y);k=np.floor(z);fx=x-i;fy=y-j;fz=z-k;i=int(i);j=int(j);k=int(k)
    fx=fx*fx*fx*(fx*(fx*6-15)+10);fy=fy*fy*fy*(fy*(fy*6-15)+10);fz=fz*fz*fz*(fz*(fz*6-15)+10)
    a=h3(i,j,k)*(1-fx)+h3(i+1,j,k)*fx;b=h3(i,j+1,k)*(1-fx)+h3(i+1,j+1,k)*fx
    c=h3(i,j,k+1)*(1-fx)+h3(i+1,j,k+1)*fx;d=h3(i,j+1,k+1)*(1-fx)+h3(i+1,j+1,k+1)*fx
    return (a*(1-fy)+b*fy)*(1-fz)+(c*(1-fy)+d*fy)*fz
@njit(fastmath=True)
def fbm(x,y,z,o):
    s=0.;a=.5;t=0.
    for i in range(o):
        s+=a*vn(x,y,z);t+=a;a*=.5;x,z=2.03*(x*.8+z*.6)+17.3,2.03*(-x*.6+z*.8)+5.1;y=y*2.03+9.7
    return s/t
@njit(fastmath=True)
def dens(x,y,z,K,det):
    if K==0:
        h=(y-1300.)/1500.
        if h<0 or h>1:return 0.
        c=fbm(x/3100+3.7,1.5,z/3100+8.2,2)*.62+fbm(x/1150+1.7,7.5,z/1150,2)*.38
        c=(c-.55)*4.6
        if c<=-.25:return 0.
        b1=vn(x/310+4.,y/260,z/310+9.);b1=1-abs(2*b1-1);b2=vn(x/135,y/120+3,z/135);b2=1-abs(2*b2-1)
        top=.10+.62*max(0.,min(1.,c))**.75
        e=c+.55*(b1-.55)+.24*(b2-.55)
        if det>2:
            b3=vn(x/58,y/52,z/58);b3=1-abs(2*b3-1);b4=vn(x/27,y/25,z/27);e+=.13*(b3-.5)+.09*(b4-.5)
        e-=max(0.,h/top)**2*1.05+max(0.,1-h*26)*.5
        return min(1.,max(0.,e)*2.6)*.05
    if K==1:
        h=(y-900.)/900.
        if h<0 or h>1:return 0.
        c=fbm(x/2100+3.7,1.5,z/2100+8.2,5)
        c=.42+3.2*(c-.5)
        prof=min(1.,h*6)*min(1.,(1-h)*3)
        d=c*prof-.25*fbm(x/420,y/330,z/420,det)
        return max(0.,d)*.016
    h=(y-3800.)/900.
    if h<0 or h>1:return 0.
    u=x*.86+z*.5;v=-x*.5+z*.86
    c=fbm(u/7800+5.1,1.5,v/3400+2.2,3)*.62+fbm(u/1500,3.5,v/620,3)*.38
    c=(c-.52)*4.
    if c<=0:return 0.
    d=min(1.,c)*4*h*(1-h)-.38*fbm(u/520,y/260,v/260,det)
    return max(0.,d)*.0062
@njit(fastmath=True)
def hg(c,g):return (1-g*g)/(12.566*(1+g*g-2*g*c)**1.5)
SC=(12.5,12.5,17.)[K]
@njit(fastmath=True)
def atmos(dx,dy,dz,s,out,maxd):
    R=6.371e6;br=(5.8e-6,13.5e-6,33.1e-6);bm=11e-6 if K<2 else 9e-6;oz=(.65e-6,1.88e-6,.085e-6)
    b=R*dy;tmax=-b+np.sqrt(b*b+2*R*6e4+3.6e9)
    if maxd>0:tmax=min(tmax,maxd)
    N=24;mu=dx*s[0]+dy*s[1]+dz*s[2];pr=.0597*(1+mu*mu);pm=hg(mu,.76)
    odr=0.;odm=0.;r0=0.;r1=0.;r2=0.;prev=0.
    for i in range(N):
        t=tmax*((i+1)/N)**2;dt=t-prev;tm=(t+prev)*.5;prev=t
        px=dx*tm;py=R+dy*tm;pz=dz*tm;h=np.sqrt(px*px+py*py+pz*pz)-R;hr=np.exp(-h/8000)*dt;hm=np.exp(-h/1200)*dt;odr+=hr;odm+=hm
        b2=px*s[0]+py*s[1]+pz*s[2];rr=h+R;t2=-b2+np.sqrt(max(0.,b2*b2-(rr*rr-(R+6e4)**2)));lr=0.;lm=0.
        for j in range(8):
            q=t2*(j+.5)/8;hh=np.sqrt((px+s[0]*q)**2+(py+s[1]*q)**2+(pz+s[2]*q)**2)-R;lr+=np.exp(-hh/8000)*t2/8;lm+=np.exp(-hh/1200)*t2/8
        for c in range(3):
            tau=br[c]*(odr+lr)+bm*1.1*(odm+lm)+oz[c]*(odr+lr);a=np.exp(-tau)
            ms=.030*np.exp(-tau*.42) # cheap stand-in for higher orders
            v=SC*(a*(br[c]*hr*pr+bm*hm*pm)+ms*(br[c]*hr+bm*hm)*1.0)
            if c==0:r0+=v
            elif c==1:r1+=v
            else:r2+=v
    out[0]=r0;out[1]=r1;out[2]=r2
    return odr,odm
@njit(parallel=True,fastmath=True)
def render(W,H,K,s,sunc,ambt,ambb,seed):
    img=np.zeros((H,W,3))
    lo,hi=(1300.,2800.) if K==0 else ((900.,1800.) if K==1 else (3800.,4700.))
    for j in prange(H):
        el=((H-1-j+.5)/H)**(1/.6)*np.pi/2;bg=np.zeros(3);ap=np.zeros(3)
        for i in range(W):
            az=(i+.5)/W*2*np.pi;dx=np.cos(el)*np.cos(az);dz=np.cos(el)*np.sin(az);dy=np.sin(el)+.004
            atmos(dx,dy,dz,s,bg,0.)
            if K==1:
                g=.42+.32*np.sin(el);bg[0]=g*.98;bg[1]=g;bg[2]=g*1.04
            R=6.371e6;b=R*dy;t0=-b+np.sqrt(b*b+2*R*lo);t1=-b+np.sqrt(b*b+2*R*hi)
            t1=min(t1,t0+16000.);T=1.;c0=0.;c1=0.;c2=0.;mu=dx*s[0]+dy*s[1]+dz*s[2];ph=(.7*hg(mu,.55)+.3*hg(mu,-.2))*12.566
            base=max(22.,min(260.,t0*.0045))*(1.6 if K==1 else 1.);t=t0+base*h3(i,j,seed);dn=0.;dw=1e-6;n=0
            while t<t1 and T>.01 and n<420:
                n+=1;x=dx*t;z=dz*t;y=np.sqrt((R+dy*t)**2+x*x+z*z)-R
                d=dens(x,y,z,K,5)
                if d<=0:t+=base*1.7;continue
                tau=0.;st=35.
                for l in range(6):
                    q=st*(1.9**l);tau+=dens(x+s[0]*q,y+s[1]*q,z+s[2]*q,K,3 if l<3 else 2)*q*.9
                hf=(y-lo)/(hi-lo);sh=np.exp(-tau)*.72+.28*np.exp(-tau*.22);pw=1-.55*np.exp(-d*200.)
                a=1-np.exp(-d*base)
                w=T*a;amb=.45+.55*min(1.,hf*1.8)
                c0+=w*(sunc[0]*sh*ph*pw+ambb[0]*(1-amb)+ambt[0]*amb);c1+=w*(sunc[1]*sh*ph*pw+ambb[1]*(1-amb)+ambt[1]*amb);c2+=w*(sunc[2]*sh*ph*pw+ambb[2]*(1-amb)+ambt[2]*amb)
                dn+=w*t;dw+=w;T*=1-a;t+=base
            if T>.985 and K!=1:
                img[j,i,0]=bg[0]*T+c0;img[j,i,1]=bg[1]*T+c1;img[j,i,2]=bg[2]*T+c2;continue
            dist=dn/dw;fade=np.exp(-max(0.,dist-2500.)/(15000. if K==0 else (5200. if K==1 else 34000.)));A=1-T
            img[j,i,0]=bg[0]*(1-A*fade)+c0*fade;img[j,i,1]=bg[1]*(1-A*fade)+c1*fade;img[j,i,2]=bg[2]*(1-A*fade)+c2*fade
    return img
P={0:((1.75,1.66,1.50),(.52,.62,.78),(.42,.45,.48)),1:((.5,.5,.49),(.86,.89,.93),(.36,.38,.41)),2:((2.0,1.02,.48),(.27,.27,.36),(.50,.32,.26))}[K]
im=render(W,H,K,s,*[np.array(p,float) for p in P],7)
im=im/(1+np.maximum(0,im.max(2,keepdims=True)-.8)*.55)
if K==2:im=im*np.array([1.10,.96,.90])
print(kind,'max',im.max((0,1)),'mean',im.mean((0,1)),'zenith',im[0].mean(0),'horizon',im[-4].mean(0))
np.save(out.replace('.png','.npy'),im.astype('f4'))
v=np.clip(im/1.6,0,1);v=np.where(v<.0031308,v*12.92,1.055*v**(1/2.4)-.055)
rng=np.random.default_rng(1);Image.fromarray(np.clip(v*255+rng.random(v.shape)-.0,0,255).astype('u1')).save(out)
