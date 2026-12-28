// Sky, trees and everything past the boundary. The trees are leaf-by-leaf models rendered offline to
// an atlas that keeps colour, coverage and light apart: how much sun reaches each part from three
// directions, and how much open sky. The shader relights them for the weather, so one set of trees is
// lit from the left at noon and glows from behind in the evening.
import * as THREE from './vendor/three.module.js?v=fcda2741bc28035c';
import { random } from './physics.js?v=fcda2741bc28035c';

export const BACKDROP_MAPS = ['trees_colour', 'trees_light', 'trees_mask', 'sky_clear', 'sky_overcast', 'sky_evening'].map(name => `./assets/${name}.webp`);

// Atlas cell per species: height of the frame in metres and how far below the ground its lower edge sits.
const SPECIES = {
  oak: { cell: 0, frame: 17.4, sink: 1.2 }, lime: { cell: 1, frame: 19.72, sink: 1.36 }, maple: { cell: 2, frame: 15.08, sink: 1.04 }, poplar: { cell: 3, frame: 22.04, sink: 1.52 },
  spruce: { cell: 4, frame: 19.72, sink: 1.36 }, birch: { cell: 5, frame: 13.92, sink: .96 }, shrub: { cell: 6, frame: 6.6, sink: .33 }, ash: { cell: 7, frame: 16.24, sink: 1.12 },
};
// Sun, sky and haze as the trees see them, in the same units as the sky panorama.
const LIGHT = {
  clear: { sun: [3.5, 3.2, 2.65], sky: [.70, .82, .96], haze: [.50, .60, .67], reach: .0017, disc: 0, sky0: 1 },
  overcast: { sun: [.55, .55, .53], sky: [1.55, 1.6, 1.62], haze: [.66, .68, .70], reach: .0036, disc: 0, sky0: 1.5 },
  evening: { sun: [3.3, 1.75, .80], sky: [.42, .43, .56], haze: [.80, .60, .42], reach: .0036, disc: 1, sky0: .9 },
};

