// The bowler: a side-on action on the shared human figure. Every pose is a pure function of the
// phase clock, so skipped frames and low frame caps sample exactly the same motion.
import * as THREE from './vendor/three.module.js?v=2dae195dcd12353d';
import { createFigure, cricketerMaterial } from './cricketer.js?v=2dae195dcd12353d';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;
// Cubic Hermite keys [time, value, slope]: velocity is preserved across approach, load, release and follow-through.
function curve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t > keys[i][0]) continue;
    const [t0, a, da = 0] = keys[i - 1], [t1, b, db = 0] = keys[i], span = t1 - t0, u = (t - t0) / span;
    return (2 * u ** 3 - 3 * u ** 2 + 1) * a + (u ** 3 - 2 * u ** 2 + u) * span * da + (-2 * u ** 3 + 3 * u ** 2) * b + (u ** 3 - u ** 2) * span * db;
  }
  return keys[keys.length - 1][1];
}

// Where the bowler runs, measured from the middle stump. Over the wicket keeps the bowling arm beside
// the stumps; around the wicket crosses to the other side. Both lines keep the body clear of the stumps.
export const LINE = { over: .47, around: .56 };
export function bowlerLine(config) {
  const arm = config.arm === 'left' ? -1 : 1;
  return config.wicket === 'around' ? -LINE.around * arm : LINE.over * arm;
}

// The action is keyed on its own clock with release at 2.2; `rate` is how fast that clock runs. A quick
// covers about 11 m at 6 m/s and gets through back foot to release in 0.4 s; a spinner ambles in.
const RELEASE = 2.2, STEP = .32;
const STYLES = {
  pace: { rate: 1.35, start: -1.24, speed: 4.4, lift: .40, arms: .85, lean: 1 },
  spin: { rate: 1.12, start: -.36, speed: 2.35, lift: .16, arms: .42, lean: .5 },
};
const LAUNCH = 1.28; // the front foot's last contact before the bound
for (const style of Object.values(STYLES)) {
  const { speed, start } = style, gather = -19.2 - (1.63 - LAUNCH) * (speed * .5 + 1.55), cruise = start + .95;
  style.root = [[start, gather - speed * (LAUNCH - cruise) - speed * .95 * .5, 0], [cruise, gather - speed * (LAUNCH - cruise), speed], [LAUNCH, gather, speed], [1.63, -19.2, 3.1], [1.9, -18.62, 1.9], [RELEASE, -18.2, 1.35], [2.53, -17.68, 1.9], [3.06, -16.8, 1.1], [3.8, -16.4, .1], [4.4, -16.38, 0]];
  style.duration = (RELEASE - start) / style.rate;
}
const styleOf = config => config.bowler?.includes('spin') ? STYLES.spin : STYLES.pace;
// Seconds from the first step to release, at real-time speed.
export const runupDuration = config => styleOf(config).duration;
const actionTime = (style, phase, time) => clamp(phase === 'runup' ? Math.min(RELEASE, style.start + time * style.rate) : RELEASE + time * style.rate, style.start, 4.4);
// After release the bowler runs off to the side he came in on, clear of the strip's middle.
const DRIFT = [[2.2, 0], [2.6, .12], [3.22, .46], [3.62, .5], [4.4, .5]];
// Trunk: forward lean (x), the turn toward side-on at back-foot contact and back through release (y), and
// lateral flexion away from the bowling arm (z), which lifts the shoulder and carries the arm over the head.
const LEAN = [[1.1, .15], [1.45, -.02], [1.66, -.14], [1.9, -.12], [2.2, .34, 1.3], [2.5, .66], [2.9, .36], [3.8, .06]];
const TWIST = [[1.0, 0], [1.6, .92], [1.85, .98], [2.2, .04, -3], [2.52, -.5], [3.1, -.12], [3.8, 0]];
const ROLL = [[0, 0], [1.4, 0], [1.9, .08], [2.2, .3, .3], [2.45, .22], [3.0, .04], [3.8, 0]];
// The body rises through the bound, sinks as the back leg takes the weight, then stays tall over the front leg.
const RISE = [[1.18, -.05], [1.46, .09], [1.68, -.03], [1.9, -.055], [2.2, .02], [2.6, -.05], [3.2, -.03], [3.8, 0]];
const BOWL_UPPER = [[1.2, .42], [1.56, .1], [1.83, 1.0, 2.4], [2.2, Math.PI + .1, 8], [2.52, 5.25, 3], [2.86, 5.9], [3.6, Math.PI * 2 - .2], [4.4, Math.PI * 2 - .1]];
const BOWL_ELBOW = [[1.2, -1.3], [1.56, -1.7], [1.86, -.08], [2.2, 0], [2.55, -.38], [3.3, -.9], [4.4, -.5]];
// The front arm reaches at the batter from the gather, then is pulled down and tucked against the chest.
const GUIDE_UPPER = [[1.2, -.5], [1.58, -2.25], [1.86, -2.6], [2.2, -.3, 4], [2.55, .3], [3.25, -.22], [4.4, -.12]];
const GUIDE_ELBOW = [[1.2, -.9], [1.6, -.55], [1.85, -.16], [2.2, -1.9], [2.6, -1.4], [3.4, -.8], [4.4, -.45]];
// Turf level, the same as the ball's.
const GROUND = .03;

