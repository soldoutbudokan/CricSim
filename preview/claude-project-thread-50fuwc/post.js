// Image finish for the Balanced and High settings: the scene is drawn once into a multisampled
// half-float target, then contact shade from the depth buffer, a restrained bloom, tone mapping, a mild
// grade and dither are applied in one last pass. Eco never comes here and draws straight to the page.
import * as THREE from './vendor/three.module.js?v=fcda2741bc28035c';

const VERTEX = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const value = v => ({ value: v });

export function createPost(renderer) {
  const triangle = new THREE.BufferGeometry(); // one oversized triangle covers the screen without a diagonal seam
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); triangle.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(triangle, null), stage = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; stage.add(quad);
  const half = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  let main = null, shade = null, shadeBlur = null, graded = null, blooms = [], width = 0, height = 0, samples = -1; const size = new THREE.Vector2();

  const shadeMaterial = pass(`uniform sampler2D tDepth;uniform vec2 uPixel;uniform vec4 uProjection;uniform vec2 uClip;varying vec2 vUv;
float depthAt(vec2 uv){float z=texture2D(tDepth,uv).r*2.-1.;return 2.*uClip.x*uClip.y/(uClip.y+uClip.x-z*(uClip.y-uClip.x));}
vec3 at(vec2 uv){float d=depthAt(uv);return vec3((uv*2.-1.)*uProjection.xy*d,-d);}
void main(){vec3 p=at(vUv);if(-p.z>70.){gl_FragColor=vec4(1.);return;}
vec3 r=at(vUv+vec2(uPixel.x,0.)),l=at(vUv-vec2(uPixel.x,0.)),t=at(vUv+vec2(0.,uPixel.y)),b=at(vUv-vec2(0.,uPixel.y));
vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l,dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b;vec3 n=normalize(cross(dx,dy));
float radius=min(.55,.10+.10*-p.z),reach=clamp(radius/(-p.z*uProjection.y)*.5,uPixel.y*3.,.12);
vec2 cell=mod(gl_FragCoord.xy,4.);float turn=fract(52.9829189*fract(dot(floor(cell),vec2(.06711056,.00583715))))*6.2831853;float jitter=fract(dot(cell,vec2(.754877,.569840)));
float hidden=0.;for(int i=0;i<10;i++){float k=(float(i)+jitter+.2)/10.;float a=turn+float(i)*2.3999632;vec2 o=vec2(cos(a)*uProjection.y/uProjection.x,sin(a))*reach*k;
vec3 v=at(vUv+o)-p;float d2=dot(v,v);hidden+=max(dot(v,n)-.012*-p.z*.12-.004,0.)/(sqrt(d2)+.0001)*smoothstep(radius*radius*2.2,0.,d2);}
float fade=smoothstep(70.,40.,-p.z);gl_FragColor=vec4(vec3(clamp(1.-hidden/10.*2.1*fade,0.,1.)),1.);}`,
  { tDepth: value(null), uPixel: value(new THREE.Vector2()), uProjection: value(new THREE.Vector4()), uClip: value(new THREE.Vector2()) });
  const blurMaterial = pass(`uniform sampler2D tShade,tDepth;uniform vec2 uPixel,uClip;varying vec2 vUv;
float depthAt(vec2 uv){float z=texture2D(tDepth,uv).r*2.-1.;return 2.*uClip.x*uClip.y/(uClip.y+uClip.x-z*(uClip.y-uClip.x));}
void main(){float d=depthAt(vUv),s=0.,w=0.;for(int i=0;i<4;i++)for(int j=0;j<4;j++){vec2 o=vUv+(vec2(float(i),float(j))-1.5)*uPixel;float k=max(.0005,1.-abs(depthAt(o)-d)/(.03*d+.02));s+=texture2D(tShade,o).r*k;w+=k;}gl_FragColor=vec4(vec3(s/w),1.);}`,
  { tShade: value(null), tDepth: value(null), uPixel: value(new THREE.Vector2()), uClip: value(new THREE.Vector2()) });
  const downMaterial = pass(`uniform sampler2D tMap;uniform vec2 uPixel;uniform float uFirst;varying vec2 vUv;
vec3 tap(vec2 o){vec3 c=min(texture2D(tMap,vUv+o*uPixel).rgb,vec3(24.));if(uFirst>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.85,2.2,l)/(1.+l*.12);}return c;}
void main(){gl_FragColor=vec4(tap(vec2(0.))*.25+(tap(vec2(-1.,-1.))+tap(vec2(1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,1.)))*.1875,1.);}`,
  { tMap: value(null), uPixel: value(new THREE.Vector2()), uFirst: value(0) });
  const upMaterial = pass(`uniform sampler2D tMap;uniform vec2 uPixel;varying vec2 vUv;
void main(){vec3 c=vec3(0.);for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)c+=texture2D(tMap,vUv+vec2(float(i),float(j))*uPixel).rgb*(2.-abs(float(i)))*(2.-abs(float(j)));gl_FragColor=vec4(c/16.,1.);}`,
  { tMap: value(null), uPixel: value(new THREE.Vector2()) }, { blending: THREE.AdditiveBlending, transparent: true });
  const finalMaterial = pass(`uniform sampler2D tMap,tShade,tBloom;uniform float uShade,uBloom,uExposure;varying vec2 vUv;
vec3 neutral(vec3 c){c*=uExposure;float x=min(c.r,min(c.g,c.b)),o=x<.08?x-6.25*x*x:.04;c-=o;float p=max(c.r,max(c.g,c.b));if(p<.76)return c;float d=.24,q=1.-d*d/(p+d-.76);c*=q/p;return mix(c,vec3(q),1.-1./(.15*(p-q)+1.));}
void main(){vec3 c=texture2D(tMap,vUv).rgb;
c*=mix(vec3(1.),pow(vec3(texture2D(tShade,vUv).r),vec3(.95,1.,1.04)),uShade);
c+=texture2D(tBloom,vUv).rgb*uBloom;
vec2 q=vUv-.5;c*=1.-dot(q,q)*.12;
c=clamp(neutral(c),0.,1.);vec3 g=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(vec3(.0031308),c));float l=dot(g,vec3(.2126,.7152,.0722));g=mix(vec3(l),g,.96);g=mix(g,g*g*(3.-2.*g),.16);g+=(vec3(.012,.006,-.008))*smoothstep(.35,1.,l)-vec3(.004,.0,-.006)*smoothstep(.4,0.,l);
float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));gl_FragColor=vec4(g+(n-.5)/255.,1.);}`,
  { tMap: value(null), tShade: value(null), tBloom: value(null), uShade: value(1), uBloom: value(.13), uExposure: value(1) });
  // Multisampling is resolved before tone mapping, so bright rails against dark glass still step. This
  // evens out what is left along edges and leaves flat detail alone.
  const edgeMaterial = pass(`uniform sampler2D tMap;uniform vec2 uPixel;varying vec2 vUv;
float l(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){vec3 m=texture2D(tMap,vUv).rgb;float c=l(m),nw=l(texture2D(tMap,vUv+vec2(-1.,1.)*uPixel).rgb),ne=l(texture2D(tMap,vUv+uPixel).rgb),sw=l(texture2D(tMap,vUv-uPixel).rgb),se=l(texture2D(tMap,vUv+vec2(1.,-1.)*uPixel).rgb);
float lo=min(c,min(min(nw,ne),min(sw,se))),hi=max(c,max(max(nw,ne),max(sw,se)));if(hi-lo<max(.06,hi*.14)){gl_FragColor=vec4(m,1.);return;}
vec2 d=vec2((sw+se)-(nw+ne),(nw+sw)-(ne+se));float k=max((nw+ne+sw+se)*.03125,.0078);d=clamp(d/(min(abs(d.x),abs(d.y))+k),-6.,6.)*uPixel;
vec3 a=.5*(texture2D(tMap,vUv-d/6.).rgb+texture2D(tMap,vUv+d/6.).rgb),b=a*.5+.25*(texture2D(tMap,vUv-d*.5).rgb+texture2D(tMap,vUv+d*.5).rgb);float q=l(b);gl_FragColor=vec4(q<lo||q>hi?a:b,1.);}`,
  { tMap: value(null), uPixel: value(new THREE.Vector2()) });

  function draw(material, target) { quad.material = material; renderer.setRenderTarget(target); renderer.render(stage, eye); }
  function release() { for (const t of [main, shade, shadeBlur, graded, ...blooms]) { t?.depthTexture?.dispose(); t?.dispose(); } main = shade = shadeBlur = graded = null; blooms = []; width = height = 0; }
  function resize(wantedSamples) {
    renderer.getDrawingBufferSize(size); if (main && size.x === width && size.y === height && samples === wantedSamples) return;
    release(); width = size.x; height = size.y; samples = wantedSamples;
    main = new THREE.WebGLRenderTarget(width, height, { ...half, depthBuffer: true, samples, depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType) });
    const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1); shade = new THREE.WebGLRenderTarget(w, h, { ...half, type: THREE.UnsignedByteType }); shadeBlur = shade.clone(); graded = new THREE.WebGLRenderTarget(width, height, { ...half, type: THREE.UnsignedByteType });
    for (let i = 0; i < 5; i++) blooms.push(new THREE.WebGLRenderTarget(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1)), half));
  }
  // frame: the title screen's viewport in drawing-buffer pixels from the bottom left, or null for the whole canvas.
  function render(scene, camera, frame, multisample) {
    resize(multisample); const autoClear = renderer.autoClear;
    if (frame) { main.viewport.set(frame.x, frame.y, frame.width, frame.height); main.scissor.copy(main.viewport); main.scissorTest = true; } else { main.viewport.set(0, 0, width, height); main.scissorTest = false; }
    renderer.setRenderTarget(main); renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = false;
    const e = camera.projectionMatrix.elements, clip = [camera.near, camera.far];
    if (!frame) {
      shadeMaterial.uniforms.tDepth.value = blurMaterial.uniforms.tDepth.value = main.depthTexture; shadeMaterial.uniforms.uPixel.value.set(1 / shade.width, 1 / shade.height); blurMaterial.uniforms.uPixel.value.set(1 / shade.width, 1 / shade.height);
      shadeMaterial.uniforms.uProjection.value.set(1 / e[0], 1 / e[5], 0, 0); shadeMaterial.uniforms.uClip.value.set(...clip); blurMaterial.uniforms.uClip.value.set(...clip); blurMaterial.uniforms.tShade.value = shade.texture;
      draw(shadeMaterial, shade); draw(blurMaterial, shadeBlur);
    }
    let source = main;
    blooms.forEach((target, i) => { downMaterial.uniforms.tMap.value = source.texture; downMaterial.uniforms.uPixel.value.set(1 / source.width, 1 / source.height); downMaterial.uniforms.uFirst.value = i ? 0 : 1; draw(downMaterial, target); source = target; });
    renderer.autoClear = false;
    for (let i = blooms.length - 1; i > 0; i--) { upMaterial.uniforms.tMap.value = blooms[i].texture; upMaterial.uniforms.uPixel.value.set(1 / blooms[i].width, 1 / blooms[i].height); draw(upMaterial, blooms[i - 1]); }
    renderer.autoClear = autoClear;
    const u = finalMaterial.uniforms; u.tMap.value = main.texture; u.tShade.value = shadeBlur.texture; u.tBloom.value = blooms[0].texture; u.uShade.value = frame ? 0 : .85;
    u.uExposure.value = renderer.toneMappingExposure; draw(finalMaterial, graded);
    edgeMaterial.uniforms.tMap.value = graded.texture; edgeMaterial.uniforms.uPixel.value.set(1 / width, 1 / height); draw(edgeMaterial, null); renderer.shadowMap.autoUpdate = true;
  }
  return { render, release };
}
