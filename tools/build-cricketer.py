import os, sys; HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
from mh import *; from meshlib import *
SKIN,SHIRT,TRIM,TROUSER,DARK=[hexc(c) for c in ('#9a6a4c','#29483c','#d9cfa6','#e3dfd2','#1a3229')]
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def build(whites=False):
    global SHIRT
    SHIRT=hexc('#e9e6da') if whites else hexc('#29483c'); CAP=hexc('#27453a')
    V,UV,G=human(height=.15,muscle=.62,weight=.48,extra={'arms/l-upperarm-shoulder-muscle-incr':.15,'arms/r-upperarm-shoulder-muscle-incr':.15})
    names,W=weights(); N={n:i for i,n in enumerate(names)}
    ground=V[:13380,1].min(); V[:,1]-=ground-.022   # 22 mm of sole under the bare foot
    J={k[6:]:joint(V,k) for k in VG if k.startswith('joint-')}
    # ---- fingers curl round a ball: hierarchical skinning about the finger joints
    fing={2:'index',3:'middle',4:'ring',5:'pinky'}; P=V.copy()
    for s,sg in (('l',1),('r',-1)):
        k=lambda f,j: J[f'{s}-finger-{f}-{j}']
        across=k(2,1)-k(5,1); fwd=k(3,1)-J[f'{s}-hand']; pn=np.cross(fwd,across)*sg; pn/=np.linalg.norm(pn) # out of the palm or back
        # palm normal: thumb tip lies on the palm side
        if np.dot(k(1,4)-k(3,1),pn)<0: pn=-pn
        new={}
        for f,nm in fing.items():
            curl=[.42,.62,.40] if f in(2,3) else [.62,.85,.5]; M=np.eye(4)
            for j in range(3):
                d=k(f,j+2)-k(f,j+1); ax=np.cross(d,pn); R=rot(ax,curl[j]); A=np.eye(4); c=k(f,j+1); A[:3,:3]=R; A[:3,3]=c-R@c; M=M@A
                new[f'{nm}_0{j+1}_{s}']=M.copy()
        M=np.eye(4)
        for j,a in enumerate([.18,.28,.42]):
            d=k(1,j+2)-k(1,j+1); ax=np.cross(d,(k(3,2)+pn*.03)-k(1,j+2)); R=rot(ax,a); A=np.eye(4); c=k(1,j+1); A[:3,:3]=R; A[:3,3]=c-R@c; M=M@A; new[f'thumb_0{j+1}_{s}']=M.copy()
        cols=[N[n] for n in new]; rest=1-W[:,cols].sum(1); H=np.c_[V,np.ones(len(V))]; Q=V*rest[:,None]
        for n,M in new.items(): Q+= W[:,N[n]][:,None]*(H@M.T)[:,:3]
        P=np.where((W[:,cols].sum(1)>1e-4)[:,None],Q,P)
        tip=lambda f:(np.r_[k(f,4),1]@new[(fing.get(f,'thumb'))+f'_03_{s}'].T)[:3]
        t1,t2,t3=tip(1),tip(2),tip(3); kn=(np.r_[k(2,2),1]@new[f'index_01_{s}'].T)[:3]
        ball=(t2+t3)/2*.45+t1*.35+kn*.2; J[f'{s}-ball']=ball; J[f'{s}-palm']=pn
        if s=='l': print('tips',np.linalg.norm(t1-t2),np.linalg.norm(t1-t3))
    V=P
    # ---- bones
    BONES=['pelvis','spine','chest','neck','head','clav_l','clav_r','upper_l','upper_r','lower_l','lower_r','hand_l','hand_r','thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r','toe_l','toe_r',
           'sh_l','sh_r','el_l','el_r','hip_l','hip_r','kn_l','kn_r']; B={n:i for i,n in enumerate(BONES)}
    M={'Root':'pelvis','pelvis':'pelvis','spine_01':'spine','spine_02':'chest','spine_03':'chest','neck_01':'neck','head':'head'}
    for s in 'lr':
        M.update({f'clavicle_{s}':f'clav_{s}',f'upperarm_{s}':f'upper_{s}',f'lowerarm_{s}':f'lower_{s}',f'hand_{s}':f'hand_{s}',f'thigh_{s}':f'thigh_{s}',f'calf_{s}':f'calf_{s}',f'foot_{s}':f'foot_{s}',f'ball_{s}':f'toe_{s}'})
        for f in list(fing.values())+['thumb']:
            for j in '123': M[f'{f}_0{j}_{s}']=f'hand_{s}'
    BW=np.zeros((len(V),len(BONES)))
    for n,i in N.items(): BW[:,B[M[n]]]+=W[:,i]
    e2=lambda n:n
    def halves(A):
        for s in 'lr':
            for child,half,par in (('upper','sh',['clav_'+s,'chest','spine']),('lower','el',['upper_'+s]),('thigh','hip',['pelvis','spine']),('calf','kn',['thigh_'+s])):
                c=A[:,B[f'{child}_{s}']].copy(); pi=[B[p] for p in par]; o=A[:,pi].sum(1); tot=c+o; t=np.where(tot>1e-6,c/np.maximum(tot,1e-6),0); h=1-np.abs(2*t-1)
                A[:,B[f'{half}_{s}']]+=h*tot; A[:,B[f'{child}_{s}']]=np.maximum(0,2*t-1)*tot
                A[:,pi]=np.where(o[:,None]>1e-6,A[:,pi]/np.maximum(o,1e-6)[:,None],0)*(np.maximum(0,1-2*t)*tot)[:,None]
        return A
    def armS(P,s): a,b=J[f'{s}-shoulder'],J[f'{s}-elbow']; d=b-a; return (P-a)@d/(d@d)
    side=lambda P:np.where(P[:,0]>0,1,0)
    armw=lambda A:A[:,[B[x+s] for s in 'lr' for x in ('upper_','lower_','hand_')]].sum(1)
    parts=[]; nn=vnoise
    # ---- suit: tights helper, subdivided once
    Q,P,A=compact(quads(G['helper-tights']),V,BW); Q,P,A=catmull(Q,P,A); T=tri(Q); n=vnormals(T,P)
    if (n*(P-P.mean(0)))[:,[0,2]].sum()<0: T=T[:,::-1]; n=-n; print('flip')
    aw=armw(A); sL=np.where(P[:,0]>0,armS(P,'l'),armS(P,'r'))
    hipy=J['l-upper-leg'][1]; kney=J['l-knee'][1]; anky=J['l-ankle'][1]; shy=J['l-shoulder'][1]
    y=P[:,1]
    # trousers
    lx=np.where(P[:,0]>0,1,-1); cx=np.interp(y,[anky,kney,hipy],[J['l-ankle'][0],J['l-knee'][0],J['l-upper-leg'][0]])*lx; cz=np.interp(y,[0,anky,kney,hipy],[J['l-ankle'][2]+.012,J['l-ankle'][2]+.008,J['l-knee'][2]-.016,J['l-upper-leg'][2]-.004])
    d=np.c_[P[:,0]-cx,P[:,2]-cz]; r=np.hypot(*d.T); ph=np.arctan2(d[:,1],d[:,0]*lx)
    want=np.interp(y,[0,anky,anky+.16,kney-.05,kney+.06,hipy-.18,hipy],[.082,.080,.079,.083,.086,.094,.10])
    k=.012; e=r+np.interp(y,[anky,kney,hipy-.1,hipy+.1],[.02,.02,.015,.008]); R=np.maximum(e,want)+k*np.exp(-np.abs(e-want)/k)*.5
    legm=1-ss(hipy-.10,hipy-.02,y)
    # folds: stacked rings above the shoe, diagonal pulls behind the knee and at the crotch
    rid=lambda q,sd:1-2*np.abs(nn(q,sd)); lp=np.c_[ph*1.1*lx+lx*7,y*0,y*0]
    fold=.0075*rid(np.c_[ph*.7+3*lx,y*17+.9*np.sin(ph+.4*lx),y*0],1)*np.exp(-((y-anky-.05)/.10)**2)+.005*rid(np.c_[ph*.8+9*lx,y*12+1.1*np.sin(ph),y*0],11)*np.exp(-((y-kney)/.11)**2)+.0045*rid(np.c_[ph*1.6+5*lx,y*3.2+ph*.8,y*0],2)
    fold+=.005*np.sin(y*44+np.abs(ph)*2.5)*np.exp(-((y-hipy+.13)/.07)**2)
    crease=.004*np.exp(-((ph-np.pi/2)/.10)**2)*ss(anky,anky+.1,y)
    TP=P+n*.010; leg=np.c_[cx+d[:,0]/np.maximum(r,1e-6)*(R+fold+crease),y,cz+d[:,1]/np.maximum(r,1e-6)*(R+fold+crease)]
    TP=TP*(1-legm[:,None])+leg*legm[:,None]; 
    WY=1.075; up=ss(hipy-.13,hipy-.03,y); aa=np.arctan2(P[:,2],P[:,0]); rr2=np.hypot(P[:,0],P[:,2]); rt=np.hypot(TP[:,0],TP[:,2]); bandv=(np.abs(y-(hipy-.05))<.07)&(aw<.2); hull=np.array([np.sort(rt[bandv&(np.abs(np.angle(np.exp(1j*(aa-q))))<.22)])[-4:].mean() for q in np.linspace(-np.pi,np.pi,41)]); hr=np.interp(aa,np.linspace(-np.pi,np.pi,41),np.convolve(np.r_[hull[-3:-1],hull,hull[1:3]],np.ones(5)/5,'same')[2:-2])
    bodyw=np.interp(y,[hipy-.10,hipy-.02,WY],[1,.985,.90]); goal=np.maximum(rt,hr*bodyw)*(1+.0)+.004*(1-2*np.abs(vnoise(np.c_[aa*2.4+40,y*6,aa*0],41)))*(y<WY-.03); f2=up*(1-0*y); TP[:,0]*=1+(goal/np.maximum(rt,1e-6)-1)*f2; TP[:,2]*=1+(goal/np.maximum(rt,1e-6)-1)*f2
    TP[:,0]=np.where(np.abs(P[:,0])<1e-4,0,np.where(TP[:,0]*lx<.004,.004*lx,TP[:,0]))
    hem=anky-.030; cut=anky+.05
    f=np.minimum(np.where(aw>.3,-1,WY-y),y-cut)
    bw=halves(A.copy()); Tt,Pt,At=clip(T,f,TP,bw)
    bm=np.ones(len(Pt),bool); bm[sum(loops(Tt),[])]=False; Pt=smooth(Tt,Pt,2,.4,bm); Pt=smooth(Tt,Pt,14,.5,bm&(Pt[:,1]>hipy-.17)&(Pt[:,1]<hipy-.0)&(np.abs(Pt[:,0])<.10)); sh=1-.03*ss(0,1,vnoise(Pt*20,5))
    for l in loops(Tt):
        L=Pt[l]; c=L.mean(0)
        if c[1]>.4: continue
        lx_=np.sign(c[0]); a=np.arctan2(L[:,2]-c[2],L[:,0]-c[0]); r0=np.hypot(L[:,0]-c[0],L[:,2]-c[2]); rings=[L]
        for t in np.linspace(0,1,8)[1:]:
            low=hem-.012*np.sin(a)*-1-.004; yy=cut+(low-cut)*t; R=r0+(.0845+.012*np.clip(np.sin(a),0,1)*t-r0)*ss(0,1,t)+.0045*np.sin(yy*105+1.6*np.sin(a+lx_))*np.sin(np.pi*min(1,t*1.1))*(.7+.5*np.sin(a)); rings.append(np.c_[c[0]+np.cos(a)*R,yy,c[2]+np.sin(a)*R])
        Tk,Pk=lofted(rings); rad=Pk-c; rad[:,1]=0; Tk=Tk if (vnormals(Tk,Pk)*rad).sum()>0 else Tk[:,::-1]; n0=len(Pt); nL=len(l); mp=np.r_[np.array(l),np.arange(n0,n0+len(Pk)-nL)]
        Tt=np.concatenate([Tt,mp[Tk]]); Pt=np.concatenate([Pt,Pk[nL:]]); At=np.concatenate([At,np.concatenate([At[l]]*7)]); sh=np.r_[sh,np.full(len(Pk)-nL,.985)]
    for l in loops(Tt):
        L=Pt[l]; c=L.mean(0)
        if c[1]<.8: continue
        wl=L; wa=At[l]; o_=lambda k,dy: np.c_[c[0]+(L[:,0]-c[0])*(1+k),L[:,1]+dy,c[2]+(L[:,2]-c[2])*(1+k)]
        for ring,colr,rg in (([o_(.0,-.036),o_(.05,-.035),o_(.045,.001),o_(0,.002),o_(-.05,-.02)],hexc('#20201d'),.6),):
            Tn,Pn=lofted(ring); rad=Pn-c; rad[:,1]=0; Tn=Tn if (vnormals(Tn,Pn)*rad).sum()>0 else Tn[:,::-1]; parts.append(['belt',Part(Tn,Pn,np.concatenate([wa]*len(ring)),colr,rg)])
        front=np.argmax(L[:,2]); q=o_(.06,-.016)[front]; Tb_,Pb_=lofted([np.array([[-.02,-.015,0],[.02,-.015,0],[.02,.015,0],[-.02,.015,0]])*k+q+np.array([0,0,z]) for k,z in ((1,-.004),(1,.002),(.8,.004))],cap1=True); parts.append(['buckle',Part(Tb_,Pb_,np.tile(wa[front],(len(Pb_),1)),hexc('#a59a78'),.35)]); waistL=L
    parts.append(['trousers',Part(Tt,Pt,At,TROUSER*sh[:,None],.88)])
    # shirt: untucked training top, hangs from the chest
    st=ss(.35,.0,aw) if False else 1-ss(.1,.6,aw)
    cz=np.interp(y,[.8,1.05,1.3,1.5],[-.005,.0,.005,-.0]); d=np.c_[P[:,0],P[:,2]-cz]; r=np.hypot(*d.T); ph=np.arctan2(d[:,1],d[:,0])
    band=(np.abs(y-(shy-.17))<.04)&(aw<.2); bp=np.linspace(-np.pi,np.pi,49); rb=np.array([r[band][np.argsort(np.abs(np.angle(np.exp(1j*(ph[band]-q)))))[:6]].mean() for q in bp]); rb=np.convolve(np.r_[rb[-4:-1],rb,rb[1:4]],np.ones(5)/5,'same')[3:-3]
    rc=np.interp(ph,bp,rb); dr=np.interp(y,[.86,.95,1.08,shy-.17,shy-.1],[.99,.985,.965,1.0,0.]); e=r+.011; w2=rc*dr
    hips=np.interp(y,[.90,1.04,1.12,1.24],[.030,.026,.018,0]); e=e+hips
    R=np.maximum(e,w2)+.5*.014*np.exp(-np.abs(e-w2)/.014)
    fold=(.006*nn(np.c_[ph*2.2+y*1.5,y*3.2,ph*0+3],3)+.0045*np.sin(ph*5+y*13+2*nn(P*5,4)))*(1-ss(shy-.12,shy+.02,y))*1.25
    fold+=.004*np.sin(y*60+4*np.abs(np.cos(ph)))*np.exp(-((y-1.06)/.07)**2)
    SP=P+n*.010; tor=np.c_[d[:,0]/np.maximum(r,1e-6)*(R+fold),y,cz+d[:,1]/np.maximum(r,1e-6)*(R+fold)]; m=(st*(1-ss(shy-.10,shy+.0,y)))[:,None]; SP=SP*(1-m)+tor*m
    # sleeves widen into a loose tube
    for s,sg in (('l',1),('r',-1)):
        a,b=J[f'{s}-shoulder'],J[f'{s}-elbow']; ax=(b-a)/np.linalg.norm(b-a); on=(P[:,0]*sg>0); t=armS(P,s); c=a+np.outer(np.linalg.norm(b-a)*t,ax); q=P-c; rr=np.linalg.norm(q,axis=1); w=np.interp(t,[.0,.25,.6,.9],[.0,.066,.070,.072]); R=np.maximum(rr+.010,w)+.003*np.sin(t*24+2*np.arctan2(q[:,2],q[:,1])); m=(on*ss(.08,.32,t)*(aw>.3))[:,None]; SP=SP*(1-m)+(c+q/np.maximum(rr,1e-6)[:,None]*R[:,None])*m
    neck=J['neck']; nd=np.array([0,.93,.36]); nd/=np.linalg.norm(nd); fneck=((neck+np.array([0,-.006,.0]))-P)@nd   # keep below a plane sloping down to the throat
    f=np.minimum(np.minimum(y-1.12,fneck),np.where(aw>.25,.70-sL,1))
    Ts,Ps,As,fn=clip(T,f,SP,bw,fneck[:,None]); bm=np.ones(len(Ps),bool); bm[sum(loops(Ts),[])]=False; Ps=smooth(Ts,Ps,2,.4,bm)
    y2=Ps[:,1]; col=np.tile(SHIRT,(len(Ps),1))
    # below the waist the shirt hangs as one tube clear of the trousers
    l=max((q for q in loops(Ts) if abs(Ps[q][:,1].mean()-1.12)<.02),key=len); L=Ps[l]; nL=len(l); a=np.arctan2(L[:,2],L[:,0]); hipb=(np.abs(y-.93)<.05)&(aw<.2); tr=np.hypot(TP[hipb][:,0],TP[hipb][:,2]); ta=np.arctan2(TP[hipb][:,2],TP[hipb][:,0])
    r0=np.hypot(L[:,0],L[:,2]); wa_=np.arctan2(waistL[:,2],waistL[:,0]); wr=np.hypot(waistL[:,0],waistL[:,2]); o_=np.argsort(wa_); wr=np.interp(a,np.r_[wa_[o_]-2*np.pi,wa_[o_],wa_[o_]+2*np.pi],np.tile(wr[o_],3)); rings=[]; ws=[]; pl=1-2*np.abs(vnoise(np.c_[a*2.6+20,a*0,a*0],31))
    for k,(yy,kk,out) in enumerate([(1.12,0,0),(1.108,.35,.006),(1.096,.65,.013),(1.084,.9,.017),(1.073,1,.012),(1.068,1,.001),(1.06,1,-.012)]):   # bloused over the belt, tucked in
        R=r0+(wr-r0)*kk+out+.005*pl*min(1,k/2)*(out>0); rings.append(np.c_[np.cos(a)*R,np.full(nL,yy)+.004*pl*(k>1)+.004*np.sin(a*3)*(k>1),np.sin(a)*R] if k else L); ws.append(As[l])
    Tk,Pk=lofted(rings); Tk=Tk if (vnormals(Tk,Pk)*np.c_[Pk[:,0],Pk[:,1]*0,Pk[:,2]]).sum()>0 else Tk[:,::-1]
    n0=len(Ps); mp=np.r_[np.array(l),np.arange(n0,n0+len(Pk)-nL)]; Ts=np.concatenate([Ts,mp[Tk]]); Ps=np.concatenate([Ps,Pk[nL:]]); As=np.concatenate([As,np.concatenate(ws)[nL:]]); col=np.tile(SHIRT,(len(Ps),1))
    parts.append(['shirt',Part(Ts,Ps,As,col,.9)])
    # turned hems: every open edge gets a rim folded inward so cloth has thickness
    for nm,(name,pt) in list(enumerate(parts)):
        for l in loops(pt.T):
            L=pt.P[l]; c=L.mean(0)
            if .9<c[1]<1.2 and abs(c[0])<.05 or name in('belt','buckle'): continue
            isneck=name=='shirt' and abs(c[0])<.03 and c[1]>1.3
            nr=vnormals(pt.T,pt.P)[l]
            if isneck:
                up=np.array([0,.95,.28]); m1=L+nr*.002+up*.001; s=[m1, L*.975+c*.025+up*.009, L*.95+c*.05+up*.015, L*.92+c*.08+up*.012, L*.91+c*.09-up*.012]; colr=DARK if not whites else SHIRT*.9
            else:
                inn=L+(c-L)*(.06 if c[1]<1.2 else .13); s=[L,inn]; ref=pt.P.mean(0); 
                axis=np.cross(L-c,np.roll(L,-1,0)-c).sum(0); axis/=np.linalg.norm(axis); axis=np.array([0,1.,0]) if name=='trousers' and c[1]<.4 else np.array([0,-1.,0]) if name=='trousers' else np.array([0,1.,0]) if abs(c[0])<.05 else (lambda v:v/np.linalg.norm(v))(J[('l' if c[0]>0 else 'r')+'-shoulder']-c); s.append(inn+axis*.018); colr=pt.C[l].mean(0)*.8
            s=[np.asarray(x) for x in s]; Tn,Pn=lofted(s); Tn=Tn[:,::-1]
            parts.append([name+'-rim',Part(Tn,Pn,np.concatenate([pt.W[l]]*len(s)),colr,.9)])
    # ---- skin: head, neck, forearms, hands
    Q,P,A,=compact(quads(G['body']),V,BW); uvm=None; T=tri(Q); n=vnormals(T,P)
    if (n*(P-P.mean(0)))[:,[0,2]].sum()<0: T=T[:,::-1]; n=-n; print('flip body')
    aw=armw(A); sL=np.where(P[:,0]>0,armS(P,'l'),armS(P,'r')); f=np.where(aw>.5,sL-.52,np.where(aw>.02,-1,P[:,1]-(neck[1]-.05)))
    bw=halves(A.copy()); Tb,Pb,Ab,hd=clip(T,f,P,bw,(A[:,B['head']]+A[:,B['neck']])[:,None]); hd=hd[:,0]
    print('skin tris',len(Tb)); nb=vnormals(Tb,Pb); C=np.tile(SKIN,(len(Pb),1)); rough=np.full(len(Pb),.52)
    C*=(1+.05*vnoise(Pb*60,8)+.07*vnoise(Pb*14,9))[:,None]
    capline=lambda q:.034-.16*np.clip(.03-q[:,2],0,1)*.62
    eye=(J['l-eye']+J['r-eye'])/2; ex=J['l-eye'][0]; q=Pb-eye; ax=np.abs(q[:,0]); head=hd>.5
    ruddy=np.exp(-((ax-.036)/.022)**2-((q[:,1]+.038)/.025)**2)*(q[:,2]>-.02)+np.exp(-(ax/.014)**2-((q[:,1]+.042)/.016)**2)*(q[:,2]>.01); C*=1+head[:,None]*ruddy[:,None]*np.array([.16,-.05,-.08])
    lips=np.exp(-(ax/.021)**4-((q[:,1]+.072)/.0085)**4)*(q[:,2]>-.0)*head; C=C*(1-lips[:,None]*.6)+hexc('#7d4339')*lips[:,None]*.6; rough-=lips*.1
    brow=np.exp(-((ax-.032)/.017)**4-((q[:,1]-.0185+.12*np.abs(ax-.034))/.0048)**2)*(nb[:,2]>.2)*head; C=C*(1-brow[:,None]*.85)+hexc('#1d1512')*brow[:,None]*.85
    stub=ss(-.045,-.07,q[:,1]) if False else (1-ss(-.075,-.040,q[:,1]))*(q[:,1]>-.135)*(q[:,2]>-.075)*head*(1-lips)*np.clip(1-ss(.0,.012,np.where((ax<.03)&(q[:,1]>-.066),0,0)),0,1); C*=1-.42*stub[:,None]*np.array([.8,1,1])
    # knuckles, elbow, palm
    # hair: short back and sides, cap hides the rest
    top=eye[1]+.052; back=(q[:,2]<-.055); hl=np.where(q[:,2]<-.115,eye[1]-.055-.0*ax,np.interp(q[:,2],[-.115,-.085,-.06,-.03],[eye[1]-.05,eye[1]+.005,eye[1]+.02,eye[1]+.055])); ear=(ax>.077)&(q[:,1]<.022)&(q[:,1]>-.05)&(q[:,2]>-.115)
    hair=ss(-.004,.006,Pb[:,1]-hl)*head*(~ear)*(q[:,2]<.03); C=C*(1-hair[:,None])+hexc('#17110e')*hair[:,None]; rough=rough*(1-hair)+.75*hair; under=ss(.02,.035,q[:,1]-capline(q)); Pb=Pb+nb*(hair*.0045*(1-under)-.004*under*(hd>.5))[:,None]
    parts.append(['skin',Part(Tb,Pb,Ab,C,rough)])
    # ---- eyes
    for s in 'lr':
        Q,P,A=compact(quads(G[f'helper-{s}-eye']),V,BW); T=tri(Q); T=T[:,::-1] if (vnormals(T,P)*(P-P.mean(0))).sum()<0 else T; c=P.mean(0); d=P-c; dd=np.hypot(d[:,0],d[:,1]); C=np.tile(hexc('#d8d2c6'),(len(P),1)); C[(dd<.0075)&(d[:,2]>0)]=hexc('#2a170d'); parts.append(['eye',Part(T,P,A,C,.12)])
    # ---- cap: a crown grown off the scalp, a sweatband and a curved peak
    Q,P,A=compact(quads(G['body']),V,BW); T=tri(Q); n=vnormals(T,P); 
    if (n*(P-P.mean(0)))[:,[0,2]].sum()<0: T=T[:,::-1]; n=-n
    q=P-eye; plane=q[:,1]-capline(q); hdw=A[:,B['head']]; f=np.where(hdw>.5,plane,-1); Tc,Pc,Ac,nc=clip(T,f,P,A,n)
    hc=eye+np.array([0,.045,-.085]); m=Pc[:,1]; 
    # fit an ellipsoid-like dome: radial from the head centre, smoothed, then puffed at the crown
    dv=Pc-hc; rr=np.linalg.norm(dv,axis=1); Pc=smooth(Tc,Pc,12,.5,mask=np.array([i not in set(sum(loops(Tc),[])) for i in range(len(Pc))])); dv=Pc-hc; r1=np.linalg.norm(dv,axis=1); Pc=hc+dv/r1[:,None]*np.maximum(r1,rr*.985)[:,None]; nc=vnormals(Tc,Pc); up=ss(.02,.09,Pc[:,1]-hc[1]); Pc=Pc+nc*(.009+.005*up)[:,None]+np.array([0,.012,0])*up[:,None]
    ang=np.arctan2(Pc[:,0]-hc[0],Pc[:,2]-hc[2]); seam=np.exp(-(np.abs(np.angle(np.exp(1j*6*(ang+np.pi/6))))/6*np.hypot(Pc[:,0]-hc[0],Pc[:,2]-hc[2])/.0022)**2); C=np.tile(CAP*.92,(len(Pc),1))*(1-.35*seam)[:,None]
    parts.append(['cap',Part(Tc,Pc,Ac,C,.9)]); hw=np.zeros(len(BONES)); hw[B['head']]=1
    l=max(loops(Tc),key=len); L=Pc[l]; Tn,Pn=lofted([L,L+(hc-L)*np.array([.08,0,.08]),L+(hc-L)*np.array([.14,0,.14])+np.array([0,.012,0])]); parts.append(['cap-rim',Part(Tn[:,::-1],Pn,hw,DARK,.9)])
    a=np.arctan2(L[:,0]-hc[0],L[:,2]-hc[2]); o=np.argsort(a); th=np.linspace(-1.02,1.02,25); edge=np.c_[np.interp(th,a[o],L[o,0]),np.interp(th,a[o],L[o,1]),np.interp(th,a[o],L[o,2])]
    def peak(o,dy):
        ln=.074*np.sqrt(np.clip(1-(th/1.021)**2,0,1))**.8; w=edge.copy(); w[:,2]+=ln*o*np.cos(th*.45); w[:,0]+=ln*o*np.sin(th)*.30; w[:,1]+= -.018*o*ln/.074-.022*o*(np.abs(th)/1.02)**2*ln/.074+.0025+dy; return w
    rings=[peak(o,.0) for o in (0,.3,.6,.85,1)]+[peak(1,-.004)]+[peak(o,-.0035) for o in (.85,.6,.3,0)]; Tn,Pn=lofted(rings,close=False); C=np.tile(CAP*.8,(len(Pn),1)); C[5*25:]=DARK; parts.append(['peak',Part(Tn,Pn,hw,C,.85)])
    # button
    # ---- shoes: trainers lofted along the foot
    for s,sg in (('l',1),('r',-1)):
        an=J[f'{s}-ankle']; b=J[f'{s}-foot-1']; fd=np.array([b[0]-an[0],0,b[2]-an[2]]); fd/=np.linalg.norm(fd); sd=np.array([fd[2],0,-fd[0]]); o=np.array([an[0],0,an[2]])
        st=[ # z from ankle, centre x (inward +), half width, sole width, top height
         (-.079,0,.018,.020,.060),(-.074,0,.030,.033,.075),(-.055,0,.036,.040,.094),(-.02,0,.038,.042,.105),(.02,.001,.040,.044,.104),(.05,.002,.043,.047,.088),(.09,.004,.047,.051,.071),(.13,.005,.0485,.053,.060),(.16,.006,.045,.049,.053),(.185,.007,.037,.041,.046),(.203,.007,.023,.026,.037),(.209,.007,.010,.012,.030)]
        zz=np.array([x[0] for x in st]); fine=np.linspace(0,1,31); fz=np.interp(fine,np.linspace(0,1,len(st)),zz); cols=[np.interp(fz,zz,[x[i] for x in st]) for i in range(1,5)]
        w=lambda P:(lambda t:(1-t)[:,None]*np.eye(len(BONES))[B[f'foot_{s}']]+t[:,None]*np.eye(len(BONES))[B[f'toe_{s}']])(ss(.10,.14,(P-o)@fd))
        up=[];so=[]; m=20
        for z,cxx,hw_,sw,tp in zip(fz,*cols):
            t=np.linspace(-np.pi/2,1.5*np.pi,m,endpoint=False); c=np.sign(np.cos(t))*np.abs(np.cos(t))**.62; sn=np.sin(t); yb=.020+.006*ss(.13,.21,z); yy=yb+(tp-yb)*(.5+.5*np.sign(sn)*np.abs(sn)**.8); wx=hw_*c*(1-.32*np.clip((yy-yb)/max(tp-yb,1e-6),0,1)**2)
            up.append(o+np.outer(wx-sg*cxx,sd)+np.c_[0*t,yy,0*t]+fd*z)
            sy0=.006*ss(.14,.21,z)+.005*(1-ss(-.08,-.05,z)); h=np.interp(z,[-.08,0,.1,.2],[.030,.027,.023,.024]); yy=sy0+(h-sy0)*(.5+.5*np.sign(sn)*np.abs(sn)**.35); so.append(o+np.outer(sw*np.sign(np.cos(t))*np.abs(np.cos(t))**.4-sg*cxx,sd)+np.c_[0*t,yy,0*t]+fd*z)
        for R_,nm in ((up,'shoe'),(so,'sole')):
            Tn,Pn=lofted(R_,cap0=True,cap1=True)
            if (vnormals(Tn,Pn)*(Pn-Pn.mean(0))).sum()<0: Tn=Tn[:,::-1]
            loc=(Pn-o); zl=loc@fd; xl=loc@sd; yl=Pn[:,1]
            if nm=='shoe':
                C=np.tile(hexc('#e9e9e4'),(len(Pn),1)); mk=(np.abs(xl)>.028)&(np.abs(((zl-.02)*1.0-(yl-.05)*1.3+.0)%.034-.017)<.0055)&(zl>-.01)&(zl<.085)&(yl>.03)&(yl<.085); C[mk]=CAP; C[(zl<-.062)&(yl>.045)]=CAP; tongue=(np.abs(xl+sg*.002)<.016)&(zl>.0)&(zl<.10)&(yl>.055); C[tongue]=hexc('#c9c9c2'); C[(yl>.098)]=hexc('#30332f'); parts.append(['shoe',Part(Tn,Pn,w(Pn),C,.6)])
            else: C=np.tile(hexc('#f0efe9'),(len(Pn),1)); C[yl<.009]=hexc('#6b6f68'); parts.append(['sole',Part(Tn,Pn,w(Pn),C,.55)])
    return parts,J,BONES,B