export function createBackdrop(maps, { anisotropy, time }) {
  const [colour, light, mask, clear, overcast, evening] = maps, skies = { clear, overcast, evening };
  for (const t of [colour, light, mask]) { t.anisotropy = Math.min(4, anisotropy); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
  colour.colorSpace = THREE.SRGBColorSpace;
  for (const t of [clear, overcast, evening]) { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  const sunDirection = { value: new THREE.Vector3(0, 1, 0) }, haze = { value: new THREE.Color() };

  const skyUniforms = { uSky: { value: clear }, uSun: sunDirection, uHaze: haze, uGain: { value: 1 }, uDisc: { value: 0 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
    uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir;void main(){vDir=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0);gl_Position=p.xyww;}',
    fragmentShader: `uniform sampler2D uSky;uniform vec3 uSun,uHaze;uniform float uGain,uDisc;varying vec3 vDir;
float skyHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float skyNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(skyHash(i),skyHash(i+vec2(1,0)),f.x),mix(skyHash(i+vec2(0,1)),skyHash(i+vec2(1,1)),f.x),f.y);}
float billow(vec2 p){float a=.5,o=0.;for(int k=0;k<4;k++){o+=a*abs(skyNoise(p)*2.-1.);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.55;}return o;}
void main(){vec3 d=normalize(vDir);float el=max(asin(clamp(d.y,-1.,1.)),0.)/1.5707963;float u=atan(d.z,d.x)/6.2831853;
// The panorama is soft when the camera looks up at a high ball: finer billows roughen the cloud edges and fold their undersides.
vec2 roof=normalize(vDir).xz/(max(normalize(vDir).y,0.)+.22);float b1=billow(roof*9.),b2=billow(roof*9.+41.7),near=smoothstep(.04,.30,el);
vec2 at=vec2(u,max(pow(el,.6),.004))+(vec2(b1,b2)-.36)*vec2(.0075,.017)*near;
vec3 c=texture2D(uSky,at).rgb;float cloud=smoothstep(.45,.85,min(c.r,c.g)/max(c.b,.01));
c*=(1.+(.36-b1)*.42*cloud*near)*1.6*uGain;
float m=max(dot(d,uSun),0.);c+=uDisc*(vec3(46.,30.,14.)*smoothstep(.99990,.99997,m)+vec3(3.4,1.9,.8)*pow(m,2600.)+vec3(1.1,.62,.26)*pow(m,260.)+vec3(.34,.18,.07)*pow(m,34.));
c=mix(c,uHaze,smoothstep(.0,-.02,d.y));gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  }));
  sky.name = 'Sky'; sky.frustumCulled = false; sky.renderOrder = -10;

  // Planting: a mixed belt behind the ground, taller specimens around the pavilion, shrubs at their feet, and
  // a hazy ridge beyond. Everything faces the crease, which is where the player always stands.
  const rng = random(90210), plants = [], shadows = [];
  const plant = (kind, angle, radius, scale, { occ = 0, tone = 1, shade = true } = {}) => {
    const s = SPECIES[kind], x = Math.sin(angle) * radius, z = -8 - Math.cos(angle) * radius;
    plants.push({ s, x, z, size: s.frame * scale, y: -s.sink * scale, flip: rng() < .5 ? -1 : 1, occ, tone, warm: (rng() - .5) * .16, order: Math.hypot(x, z) });
    if (shade) shadows.push({ x, z, r: s.frame * scale * (kind === 'poplar' || kind === 'spruce' ? .13 : .30) });
  };
  const pick = list => list[Math.floor(rng() * list.length)];
  for (let i = 0; i < 90; i++) plant(pick(['oak', 'lime', 'ash', 'maple', 'oak', 'spruce']), (i + rng() * .8) / 90 * Math.PI * 2, 190 + rng() * 26, 1.15 + rng() * .5, { occ: .5, tone: .9, shade: false });
  for (let i = 0; i < 80; i++) plant('shrub', (i + rng() * .7) / 80 * Math.PI * 2, 172 + rng() * 6, 1.9 + rng() * .8, { occ: .3, tone: .86, shade: false });
  for (let i = 0; i < 92; i++) plant(pick(['oak', 'ash', 'lime', 'maple', 'ash', 'oak', 'birch', 'spruce']), (i + rng() * 2.6) / 92 * Math.PI * 2, 88 + rng() * 34, .66 + rng() * rng() * .72, { occ: .4, tone: .86 + rng() * .22 });
  for (let i = 0; i < 120; i++) plant('shrub', (i + rng() * 2.4) / 120 * Math.PI * 2, 82 + rng() * 22, .5 + rng() * rng() * 1.1, { occ: .15, tone: .78 + rng() * .25 });
  for (const [kind, deg, radius, scale] of [['oak', -41, 63, 1.06], ['birch', -30, 58, .92], ['ash', -19, 70, .98], ['maple', 8, 72, .86], ['lime', 17, 66, .95], ['oak', 47, 64, 1.0], ['birch', 56, 57, .95], ['ash', 22.6, 84, .90], ['birch', 26.4, 78, .98], ['oak', 31.5, 88, .94], ['spruce', -52, 66, .92], ['ash', -63, 60, 1.05], ['lime', 68, 62, 1.0], ['maple', -78, 60, 1.0], ['oak', 82, 62, .98]])
    plant(kind, deg * Math.PI / 180, radius, scale);
  plants.sort((a, b) => b.order - a.order);

  const quad = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index; geometry.setAttribute('position', quad.attributes.position); geometry.setAttribute('uv', quad.attributes.uv);
  const place = new Float32Array(plants.length * 4), cell = new Float32Array(plants.length * 4), look = new Float32Array(plants.length * 2);
  plants.forEach((p, i) => { place.set([p.x, p.y, p.z, p.size], i * 4); cell.set([p.s.cell % 4, Math.floor(p.s.cell / 4), p.flip, p.occ], i * 4); look.set([p.tone, p.warm], i * 2); });
  geometry.setAttribute('aPlace', new THREE.InstancedBufferAttribute(place, 4)); geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 4)); geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 2));
  geometry.instanceCount = plants.length;
  const treeUniforms = { uColour: { value: colour }, uLight: { value: light }, uMask: { value: mask }, uSun: sunDirection, uSunColour: { value: new THREE.Color() }, uSkyColour: { value: new THREE.Color() }, uHaze: haze, uReach: { value: .002 }, uTime: time, uWind: { value: 0 } };
  const trees = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: treeUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aPlace,aCell;attribute vec2 aLook;uniform vec3 uSun;uniform float uTime,uWind;varying vec2 vUv;varying vec2 vCell;varying vec3 vWeight;varying vec4 vLook;varying float vUp;
void main(){vec3 forward=normalize(vec3(-aPlace.x,0.,-aPlace.z)),side=vec3(forward.z,0.,-forward.x);
float sway=position.y*position.y*sin(uTime*.55+aPlace.x*.13+aPlace.z*.09)*(.0015+uWind*.10);
vec3 p=vec3(aPlace.x,aPlace.y,aPlace.z)+side*((position.x+sway)*aPlace.w)+vec3(0.,position.y*aPlace.w,0.);
vUv=vec2(.5+(uv.x-.5)*aCell.z,uv.y);vCell=aCell.xy;vUp=position.y;
float a=atan(dot(uSun,side)*aCell.z,dot(uSun,forward));vec3 gap=abs(mod(vec3(a,a-2.0944,a-4.18879)+3.14159265,6.2831853)-3.14159265);vWeight=max(vec3(0.),1.-gap/2.0944);
vec4 view=modelViewMatrix*vec4(p,1.);vLook=vec4(aLook,aCell.w,length(view.xyz));gl_Position=projectionMatrix*view;}`,
    fragmentShader: `uniform sampler2D uColour,uLight,uMask;uniform vec3 uSunColour,uSkyColour,uHaze;uniform float uReach;varying vec2 vUv,vCell;varying vec3 vWeight;varying vec4 vLook;varying float vUp;
void main(){vec2 q=clamp(vUv,.004,.996);vec2 at=vec2((vCell.x+q.x)*.25,1.-(vCell.y+1.-q.y)*.5);vec2 half_=vec2(at.x,at.y*.5);
float cover=texture2D(uMask,half_+vec2(0.,.5)).g;if(cover<.012)discard;float open=texture2D(uMask,half_).g;
vec3 base=texture2D(uColour,at).rgb*vLook.x*vec3(1.+vLook.y,1.,1.-vLook.y*.5);float lit=dot(texture2D(uLight,at).rgb,vWeight);
float ground=mix(1.,smoothstep(.02,.42,vUp),vLook.z);
vec3 c=base*(uSunColour*lit*mix(.35,1.,ground)+uSkyColour*(open*.95+.05)*mix(.55,1.,ground));
c=mix(uHaze,c,exp(-vLook.w*uReach));gl_FragColor=vec4(c,cover);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  }));
  trees.name = 'Trees'; trees.frustumCulled = false; trees.renderOrder = -5;

  // Soft shade pooled under each crown so no trunk stands on a bright lawn.
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { uDark: { value: .6 } }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vP;void main(){vP=position.xz;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float uDark;varying vec2 vP;void main(){float r=length(vP);gl_FragColor=vec4(.006,.012,.004,uDark*smoothstep(1.,.25,r));}' }), shadows.length);
  pool.name = 'Tree shade'; pool.renderOrder = -6; pool.frustumCulled = false;
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), s3 = new THREE.Vector3();
  const group = new THREE.Group(); group.name = 'Backdrop'; group.add(pool, trees);
  function setWeather(weather, sun, wind) {
    const l = LIGHT[weather] || LIGHT.clear; sunDirection.value.copy(sun).normalize();
    skyUniforms.uSky.value = skies[weather] || clear; skyUniforms.uGain.value = l.sky0; skyUniforms.uDisc.value = l.disc;
    treeUniforms.uSunColour.value.setRGB(...l.sun); treeUniforms.uSkyColour.value.setRGB(...l.sky); haze.value.setRGB(...l.haze); treeUniforms.uReach.value = l.reach; treeUniforms.uWind.value = wind;
    pool.material.uniforms.uDark.value = weather === 'overcast' ? .5 : .8;
    const dx = -sunDirection.value.x / Math.max(.35, sunDirection.value.y), dz = -sunDirection.value.z / Math.max(.35, sunDirection.value.y);
    shadows.forEach((p, i) => pool.setMatrixAt(i, m.compose(v.set(p.x + dx * p.r * .5, .05, p.z + dz * p.r * .5), q, s3.set(p.r * 1.25, 1, p.r * 1.25))));
    pool.instanceMatrix.needsUpdate = true;
  }
  return { sky, group, setWeather };
}
