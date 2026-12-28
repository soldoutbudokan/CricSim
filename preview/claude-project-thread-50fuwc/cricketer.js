// The human figure shared by the bowler and the fielders: one skinned mesh (anatomy from the CC0
// MakeHuman/MPFB base mesh, clothes and cap built round it by tools/build-cricketer.py) driven by a
// handful of plain pivots. Animation code only ever turns pivots; `update` turns them into bones.
// Half bones at the shoulders, elbows, hips and knees take half the turn of the joint, which keeps
// sleeves and trouser knees round instead of pinching them flat.
import * as THREE from './vendor/three.module.js?v=2dae195dcd12353d';

const DOWN = new THREE.Vector3(0, -1, 0), UNIT = new THREE.Vector3(1, 1, 1);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const vec = p => new THREE.Vector3(...p);

export function parseCricketer(buffer) {
  const view = new DataView(buffer), length = view.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const n = head.vertices, g = new THREE.BufferGeometry(); let at = 4 + length;
  const quantised = new Uint16Array(buffer.slice(at, at += n * 8)), position = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) position[i * 3 + k] = head.min[k] + quantised[i * 4 + k] / 65535 * (head.max[k] - head.min[k]);
  const packed = new Int8Array(buffer.slice(at, at += n * 4)), normal = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const [x, y, z] = packed.subarray(i * 4, i * 4 + 3), l = Math.hypot(x, y, z) || 1; normal.set([x / l, y / l, z / l], i * 3); }
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(buffer.slice(at, at += n * 4)), 4, true)); // sRGB colour, roughness in alpha
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(buffer.slice(at, at += n * 4)), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(buffer.slice(at, at += n * 4)), 4, true));
  const wide = n >= 65536; g.setIndex(new THREE.BufferAttribute(new (wide ? Uint32Array : Uint16Array)(buffer.slice(at, at + head.triangles * 3 * (wide ? 4 : 2))), 1));
  g.name = 'Cricketer';
  return { geometry: g, bones: head.bones, joints: Object.fromEntries(Object.entries(head.joints).map(([k, p]) => [k, vec(p)])) };
}

export function cricketerMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;').replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;').replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vColor.a;')
      // Knitted cloth catches a soft rim of light that bare skin and rubber do not.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float cloth = smoothstep(.84, .87, vColor.a);