def simplify(p,frac):
    import fast_simplification as fs
    P=np.round(p.P,6).astype(np.float32); o,f=fs.simplify(P,p.T.astype(np.int32),1-frac)
    d=np.empty(len(o),int)
    for i in range(0,len(o),500): d[i:i+500]=((o[i:i+500,None]-P[None])**2).sum(2).argmin(1)
    return Part(f,o.astype(float),p.W[d],p.C[d],p.R[d])
def ao(P,N,occ,n=160,dist=.6):
    import trimesh
    m=trimesh.Trimesh(*occ,process=False); g=np.random.default_rng(1); out=np.zeros(len(P))
    i=np.arange(n)+.5; ph=np.pi*(1+5**.5)*i; u=1-2*i/n; D=np.c_[np.sqrt(1-u*u)*np.cos(ph),np.sqrt(1-u*u)*np.sin(ph),u]; tot=np.zeros(len(P))
    for d in D:
        c=N@d; on=np.where(c>.05)[0]; 
        o=P[on]+N[on]*.004; loc,ir,_=m.ray.intersects_location(o,np.tile(d,(len(on),1)),multiple_hits=False); h=np.zeros(len(on)); h[ir]=np.clip(1-np.linalg.norm(loc-o[ir],axis=1)/dist,0,1)
        np.add.at(out,on,c[on]*(1-h)); np.add.at(tot,on,c[on])
    return out/np.maximum(tot,1e-6)
