// The ground is one plane and one material: a mown lawn with rolled strips let into it. Strip, live
// grass, wear, cracks and creases are blended per pixel through the height of the turf, so there is
// no raised slab, no hard edge and no decal floating over the grass.
import * as THREE from './vendor/three.module.js?v=fcda2741bc28035c';

export const GROUND_MAPS = ['lawn_colour', 'lawn_normal', 'strip_colour', 'strip_normal', 'strip_wear', 'cracks', 'macro'].map(name => `./assets/${name}.webp`);

// How each surface looks: live grass cover, bare worn soil, cracking, dampness and the colour of the clay.
const SURFACES = {
  hard: { green: .55, wear: .8, crack: .26, damp: 0, tint: [.70, .675, .62] },
  green: { green: 1.7, wear: .5, crack: 0, damp: .12, tint: [.60, .645, .50] },
  dry: { green: .16, wear: 1.15, crack: 1, damp: 0, tint: [.80, .735, .64] },
  soft: { green: .75, wear: 1.0, crack: 0, damp: 1, tint: [.56, .47, .36] },
};

export function createGround(maps, { top, anisotropy }) {
  const [lawnMap, lawnNormal, stripMap, stripNormal, wearMap, crackMap, macroMap] = maps;
  for (const t of maps) { t.wrapS = t.wrapT = t === wearMap ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = anisotropy; }
  lawnMap.colorSpace = stripMap.colorSpace = THREE.SRGBColorSpace;
  const u = { lawnMap: { value: lawnMap }, lawnNormal: { value: lawnNormal }, stripMap: { value: stripMap }, stripNormal: { value: stripNormal }, wearMap: { value: wearMap }, crackMap: { value: crackMap }, macroMap: { value: macroMap },
    uLanes: { value: 1 }, uSurface: { value: new THREE.Vector4() }, uTint: { value: new THREE.Color(1, 1, 1) },
    uCast: { value: 0 }, uBoxes: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 999, .01, .01)) }, uTall: { value: new THREE.Vector4() }, uSunSlope: { value: new THREE.Vector2() } };
  const material = new THREE.MeshStandardMaterial({ roughness: 1 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vGround;
uniform sampler2D lawnMap, lawnNormal, stripMap, stripNormal, wearMap, crackMap, macroMap;
uniform float uLanes, uCast; uniform vec4 uBoxes[4]; uniform vec4 uTall; uniform vec2 uSunSlope; uniform vec4 uSurface; uniform vec3 uTint;
vec3 gNormal; float gRough;
// A line thinner than a pixel is widened to one and faded by its true share, but never below half: whitewash stays readable down the pitch.
float boxGap(vec2 p, vec4 b) { vec2 d = abs(p - b.xy) - b.zw; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
float band(float d, float halfWidth, float px) { float w = max(halfWidth, px * .5); return clamp((w - abs(d)) / px + .5, 0., 1.) * max(.62, min(1., halfWidth / w)); }
float span(float v, float a, float b, float px) { return clamp((v - a) / px + .5, 0., 1.) * clamp((b - v) / px + .5, 0., 1.); }`)
      .replace('#include <map_fragment>', `
vec2 P = vGround.xz; float away = length(vViewPosition);
vec3 macro = texture2D(macroMap, P / 23.0).rgb, mid = texture2D(macroMap, P.yx / 5.7).rgb;
mat2 turn = mat2(.799, .602, -.602, .799);
vec3 lawnA = texture2D(lawnMap, P / 1.2).rgb, lawnB = texture2D(lawnMap, turn * P / 3.3).rgb;
const vec3 LAWN = vec3(.0524, .0865, .0143), STRIP = vec3(.4198, .3269, .1643);
float blade = clamp(dot(lawnA, vec3(.3, .6, .1)) / .22, 0., 1.4);
vec3 lawnC = texture2D(lawnMap, turn * turn * turn * P / 2.03 + .31).rgb; float patch_ = smoothstep(.40, .60, texture2D(macroMap, turn * P / 9.1).b);
vec3 lawn = mix(lawnA, lawnC, patch_) * mix(vec3(1.), lawnB / LAWN, .30);
// Mowing stripes outside the lanes; patchy, slightly dry growth everywhere; worn walkways beside the strips.
float open = smoothstep(10.2, 11.2, abs(P.x) + step(P.y, -24.) * 20. + step(4., P.y) * 20.);
float stripe = smoothstep(-.12, .12, sin(P.x * 1.309 + .5)) * 2. - 1.;
lawn *= 1.0 + stripe * .12 * open;
lawn *= mix(.70, 1.26, macro.r) * mix(.82, 1.18, mid.g);
lawn = mix(lawn, lawn * vec3(1.55, 1.24, .92), smoothstep(.52, .80, macro.g * .6 + mid.r * .4) * .65);
lawn *= mix(1.22, 1.45, smoothstep(3., 40., away));
float lane = clamp(floor(P.x / 6.4 + .5), -uLanes, uLanes); vec2 q = vec2(P.x - lane * 6.4, P.y); if (abs(lane) > .5) q.x = -q.x;
float ragged = (mid.b - .5) * .07 + (blade - .55) * .09 + (macro.b - .5) * .03 + (texture2D(macroMap, P / .9).r - .5) * .16;
float inside = 1. - smoothstep(-.035, .045, max(abs(q.x) - 1.50, max(-21.05 - q.y, q.y - 3.05)) + ragged);
vec3 up = vec3(0., 1., 0.); vec3 nl = texture2D(lawnNormal, P / 1.2).rgb * 2. - 1.;
float near = 1. - smoothstep(4., 26., away);
gNormal = normalize(vec3(nl.x, nl.z * 1.5, -nl.y) * vec3(.62 * near + .10, 1., .62 * near + .10)); gRough = .93;
vec3 ground = lawn;
if (inside > .001) {
  vec4 wear = texture2D(wearMap, vec2((q.x + 1.7) / 3.4, 1. - (q.y + 21.3) / 24.6));
  vec3 clay = texture2D(stripMap, q / 1.2).rgb, broad = texture2D(stripMap, turn * q / 4.1 + .37).rgb;
  float grain = dot(clay, vec3(.3333)) / .30;
  // Rolling presses the dead grass into the clay: a smooth, paler face with only some straw left on it.
  float rolled = (.42 + .34 * smoothstep(.35, .65, texture2D(macroMap, q / 3.3 + .2).g)) * (1. - uSurface.w * .4);
  clay = mix(clay, STRIP * vec3(1.02, 1.07, 1.22) * mix(.93, 1.07, mid.g), rolled);
  clay *= mix(vec3(1.), broad / STRIP, .22) * uTint * mix(.80, 1.17, wear.b) * mix(.90, 1.10, macro.b);
  float bare = clamp(wear.r * uSurface.y * 1.25, 0., 1.);
  clay = mix(clay, clay * vec3(.70, .60, .50) * mix(.75, 1.2, grain - .4), smoothstep(.12, .85, bare));
  vec3 ns = texture2D(stripNormal, q / 1.2).rgb * 2. - 1.;
  float crack = 0.; vec2 slope = vec2(0.);
  if (uSurface.z > .01) {
    vec2 cuv = q / 2.1 + .13; crack = texture2D(crackMap, cuv).r; float e = .0016;
    slope = vec2(texture2D(crackMap, cuv + vec2(e, 0.)).r - crack, texture2D(crackMap, cuv + vec2(0., e)).r - crack) * uSurface.z;
    crack *= uSurface.z * smoothstep(1.55, .9, abs(q.x)); clay *= 1. - .72 * crack;
  }
  // Shaved live grass shows where the cover is thickest and the turf stands proud of the clay.
  float cover = smoothstep(.08, .62, wear.g * uSurface.x * 1.15 - (1. - min(blade, 1.)) * .55 - bare * .3);
  vec3 shaved = lawnA * mix(vec3(1.), lawnB / LAWN, .5) * vec3(2.35, 1.95, 1.9) * mix(.85, 1.15, mid.g);
  clay = mix(clay, mix(shaved, clay, .30), cover * .86);
  float wet = uSurface.w * smoothstep(.30, .66, mid.r * .5 + macro.r * .5);
  clay *= mix(vec3(1.), vec3(.52, .46, .385), wet);
  vec3 stripUp = normalize(vec3(ns.x * near * (1.3 - rolled) - slope.x * 1.2 * near, 1., -ns.y * near * (1.3 - rolled) - slope.y * 1.2 * near));
  // Whitewash: hand-marked lines that break up over the grain and scuff away where feet land.
  vec2 px = max(fwidth(q), vec2(.0015)); float mark = 0.; vec2 wob = q + (mid.rb - .5) * .012;
  mark = max(mark, max(band(wob.y, .02, px.y), band(wob.y + 17.68, .02, px.y)) * span(q.x, -1.83, 1.83, px.x));
  mark = max(mark, max(band(wob.y - 1.22, .02, px.y), band(wob.y + 18.9, .02, px.y)) * span(q.x, -1.32, 1.32, px.x));
  mark = max(mark, band(abs(wob.x) - 1.32, .02, px.x) * max(span(q.y, 0., 2.44, px.y), span(q.y, -20.12, -17.68, px.y)));
  float hold = smoothstep(.10, .55, grain * .55 + mid.g * .5 - bare * .55 + .10);
  clay = mix(clay, vec3(.80, .79, .74) * mix(.86, 1.05, grain - .3), mark * mix(hold, .8, smoothstep(6., 16., away)) * .92);
  ground = mix(lawn, clay, inside);
  gNormal = normalize(mix(gNormal, stripUp, inside * (1. - cover * .5)));
  gRough = mix(.93, mix(mix(.90 - .12 * rolled, .84, cover), .58, wet), inside);
}
// Buildings stand beyond the shadow map: their shade is swept along the sun here, with a dark seam where walls meet the turf.
if (P.y < -24.) for (int i = 0; i < 4; i++) {
  vec4 b = uBoxes[i]; float foot = boxGap(P, b), gap = foot, tall = uTall[i], at = 0.;
  for (int k = 1; k <= 10; k++) { float t = float(k) * .1, g = boxGap(P + uSunSlope * tall * t, b) ; if (g < gap) { gap = g; at = t; } }
  ground *= 1. - uCast * (1. - smoothstep(-.12 - at * .35, .10 + at * .35, gap)); ground *= 1. - .5 * exp(-max(foot, 0.) / .22);
}
diffuseColor.rgb = ground;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);');
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), material); mesh.name = 'Ground'; mesh.position.y = top; mesh.receiveShadow = true;
  function setSurface(kind, lanes) { const s = SURFACES[kind] || SURFACES.hard; u.uSurface.value.set(s.green, s.wear, s.crack, s.damp); u.uTint.value.setRGB(...s.tint); u.uLanes.value = lanes; }
  // boxes: up to four [x, z, half width, half depth, height] footprints in world space.
  function setShade(boxes, sun, strength) {
    boxes.forEach(([x, z, hx, hz, h], i) => { u.uBoxes.value[i].set(x, z, hx, hz); u.uTall.value.setComponent(i, h); });
    u.uSunSlope.value.set(sun.x, sun.z).divideScalar(Math.max(.18, sun.y)).clampLength(0, 3.2); u.uCast.value = strength;
  }
  return { mesh, setSurface, setShade };
}
