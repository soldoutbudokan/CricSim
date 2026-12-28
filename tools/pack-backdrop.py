import numpy as np,os
from PIL import Image
from scipy import ndimage as nd
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','dist','assets','');T=512
col=np.zeros((2*T,4*T,3),'u1');lit=col.copy();mask=np.zeros((4*T,4*T),'u1')
for i in range(8):
    y,x=(i//4)*T,(i%4)*T;f=lambda s,m:Image.open(f'tree{i}_{s}.png').convert(m)
    c=np.asarray(f('c','RGBA'))/255.;a=c[...,3];l=np.asarray(f('l','RGB'))/255.;s=np.asarray(f('s','L'))/255.
    a[:2]=a[-2:]=0;a[:,:2]=a[:,-2:]=0
    lin=c[...,:3]**2.2;g=lin.mean(2,keepdims=True);lin=g+(lin-g)*.80
    def down(v):
        w=a[...,None] if v.ndim==3 else a;v=v*w
        r=v.reshape(256,3,256,3,-1).mean((1,3)) if 0 else None
        return None
    def area(v):
        v=v if v.ndim==3 else v[...,None]
        return np.stack([np.asarray(Image.fromarray(v[...,k].astype('f4')).resize((T,T),Image.BOX)) for k in range(v.shape[2])],-1)
    A=area(a)[...,0];w=np.maximum(A,1e-4)[...,None]
    C=area(lin*a[...,None])/w;L=area(l*a[...,None])/w;S=area(s*a)/w
    idx=nd.distance_transform_edt(A<.25,return_distances=False,return_indices=True)
    C,L,S=[v[idx[0],idx[1]] for v in (C,L,S)]
    B=np.stack([nd.gaussian_filter(C[...,k],6) for k in range(3)],-1);far=(A<.02)[...,None];C=np.where(far,B,C)
    col[y:y+T,x:x+T]=np.clip(C,0,1)**(1/2.2)*255;lit[y:y+T,x:x+T]=np.clip(L,0,1)*255;mask[y:y+T,x:x+T]=np.clip(A,0,1)*255;mask[2*T+y:2*T+y+T,x:x+T]=np.clip(S[...,0],0,1)*255
Image.fromarray(col).save(D+'trees_colour.webp',quality=80,method=6);Image.fromarray(lit).save(D+'trees_light.webp',quality=72,method=6);Image.fromarray(mask).convert('RGB').save(D+'trees_mask.webp',quality=82,method=6)
for k in ('clear','overcast','evening'):Image.open(f'sky_{k}.png').convert('RGB').save(D+f'sky_{k}.webp',quality=86,method=6)