def pack(parts,J,BONES,path):
    P=[];N=[];C=[];R=[];W=[];T=[];o=0
    for _,p in parts: P.append(p.P);N.append(vnormals(p.T,p.P));C.append(p.C);R.append(p.R);W.append(p.W);T.append(p.T+o);o+=len(p.P)
    P,N,C,R,W,T=map(np.concatenate,(P,N,C,R,W,T)); a=ao(P,N,(P,T)); C=C*(.35+.65*a)[:,None]
    k=np.argsort(-W,1)[:,:4]; w=np.take_along_axis(W,k,1); w/=np.maximum(w.sum(1,keepdims=True),1e-9); wi=np.round(w*255).astype(int); wi[:,0]+=255-wi.sum(1)
    lo,hi=P.min(0),P.max(0); q=np.round((P-lo)/(hi-lo)*65535).astype('<u2'); srgb=lambda c:np.where(c<=.0031308,c*12.92,1.055*np.maximum(c,1e-9)**(1/2.4)-.055)
    col=np.c_[np.round(np.clip(srgb(np.clip(C,0,1)),0,1)*255),np.round(np.clip(R,0,1)*255)].astype('u1')
    keep=['pelvis','spine-2','spine-1','neck','head','l-shoulder','l-elbow','l-hand','l-upper-leg','l-knee','l-ankle','l-foot-1','l-ball','l-clavicle','r-shoulder','r-elbow','r-hand','r-upper-leg','r-knee','r-ankle','r-foot-1','r-ball','r-clavicle']
    head=dict(vertices=len(P),triangles=len(T),min=lo.round(5).tolist(),max=hi.round(5).tolist(),bones=BONES,joints={k:J[k].round(4).tolist() for k in keep})
    h=json.dumps(head,separators=(',',':')).encode(); h+=b' '*(-(len(h)+4)%8); 
    body=b''.join([np.c_[q,np.zeros(len(q),'<u2')].astype('<u2').tobytes(),np.c_[np.round(N*127),np.zeros(len(N))].astype('i1').tobytes(),col.tobytes(),k.astype('u1').tobytes(),wi.astype('u1').tobytes(),T.astype('<u2' if len(P)<65536 else '<u4').tobytes()])
    open(path,'wb').write(len(h).to_bytes(4,'little')+h+body); print(path,len(P),len(T),len(h)+len(body))
    return P,T,C
if __name__=='__main__':
    parts,J,BONES,B=build()
    F={'trousers':.38,'shirt':.40,'skin':.34,'shoe':.45,'sole':.3}; L1={'trousers':.16,'shirt':.17,'skin':.10,'shoe':.22,'sole':.14,'cap':.5,'peak':.3}
    hi=[(n,simplify(p,F[n]) if n in F else p) for n,p in parts]
    parts,J,BONES,B=build(True)
    lo=[(n,simplify(p,L1[n]) if n in L1 else p) for n,p in parts if not n.endswith('-rim') and n!='eye' or n=='shirt-rim']
    out=os.path.join(HERE,'..','dist','assets','')
    P,T,C=pack(hi,J,BONES,out+'cricketer.bin'); pack(lo,J,BONES,out+'cricketer_far.bin')
