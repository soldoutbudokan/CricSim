import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../dist/vendor/three.module.js';
import { parseCricketer } from '../dist/cricketer.js';
import { createBowler, bowlerLine, runupPosition, runupDuration, footfalls, LINE } from '../dist/bowler.js';
import { BOWLERS, DEFAULTS, createDelivery, stepDelivery } from '../dist/physics.js';
const bytes = fs.readFileSync(new URL('../dist/assets/cricketer.bin', import.meta.url));
const rig = createBowler({ ballMaterial: new THREE.MeshStandardMaterial(), model: parseCricketer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) });
// Seconds from the start of the run-up to the release for a style.
const R = (bowler = 'fast') => runupDuration({ bowler });
const point = new THREE.Vector3();
const pose = (phase, t, arm = 'right', bowler = 'fast', wicket = 'over') => {
  rig.animate(phase, t, { arm, bowler, wicket }); rig.group.updateMatrixWorld(true);
  const transforms = [];
  rig.group.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) transforms.push(...o.matrixWorld.elements); });
  for (const bone of rig.figure.mesh.skeleton.bones) transforms.push(...new THREE.Matrix4().multiplyMatrices(rig.group.matrixWorld, bone.matrixWorld).elements);
  return transforms;
};
const release = (arm, bowler) => { pose('runup', R(bowler), arm, bowler); return rig.heldBall.getWorldPosition(point).clone(); };

test('the release pose is identical on both sides of the physics handoff', () => {
  for (const arm of ['right', 'left']) for (const bowler of Object.keys(BOWLERS)) {
    assert.deepEqual(pose('runup', R(bowler), arm, bowler), pose('flight', 0, arm, bowler));
    const r = release(arm, bowler), l = release(arm === 'right' ? 'left' : 'right', bowler);
    assert.ok(Math.abs(r.x + l.x) < 1e-10); assert.ok(Math.abs(r.y - l.y) < 1e-10); assert.ok(Math.abs(r.z - l.z) < 1e-10);
    assert.ok(r.y > 1.95 && r.y < 2.3, `anatomical release height ${r.y}`);
    const config = { ...DEFAULTS, bowler, arm }, d = createDelivery(config, 42, r);
    assert.deepEqual(d.p, { x: r.x, y: r.y, z: r.z });
    while (!d.bounce && d.time < 3) stepDelivery(d, config);
    assert.ok(Math.abs(d.bounce.z - d.length) < .22, `${arm}/${bowler} length shifted after moving the hand`);
  }
});

test('delivery transitions stay continuous and valid when animation frames are skipped', () => {
  for (const arm of ['right', 'left']) for (const bowler of ['fast', 'offspin']) {
    let previous = pose('runup', 0, arm, bowler);
    assert.deepEqual(previous, pose('ready', 0, arm, bowler));
    for (let i = 1; i <= 4400; i++) {
      const t = i / 1000, at = R(bowler), next = pose(t <= at ? 'runup' : 'flight', t <= at ? t : t - at, arm, bowler);
      for (let j = 0; j < next.length; j++) {
        assert.ok(Number.isFinite(next[j]), `${arm}/${bowler} invalid transform at ${t}`);
        assert.ok(Math.abs(next[j] - previous[j]) < .09, `${arm}/${bowler} snapped at ${t}`);
      }
      previous = next;
    }
    const direct = pose('flight', .39, arm, bowler); pose('ready', 0, arm, bowler);
    assert.deepEqual(pose('flight', .39, arm, bowler), direct);
  }
});

const vertex = new THREE.Vector3(), sole = new THREE.Vector3();
// Every nth vertex of the skinned figure in world space, with the bone that moves it most.
function figureVertices(callback, step = 1) {
  const { mesh } = rig.figure, { skinIndex, skinWeight } = mesh.geometry.attributes, names = mesh.skeleton.bones.map(b => b.name);
  for (let i = 0; i < skinIndex.count; i += step) {
    let best = 0; for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
    mesh.getVertexPosition(i, vertex).applyMatrix4(rig.group.matrixWorld); callback(vertex, names[skinIndex.getComponent(i, best)]);
  }
}
const at = (offset, arm = 'right', bowler = 'fast', wicket = 'over') => pose(offset <= 0 ? 'runup' : 'flight', offset <= 0 ? R(bowler) + offset : offset, arm, bowler, wicket);
const frontLeg = arm => rig.legs.find(l => l.side === (arm === 'right' ? 1 : -1));
const shoe = (arm, name) => arm === 'right' ? `${name}_l` : `${name}_r`;

test('the front foot plants on the pitch instead of sliding through the delivery', () => {
  for (const arm of ['right', 'left']) {
    let planted;
    for (let t = -.06; t < .10; t += .01) {
      at(t, arm); const foot = frontLeg(arm).toe.getWorldPosition(sole).clone();
      if (planted) assert.ok(foot.distanceTo(planted) < .045, `planted foot drifts ${foot.distanceTo(planted)} at ${t.toFixed(2)}`);
      planted ??= foot;
      for (const leg of rig.legs) {
        assert.ok(Math.abs(leg.upper.position.distanceTo(leg.lower.position) - leg.thigh) < 1e-6, 'thigh keeps its length');
        assert.ok(Math.abs(leg.lower.position.distanceTo(leg.foot.position) - leg.shin) < 1e-6, 'shin keeps its length');
      }
    }
  }
});

