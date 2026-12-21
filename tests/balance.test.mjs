import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, DT, createDelivery, stepDelivery, random } from '../dist/physics.js';
import { playOut, scoreBall } from '../dist/fielding.js';
import { CONTACT_Z, STANDARD_STROKE, createBatControl, moveBatTarget, setBatIntent, startStroke, stepBat } from '../dist/bat-control.js';

// What a stroke is worth in a set field: the reward for middling the ball and the
// price of missing the middle. The simulated player aims at where a seeded ball
// arrives, off by a fixed or random error; the controller never sees the ball.
function face(config, seed, { intent, late = 0, x = 0, y = 0 }) {
  const probe = createDelivery(config, seed);
  while (probe.p.z < CONTACT_Z) stepDelivery(probe, config);
  const d = createDelivery(config, seed), c = createBatControl('right', 'standard'); setBatIntent(c, intent);
  moveBatTarget(c, probe.p.x + x, probe.p.y + .035 + y); for (let i = 0; i < 120; i++) stepBat(c, DT);
  const at = probe.time - STANDARD_STROKE.contactTime + late;
  for (let started = false; !d.resolved && d.time < 4;) {
    if (!started && d.time >= at) { startStroke(c); started = true; }
    const old = stepBat(c, DT); stepDelivery(d, config, DT, c.pose, old);
    if (d.hit) return { d, ...scoreBall({ hit: true, play: playOut(d, config) }), up: Math.atan2(d.v.y, Math.hypot(d.v.x, d.v.z)) * 180 / Math.PI };
  }
  return { d, runs: 0, wicket: false, up: null };
}
const PACE = { ...DEFAULTS, field: 'set' }, SPIN = { ...PACE, bowler: 'offspin', speed: 82 };
function innings(config, intent, spread, balls = 70) {
  const rng = random(11), bell = () => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-9))) * Math.cos(2 * Math.PI * rng());
  let runs = 0, wickets = 0;
  for (let i = 0; i < balls; i++) { const r = face(config, 900 + i * 31, { intent, late: bell() * spread * .7, x: bell() * spread, y: bell() * spread * 2.8 }); runs += r.runs; wickets += r.wicket; }
  return { perBall: runs / balls, out: wickets / balls };
}

test('an early stroke lifts the ball and a late one keeps it down', () => {
  for (const intent of ['grounded', 'lofted']) {
    const [early, ideal, late] = [-.035, 0, .035].map(offset => face(PACE, 42, { intent, late: offset }).up);
    assert.ok(early > ideal + 6 && ideal > late + 6, `${intent}: ${early.toFixed(0)}, ${ideal.toFixed(0)}, ${late.toFixed(0)} degrees`);
  }
});

test('power falls away off the middle, and the ball leaves toward the side it struck', () => {
  const [inside, middle, outside] = [.035, 0, -.035].map(x => face(PACE, 42, { intent: 'grounded', x }).d);
  assert.ok(middle.exitSpeed > inside.exitSpeed + 10 && middle.exitSpeed > outside.exitSpeed + 10);
  assert.ok(outside.v.x > middle.v.x + 1 && inside.v.x < middle.v.x - 1);
});

test('a middled lofted stroke clears the rope off pace and off spin', () => {
  for (const config of [PACE, SPIN]) assert.equal(face(config, 42, { intent: 'lofted' }).call, 'Six');
});

test('loft is a gamble and the ground is safe: neither is the answer to every ball', () => {
  const loft = innings(PACE, 'lofted', .05), ground = innings(PACE, 'grounded', .05);
  assert.ok(loft.perBall > ground.perBall * 2, `lofted ${loft.perBall}, grounded ${ground.perBall}`);
  assert.ok(loft.out > .12 && ground.out < .08, `out: lofted ${loft.out}, grounded ${ground.out}`);
  assert.ok(innings(PACE, 'lofted', .025).perBall > loft.perBall + .8, 'a steadier hand is worth runs');
  assert.ok(innings(SPIN, 'lofted', .05).out > .3, 'and mishitting spin into the air is asking for trouble');
});