reflectedLight.indirectDiffuse += cloth * .10 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * irradiance * diffuseColor.rgb;`);
  };
  return material;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _j = new THREE.Vector3();
const _turn = new THREE.Euler(), IDENTITY = new THREE.Quaternion();
const _hip = new THREE.Vector3(), _ankle = new THREE.Vector3(), _axis = new THREE.Vector3(), _pole = new THREE.Vector3(), _knee = new THREE.Vector3(), _aim = new THREE.Vector3();

export function createFigure(model, material) {
  const J = model.joints, group = new THREE.Group(), pivot = (parent, position, name) => { const o = new THREE.Group(); o.position.copy(position); o.name = name; parent.add(o); return o; };
  const waist = J.pelvis, zero = new THREE.Vector3();
  const pelvis = pivot(group, waist, 'pelvis'), body = pivot(group, waist, 'body'), head = pivot(body, J.neck.clone().sub(waist), 'head');
  const identity = new THREE.Quaternion(), links = [];
  // rest: the turn from the pose the mesh was built in to the pivot's own frame, where limbs hang along -y.
  const link = (bone, object, joint, rest = identity) => links.push({ object, base: new THREE.Matrix4().compose(zero, rest, UNIT).multiply(new THREE.Matrix4().makeTranslation(-joint.x, -joint.y, -joint.z)), index: model.bones.indexOf(bone) });
  link('pelvis', pelvis, waist); link('chest', body, waist); link('head', head, J.neck);
  const arms = [], legs = [];
  for (const side of [-1, 1]) {
    // MakeHuman's left is +x, and the figure faces +z like the bowler does.
    const s = side > 0 ? 'l' : 'r', shoulder = J[`${s}-shoulder`], elbow = J[`${s}-elbow`], hand = J[`${s}-hand`], collar = J[`${s}-clavicle`];
    const upperDir = elbow.clone().sub(shoulder), lowerDir = hand.clone().sub(elbow), upperLength = upperDir.length(), lowerLength = lowerDir.length();
    const upperRest = new THREE.Quaternion().setFromUnitVectors(upperDir.clone().normalize(), DOWN);
    const lowerRest = new THREE.Quaternion().setFromUnitVectors(lowerDir.clone().applyQuaternion(upperRest).normalize(), DOWN).multiply(upperRest);
    const girdle = pivot(body, collar.clone().sub(waist), 'girdle'), arm = pivot(girdle, shoulder.clone().sub(collar), 'upper arm'), lower = pivot(arm, new THREE.Vector3(0, -upperLength, 0), 'forearm'), wrist = pivot(lower, new THREE.Vector3(0, -lowerLength, 0), 'hand');
    link(`clav_${s}`, girdle, collar); link(`upper_${s}`, arm, shoulder, upperRest); link(`lower_${s}`, lower, elbow, lowerRest); link(`hand_${s}`, wrist, hand, lowerRest);
    arms.push({ side, rest: upperRest, girdle, pivot: arm, lower, hand: wrist, grip: J[`${s}-ball`].clone().sub(hand).applyQuaternion(lowerRest) });
    const hip = J[`${s}-upper-leg`], knee = J[`${s}-knee`], ankle = J[`${s}-ankle`], ball = J[`${s}-foot-1`], thighDir = knee.clone().sub(hip), shinDir = ankle.clone().sub(knee);
    const upper = pivot(group, hip, 'thigh'), shin = pivot(group, knee, 'shin'), foot = pivot(group, ankle, 'foot'), toe = pivot(foot, ball.clone().sub(ankle), 'toe'); foot.rotation.order = 'YXZ';
    link(`thigh_${s}`, upper, hip, new THREE.Quaternion().setFromUnitVectors(thighDir.clone().normalize(), DOWN)); link(`calf_${s}`, shin, knee, new THREE.Quaternion().setFromUnitVectors(shinDir.clone().normalize(), DOWN));
    link(`foot_${s}`, foot, ankle); link(`toe_${s}`, toe, ball);
    legs.push({ side, upper, lower: shin, foot, toe, hip: hip.clone().sub(waist), thigh: thighDir.length(), shin: shinDir.length(), target: { x: 0, y: ankle.y, z: 0, pitch: 0, yaw: 0 } });
  }
  const bones = model.bones.map(name => { const b = new THREE.Bone(); b.name = name; return b; }), skeleton = new THREE.Skeleton(bones, model.bones.map(() => new THREE.Matrix4()));
  const at = name => bones[model.bones.indexOf(name)].matrixWorld;
  const halves = [['spine', 'pelvis', 'chest', waist], ['neck', 'chest', 'head', J.neck]];
  for (const s of 'lr') halves.push([`sh_${s}`, `clav_${s}`, `upper_${s}`, J[`${s}-shoulder`]], [`el_${s}`, `upper_${s}`, `lower_${s}`, J[`${s}-elbow`]], [`hip_${s}`, 'pelvis', `thigh_${s}`, J[`${s}-upper-leg`]], [`kn_${s}`, `thigh_${s}`, `calf_${s}`, J[`${s}-knee`]]);
  const blends = halves.map(([name, a, b, joint]) => ({ out: at(name), a: at(a), b: at(b), joint, arm: name.startsWith('sh_') ? arms[name === 'sh_l' ? 1 : 0] : null }));
  const mesh = new THREE.SkinnedMesh(model.geometry, material); mesh.name = 'Cricketer'; mesh.bindMode = THREE.DetachedBindMode; mesh.bind(skeleton, new THREE.Matrix4());
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh);

  // Arm by three hinge angles plus a turn of the hand about the forearm. A raised arm takes the collar bone with it.
  function setArm(arm, upper, lower, splay = 0, roll = 0, flex = 0) {
    arm.pivot.rotation.set(upper, 0, splay); arm.lower.rotation.set(lower, roll * .5, 0); arm.hand.rotation.set(flex, roll * .5, 0);
    const raised = Math.acos(clamp(Math.cos(upper) * Math.cos(splay), -1, 1)), lift = .42 * ease((raised - .9) / 2);
    arm.girdle.rotation.set(0, 0, arm.side * lift);
  }
  // Two-bone leg from the hip to a target ankle, in the group's own space. Limb lengths never change.
  function solveLeg(leg) {
    const t = leg.target; _hip.copy(leg.hip).applyQuaternion(pelvis.quaternion).add(pelvis.position); _ankle.set(t.x, t.y, t.z);
    _axis.subVectors(_ankle, _hip); let distance = _axis.length(); _axis.multiplyScalar(1 / Math.max(distance, .001));
    distance = clamp(distance, Math.abs(leg.thigh - leg.shin) + .25, leg.thigh + leg.shin - .001); _ankle.copy(_hip).addScaledVector(_axis, distance);
    const along = (leg.thigh ** 2 - leg.shin ** 2 + distance ** 2) / (2 * distance), height = Math.sqrt(Math.max(0, leg.thigh ** 2 - along ** 2));
    // The knee bends about a level hinge, so it stays put even when the heel is thrown up behind.
    _pole.crossVectors(_axis, _aim.set(1, 0, -(leg.side * .10 + Math.sin(t.yaw) * .6))).normalize();
    _knee.copy(_hip).addScaledVector(_axis, along).addScaledVector(_pole, height);
    // The knee hinges about one axis, so thigh and shin share a frame and the trouser crease stays at the front.
    const frame = (o, from, to) => { _aim.subVectors(from, to).normalize(); _p.crossVectors(_aim, _pole).normalize(); _s.crossVectors(_p, _aim); o.quaternion.setFromRotationMatrix(_m.makeBasis(_p, _aim, _s)); };
    leg.upper.position.copy(_hip); frame(leg.upper, _hip, _knee); leg.lower.position.copy(_knee); frame(leg.lower, _knee, _ankle);
    leg.foot.position.copy(_ankle); leg.foot.rotation.set(t.pitch, t.yaw, 0); leg.toe.rotation.x = -clamp(t.roll || 0, 0, .75);
  }
  // The shoulder sits halfway between collar bone and arm. A bowling arm goes right round, and halfway
  // round a full turn is ambiguous, so the two answers are blended as the arm comes over.
  const OVER = Math.PI * .94, DOWN_AGAIN = Math.PI * 1.67;
  function halfShoulder(arm, from) {
    const turn = arm.pivot.rotation.x, half = (angle, out) => out.setFromEuler(_turn.set(angle, 0, arm.pivot.rotation.z)).multiply(arm.rest).slerp(IDENTITY, .5);
    half(Math.min(turn, OVER), _q).slerp(half(Math.max(turn, DOWN_AGAIN), _qb), ease((turn - OVER) / (DOWN_AGAIN - OVER))); _q.premultiply(from);
  }
  const local = new Map();
  function localMatrix(object) { object.updateMatrix(); if (object.parent === group) return object.matrix; let m = local.get(object); if (!m) local.set(object, m = new THREE.Matrix4()); return m.multiplyMatrices(localMatrix(object.parent), object.matrix); }
  // Bones live in the group's space, so the figure can be placed and scaled as one object.
  function update() {
    for (const l of links) bones[l.index].matrixWorld.multiplyMatrices(localMatrix(l.object), l.base);
    for (const h of blends) { h.a.decompose(_p, _qa, _s); h.b.decompose(_p, _qb, _s); if (h.arm && h.arm.pivot.rotation.x > OVER) halfShoulder(h.arm, _qa); else _q.slerpQuaternions(_qa, _qb, .5); _p.copy(h.joint).applyMatrix4(h.b).sub(_j.copy(h.joint).applyQuaternion(_q)); h.out.compose(_p, _q, UNIT); }
  }
  return { group, mesh, material, pelvis, body, head, arms, legs, setArm, solveLeg, update, hipHeight: waist.y, ankleHeight: J['l-ankle'].y };
}
