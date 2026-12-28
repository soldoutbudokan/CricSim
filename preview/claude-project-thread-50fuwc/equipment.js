// Close-up equipment is built once, in metres, and drawn as one mesh per hand.
// The handle is local +y; the blade's striking plane stays at z = -.012.
import * as THREE from './vendor/three.module.js?v=fcda2741bc28035c';

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const smooth = t => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const matrix = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

function geometry(positions, indices, uvs) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs || new Float32Array(positions.length / 3 * 2), 2));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

// Indexed rings run counterclockwise, viewed from their positive axis.
function joinRings(indices, rings, count) {
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < count; j++) {
    const a = i * count + j, b = i * count + (j + 1) % count;
    indices.push(a, b, b + count, a, b + count, a + count);
  }
}

// Retains the existing face/back texture atlas, .108 m width and .62 m length.
// More stations at the toe and shoulders round their cut edges; the central
// spine has a small crown instead of the old knife-edged triangular ridge.
export function bladeGeometry() {
  const zFace = -.012, stations = [-.31, -.3094, -.308, -.305, -.301, -.296, -.292];
  for (let y = -.276; y < .225; y += .018) stations.push(y);
  stations.push(.225, .242, .257, .271, .284, .294, .302, .307, .309, .31);
  const rings = stations.map(y => {
    const t = (y + .31) / .62, bevel = .0016;
    let hw = .054;
    if (y < -.292) hw = .036 + .018 * Math.sqrt(Math.max(0, 1 - ((y + .292) / .018) ** 2));
    else if (y > .225) hw -= .028 * smooth((y - .225) / .085);
    const depth = y < -.05 ? THREE.MathUtils.lerp(.025, .043, smooth((y + .31) / .26)) : THREE.MathUtils.lerp(.043, .018, smooth((y + .05) / .36));
    const zEdge = zFace + Math.min(.018, depth - .004), zSpine = zFace + depth;
    const endRound = .0012 * (1 - smooth((y + .31) / .0025)) + .0007 * smooth((y - .3075) / .0025);
    const face = zFace + endRound, points = [];
    const push = (x, z, u) => points.push([x, y, z, u, t]);
    push(-hw + bevel, face, .25 + (hw - bevel) / .054 * .23);
    push(hw - bevel, face, .25 - (hw - bevel) / .054 * .23);
    // Separate normals at the flat striking face and the bevel.
    push(hw - bevel, face, .49);
    push(hw - bevel * .3, face + bevel * .3, .49);
    push(hw, zFace + bevel + endRound, .49);
    push(hw, zEdge - bevel - endRound, .49);
    push(hw - bevel * .3, zEdge - bevel * .3 - endRound, .98);
    for (let j = 0; j <= 20; j++) {
      const k = 1 - j / 10, x = k * (hw - bevel);
      const crown = (Math.sqrt(k * k + .025) - Math.sqrt(.025)) / (Math.sqrt(1.025) - Math.sqrt(.025));
      push(x, zEdge + (zSpine - zEdge) * Math.pow(1 - crown, 1.16) - endRound, .75 + x / .054 * .23);
    }
    push(-hw + bevel * .3, zEdge - bevel * .3 - endRound, .52);
    push(-hw, zEdge - bevel - endRound, .01);
    push(-hw, zFace + bevel + endRound, .01);
    push(-hw + bevel * .3, face + bevel * .3, .01);
    push(-hw + bevel, face, .01);
    return points;
  });
  const count = rings[0].length, positions = [], uvs = [], indices = [];
  for (const ring of rings) for (const [x, y, z, u, v] of ring) { positions.push(x, y, z); uvs.push(u, v); }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < count - 1; j++) {
    if (j === 1) continue;
    const a = i * count + j, b = a + 1, c = a + count + 1, d = a + count;
    indices.push(a, c, b, a, d, c);
  }
  for (const [ring, up] of [[rings[0], false], [rings.at(-1), true]]) {
    const outline = [ring[0], ...ring.slice(2, -1)], base = positions.length / 3;
    positions.push(0, ring[0][1], zFace + .01); uvs.push(.25, up ? 1 : 0);
    for (const [x, y, z, u, v] of outline) { positions.push(x, y, z); uvs.push(u, v); }
    for (let j = 0; j < outline.length; j++) {
      const a = base + 1 + j, b = base + 1 + (j + 1) % outline.length;
      if (up) indices.push(base, b, a); else indices.push(base, a, b);
    }
  }
  const result = geometry(positions, indices, uvs);
  result.name = 'willow-blade';
  return result;
}