// Foot marks: [land, leave, z, lift of the swing that follows]. Run strides are laid out backwards from the bound.
function footTrack(back, style) {
  const at = t => curve(style.root, t), marks = [], reach = .16 + style.speed * .035, hold = .15;
  let t = back ? LAUNCH - STEP : LAUNCH; const run = [];
  for (; t > style.start + .3; t -= STEP * 2) run.unshift(t);
  marks.push([-9, style.start + (back ? .34 : .06), at(style.start) + (back ? .05 : -.05), style.lift * .45]);
  if (run[0] < marks[0][1] + .14) run.shift();
  run.forEach((land, i) => marks.push([land, land + hold, at(land) + reach, style.lift * (i < 1 ? .75 : 1)]));
  if (back) marks.push([1.67, 2.12, -19.12, .22], [2.58, 2.86, -17.2, .16], [3.24, 9, -16.45, 0]);
  else { marks[marks.length - 1][3] = .34; marks.push([1.94, 2.58, -17.86, .2], [2.93, 3.24, -16.6, .12], [3.64, 9, -16.2, 0]); }
  return marks.map(m => [...m, m[0] < 0 ? 0 : curve(DRIFT, m[0])]);
}
for (const style of Object.values(STYLES)) style.feet = [footTrack(true, style), footTrack(false, style)];
const foot = { z: 0, height: 0, pitch: 0, drift: 0, air: 0, off: 0 };
function sampleFoot(marks, t) {
  let i = 0; while (i < marks.length - 1 && t >= marks[i + 1][0]) i++;
  const m = marks[i], n = marks[i + 1]; foot.pitch = foot.height = foot.air = foot.off = 0; foot.z = m[2]; foot.drift = m[4];
  if (n && t > m[1]) {
    // Swing: the heel is thrown up behind, then the knee comes through and the foot reaches for the next mark.
    const u = clamp((t - m[1]) / (n[0] - m[1])), s = ease(u), up = Math.sin(Math.PI * u ** .72);
    foot.z = mix(m[2], n[2], u * .35 + s * .65); foot.drift = mix(m[4], n[4], s); foot.height = m[3] * up * up; foot.air = up; foot.off = u;
    foot.pitch = m[3] * (2.6 * Math.sin(Math.PI * Math.min(1, u * 1.35)) ** 2 - .75 * ease((u - .55) / .3) * (1 - ease((u - .88) / .12)));
  }
  return foot;
}
// The bowler's root along the run-up, for anything that follows him (footfall sounds, the marker disc).
export function runupPosition(config, time) { const style = styleOf(config); return { x: bowlerLine(config), z: curve(style.root, actionTime(style, 'runup', time)) }; }
// How many feet have landed so far, and whether the last was one of the two heavy ones of the delivery stride.
export function footfalls(config, time) {
  const style = styleOf(config), t = actionTime(style, 'runup', time); let count = 0;
  for (const marks of style.feet) for (const m of marks) if (m[0] > -9 && m[0] <= t) count++;
  return { count, heavy: t >= 1.67 };
}