test('the planted shoe meets the pitch, and no foot ever sinks into it', () => {
  for (const arm of ['right', 'left']) {
    for (const t of [-.03, 0, .05]) {
      at(t, arm); let lowest = Infinity; figureVertices((v, bone) => { if (bone === shoe(arm, 'foot') || bone === shoe(arm, 'toe')) lowest = Math.min(lowest, v.y); });
      assert.ok(Math.abs(lowest - .03) < .02, `${arm} shoe floats or clips the pitch at ${t}: ${lowest}`);
    }
    for (let t = -2.5; t < 1.6; t += .06) { at(t, arm); let lowest = Infinity; figureVertices(v => { lowest = Math.min(lowest, v.y); }, 5); assert.ok(lowest > .03 - .035, `${arm} foot ${lowest} below the turf at ${t.toFixed(2)}`); }
  }
});

test('footfalls are counted once each and end with the heavy delivery stride', () => {
  const config = { ...DEFAULTS, arm: 'right', bowler: 'fast' }; let count = footfalls(config, 0).count, falls = 0, heavy = 0;
  for (let t = 0; t <= R(); t += 1 / 240) { const f = footfalls(config, t); assert.ok(f.count >= count, 'the count never goes back'); if (f.count > count) { falls += f.count - count; if (f.heavy) heavy++; } count = f.count; }
  assert.ok(falls >= 6 && falls <= 16, `${falls} footfalls`); assert.ok(heavy >= 1 && heavy <= 3, `${heavy} heavy footfalls`);
});

test('the articulated model stays within its draw-call and geometry budget', () => {
  let meshes = 0, triangles = 0;
  rig.group.traverse(o => { if (o.isMesh) { meshes++; triangles += o.geometry.index.count / 3; } });
  assert.ok(meshes <= 3, `${meshes} model draw calls`);
  assert.ok(triangles < 22000, `${triangles} triangles`);
});

test('over and around the wicket mirror the line on either side of the stumps, for both arms', () => {
  assert.equal(bowlerLine({ arm: 'right', wicket: 'over' }), LINE.over);
  assert.equal(bowlerLine({ arm: 'left', wicket: 'over' }), -LINE.over);
  assert.equal(bowlerLine({ arm: 'right', wicket: 'around' }), -LINE.around);
  assert.equal(bowlerLine({ arm: 'left', wicket: 'around' }), LINE.around);
  assert.equal(bowlerLine({ arm: 'right' }), LINE.over, 'over the wicket unless told otherwise');
  for (const bowler of ['fast', 'offspin']) {
    pose('runup', R(bowler), 'right', bowler, 'over'); const over = rig.heldBall.getWorldPosition(point).clone();
    pose('runup', R(bowler), 'right', bowler, 'around'); const around = rig.heldBall.getWorldPosition(point).clone();
    assert.ok(over.x > .15 && over.x < .95, `right-arm over releases beside the stumps on the off side: ${over.x}`);
    assert.ok(around.x < -.15 && around.x > -.95, `right-arm around releases on the leg side: ${around.x}`);
    assert.ok(Math.abs(over.y - around.y) < 1e-9 && Math.abs(over.z - around.z) < 1e-9, 'only the line changes');
    pose('runup', R(bowler), 'left', bowler, 'over'); const leftOver = rig.heldBall.getWorldPosition(point).clone();
    assert.ok(Math.abs(leftOver.x + over.x) < 1e-9, 'left-arm over mirrors right-arm over');
    const start = runupPosition({ arm: 'right', bowler, wicket: 'over' }, 0), release = runupPosition({ arm: 'right', bowler, wicket: 'over' }, R(bowler));
    assert.equal(start.x, LINE.over); assert.ok(start.z > -32 && start.z < -22 && start.z < release.z && release.z < -17.7, `run-up from ${start.z} to ${release.z}`);
  }
});

test('no part of the bowler passes through the stumps at his end, over or around the wicket, either arm', () => {
  // The three stumps and bails at z = -18.9, with a margin round them.
  const inside = v => Math.abs(v.x) < .16 && v.y < .8 && Math.abs(v.z + 18.9) < .07;
  for (const arm of ['right', 'left']) for (const wicket of ['over', 'around']) for (const bowler of ['fast', 'legspin']) {
    for (let t = -1; t <= 1.2; t += .04) {
      at(t, arm, bowler, wicket);
      figureVertices((v, bone) => assert.ok(!inside(v), `${arm}-arm ${wicket} (${bowler}): ${bone} inside the stumps at ${t.toFixed(2)} s from release (${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`), 6);
    }
  }
});

test('the front foot lands with its heel behind the popping crease and the ball leaves from beyond the stumps', () => {
  for (const arm of ['right', 'left']) for (const wicket of ['over', 'around']) for (const t of [-.02, .04]) {
    at(t, arm, 'fast', wicket); let heel = Infinity, toe = -Infinity;
    figureVertices((v, bone) => { if (bone === shoe(arm, 'foot') || bone === shoe(arm, 'toe')) { heel = Math.min(heel, v.z); toe = Math.max(toe, v.z); } });
    assert.ok(heel < -17.705 - .05, `${arm}/${wicket}: heel at ${heel.toFixed(3)} is not behind the popping crease at -17.705`);
    assert.ok(toe > -17.9, `${arm}/${wicket}: the foot lands up to the line, not well short of it (${toe.toFixed(3)})`);
  }
  // The hand comes over at or just ahead of the front foot, well past the stumps.
  at(0); const release = rig.heldBall.getWorldPosition(point).clone(), ankle = rig.legs.find(l => l.side === 1).foot.getWorldPosition(point);
  assert.ok(release.z > -18.6 && Math.abs(release.z - ankle.z) < .4, `released over the front foot: hand ${release.z}, ankle ${ankle.z}`);
});