function roundedOutline(width, height, radius, steps = 5) {
  const points = [], r = Math.min(radius, width / 2, height / 2);
  for (let corner = 0; corner < 4; corner++) {
    const angle = corner * Math.PI / 2;
    const cx = (corner === 0 || corner === 3 ? 1 : -1) * (width / 2 - r);
    const cy = (corner < 2 ? 1 : -1) * (height / 2 - r);
    for (let i = 0; i <= steps; i++) {
      const a = angle + i / steps * Math.PI / 2;
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return points;
}

// A soft foam panel with a rolled edge and gently crowned top. It stays within
// the supplied dimensions, unlike extrusions whose bevel enlarged every pad.
export function paddedPanel(width, height, depth, radius = .004) {
  const outline = roundedOutline(width, height, radius), positions = [], indices = [], uvs = [];
  const profiles = [[.85, -.5], [1, -.25], [1, .05], [.93, .34], [.65, .48]];
  for (const [scale, z] of profiles) for (const [x, y] of outline) {
    positions.push(x * scale, y * scale, z * depth); uvs.push(x / width + .5, y / height + .5);
  }
  const count = outline.length;
  joinRings(indices, profiles.length, count);
  for (const top of [false, true]) {
    const centre = positions.length / 3, ring = top ? (profiles.length - 1) * count : 0;
    positions.push(0, 0, (top ? .5 : -.5) * depth); uvs.push(.5, .5);
    for (let j = 0; j < count; j++) {
      const a = ring + j, b = ring + (j + 1) % count;
      if (top) indices.push(centre, a, b); else indices.push(centre, b, a);
    }
  }
  const result = geometry(positions, indices, uvs);
  result.name = 'sewn-padded-panel';
  return result;
}

// Gloves and arms are sculpted offline (tools/build-kit.py) and stored as quantised vertices with
// occlusion baked into an sRGB colour and roughness in alpha, the same layout as the cricketer.
export function parseKit(buffer) {
  const view = new DataView(buffer), count = view.getUint32(4, true), names = ['glove', 'forearm', 'upperArm'], kit = {}; let at = 8;
  for (let k = 0; k < count; k++) {
    const vertices = view.getUint32(at, true), triangles = view.getUint32(at + 4, true), f = i => view.getFloat32(at + 8 + i * 4, true), low = [f(0), f(1), f(2)], step = [f(3), f(4), f(5)]; at += 32;
    const raw = new Uint16Array(buffer.slice(at, at += vertices * 8)), packed = new Int8Array(buffer.slice(at, at += vertices * 4)), position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
    for (let i = 0; i < vertices; i++) {
      const l = Math.hypot(packed[i * 4], packed[i * 4 + 1], packed[i * 4 + 2]) || 1;
      for (let j = 0; j < 3; j++) { position[i * 3 + j] = low[j] + raw[i * 4 + j] * step[j]; normal[i * 3 + j] = packed[i * 4 + j] / l; }
    }
    const g = new THREE.BufferGeometry(); g.name = names[k];
    g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(buffer.slice(at, at += vertices * 4)), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer.slice(at, at + triangles * 6)), 1)); at += triangles * 6; at += -(triangles * 6) & 3;
    kit[names[k]] = g;
  }
  return kit;
}

// The same geometry for the other hand: mirrored in x with its winding put right.
export function mirrored(source) {
  const g = source.clone(), p = g.attributes.position.array, n = g.attributes.normal.array, index = g.index.array; g.name = `${source.name}-mirrored`;
  for (let i = 0; i < p.length; i += 3) { p[i] *= -1; n[i] *= -1; }
  for (let i = 0; i < index.length; i += 3) { const t = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = t; }
  return g;
}

// Leather, towelling and skin share one material. Fine grain comes from a noise in object space that
// fades out before it can alias.
export function createKitMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;').replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBind;
float kitHash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float kitNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(kitHash(i), kitHash(i + vec3(1,0,0)), f.x), mix(kitHash(i + vec3(0,1,0)), kitHash(i + vec3(1,1,0)), f.x), f.y), mix(mix(kitHash(i + vec3(0,0,1)), kitHash(i + vec3(1,0,1)), f.x), mix(kitHash(i + vec3(0,1,1)), kitHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float kitGrain;`)
      .replace('#include <color_fragment>', `float kitSeen = 1. - smoothstep(.25, .8, length(fwidth(vBind)) * 900.); kitGrain = kitNoise(vBind * 900.) * .65 + kitNoise(vBind * 420.) * .35;
diffuseColor.rgb *= vColor.rgb * (1. + (kitGrain - .5) * .22 * kitSeen);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vColor.a + (kitGrain - .5) * .25 * kitSeen, .3, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); float h = kitGrain * .00022 * kitSeen; vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2)); }`);
  };
  material.customProgramCacheKey = () => 'cricsim-kit-v1';
  return material;
}