export function createBowler({ ballMaterial, model }) {
  const figure = createFigure(model, cricketerMaterial()), { group, body, pelvis, head, arms, legs, setArm } = figure; group.name = 'Bowler';
  const heldBall = new THREE.Mesh(new THREE.SphereGeometry(.036, 24, 16), ballMaterial); heldBall.castShadow = true; arms[0].hand.add(heldBall);
  const hip = new THREE.Vector3();
  function animate(phase, time, config, idleClock = 0) {
    const sign = config.arm === 'left' ? -1 : 1, style = styleOf(config), bowling = arms[sign > 0 ? 0 : 1], guide = arms[sign > 0 ? 1 : 0];
    const line = bowlerLine(config), away = Math.sign(line);
    if (heldBall.parent !== bowling.hand) bowling.hand.add(heldBall);
    heldBall.position.copy(bowling.grip); heldBall.visible = phase === 'runup' || phase === 'intro' || phase === 'ready';
    const idle = phase !== 'runup' && phase !== 'flight' && phase !== 'result';
    const t = idle ? style.start : actionTime(style, phase, time), z = curve(style.root, t), breath = idle ? Math.sin(idleClock * 1.7) : 0;
    const moving = ease((t - style.start) / .5), running = moving * (1 - ease((t - LAUNCH + .1) / .26)), beat = Math.PI * (t - (LAUNCH - STEP)) / STEP;
    const swing = Math.cos(beat - .35) * style.arms * running, action = ease((t - 1.12) / .26);
    const lean = mix(.03 + .012 * breath + .17 * style.lean * moving, curve(LEAN, t), ease((t - 1.0) / .3)), twist = curve(TWIST, t), roll = curve(ROLL, t);
    const counter = sign * swing * .16;
    // A positive turn brings the front shoulder round to point at the batter, so the action is side-on at
    // back-foot contact; the head keeps facing down the pitch and stays level through the forward lean.
    body.rotation.set(lean, -sign * twist + counter, -sign * roll);
    head.rotation.set(-lean * .8 + (idle ? .02 * Math.sin(idleClock * .6) : 0), sign * twist * .7 - counter, sign * roll * .55);
    pelvis.rotation.set(lean * .25, -sign * twist * .45 - counter * .6, 0);
    const drift = away * curve(DRIFT, t);
    const stance = GROUND + mix(-.012, curve(RISE, t) + .022 * Math.cos(2 * beat + 2.6) * running, moving) + .002 * breath; let lift = stance;
    for (const leg of legs) {
      const back = leg.side === -sign, T = leg.target, f = sampleFoot(style.feet[back ? 0 : 1], t), floor = figure.ankleHeight + GROUND;
      // The back foot lands turned across the crease and pivots on the ball of the foot as the hips open.
      const yaw = back ? -sign * twist * 1.2 * ease((t - 1.3) / .3) * (1 - ease((t - 2.2) / .3)) : leg.side * .06 * (1 - running);
      const width = mix(.125, .075, Math.max(running, action * .6)), pivot = back ? .14 : 0;
      T.x = leg.side * width + away * f.drift - drift - (back ? .14 * Math.sin(yaw) : 0); T.z = f.z - z + pivot * (1 - Math.cos(yaw)); T.y = floor + f.height; T.pitch = f.pitch; T.yaw = yaw; T.roll = 0;
      hip.copy(leg.hip).applyQuaternion(pelvis.quaternion);
      const dx = T.x - hip.x, dz = T.z - hip.z, reach = leg.thigh + leg.shin - .006, span = Math.sqrt(Math.max(.02, reach ** 2 - dx * dx - dz * dz)), airborne = ease(f.off / .34) * ease(f.air * 2.2);
      // A planted foot left behind rolls onto its toes, as a runner's does, instead of dragging the hips down.
      const heel = clamp(figure.hipHeight + hip.y - span - T.y, 0, .135) * (1 - airborne) * ease(-dz / .22), toes = Math.asin(heel / .15);
      T.y += heel; T.z += .15 * (1 - Math.cos(toes)); T.pitch += toes; T.roll = toes;
      // Past that the toe drags along behind him, so the hips never sink more than a few centimetres.
      const drop = figure.hipHeight + hip.y + stance - (back ? .08 : .14) - T.y, room = Math.sqrt(Math.max(.02, reach ** 2 - dx * dx - drop * drop)), behind = hip.z - T.z;
      if (behind > room) T.z = hip.z - room; else if (-behind > room) T.z = hip.z + room;
      const far = T.z - hip.z, held = Math.sqrt(Math.max(.02, reach ** 2 - dx * dx - far * far));
      lift = Math.min(lift, T.y + held - hip.y - figure.hipHeight + airborne * .4);
    }
    group.position.set(line + drift, lift, z);
    for (const leg of legs) { leg.target.y -= lift; figure.solveLeg(leg); }
    const carry = 1 - moving;
    setArm(bowling, mix(mix(-.12 + swing, -.30, carry), curve(BOWL_UPPER, t), action), mix(mix(-1.35 + swing * .25, -1.12, carry) + .02 * breath, curve(BOWL_ELBOW, t), action), sign * mix(-.10, -.05, action), sign * mix(mix(0, .5, carry), 1.35 * (1 - ease((t - 2.35) / .5)), action), mix(0, .32 * ease((t - 2.0) / .24) - .1, action));
    setArm(guide, mix(mix(-.12 - swing, -.02, carry), curve(GUIDE_UPPER, t), action), mix(mix(-1.35 - swing * .25, -.34, carry) + .02 * breath, curve(GUIDE_ELBOW, t), action), sign * mix(.10, .06, action), sign * mix(0, -.5, carry));
    figure.update();
    return group;
  }
  return { group, heldBall, animate, legs, arms, figure };
}
