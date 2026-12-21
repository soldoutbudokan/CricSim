import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, DT, OUTFIELD, createDelivery, stepDelivery, clamp } from '../dist/physics.js';
import { BOUNDARY, FIELD, RUNNING, SURROUNDS, fieldFor, playOut, fieldersAt, scoreBall, runsFor, runDistance } from '../dist/fielding.js';
import { createBatControl, moveBatTarget, startStroke, stepBat, CONTACT_Z, BAT_LIMITS } from '../dist/bat-control.js';

const SET = { ...DEFAULTS, field: 'set' };
const rope = p => Math.hypot(p.x - BOUNDARY.x, p.z - BOUNDARY.z);
// A ball leaving the bat at a speed (km/h), a direction (degrees off straight, + to the
// off side for a right-hander) and an elevation (degrees), from just in front of the crease.
function struck(kmh, direction, elevation, config = SET) {
  const d = createDelivery(config, 42), s = kmh / 3.6, a = direction * Math.PI / 180, e = elevation * Math.PI / 180;
  d.p = { x: 0, y: .6, z: -.3 }; d.v = { x: Math.sin(a) * Math.cos(e) * s, y: Math.sin(e) * s, z: -Math.cos(a) * Math.cos(e) * s };
  d.hit = true; d.contactTime = d.time; d.bounces = 1; d.contact = { x: 0, y: 0, t: 0, edge: false, quality: .9 }; d.exitSpeed = kmh;
  return d;
}
// The batting-play test's repeatable player, against a seeded delivery in a set field.
function stroke({ intent = 'grounded', lead = .17, speed = 140, duration = .3 } = {}) {
  const config = { ...SET, line: 'middle', speed };
  const probe = createDelivery(config, 42);
  while (probe.p.z < CONTACT_Z) stepDelivery(probe, config);
  const c = createBatControl('right'); c.intent = intent;
  moveBatTarget(c, probe.p.x, probe.p.y + .035, { x: 0, y: 0 });
  const d = createDelivery(config, 42), swipeAt = probe.time - lead;
  let started = false;
  while (d.time < probe.time + .3 && !d.hit) {
    if (!started && d.time >= swipeAt - .15) { startStroke(c); started = true; }
    if (started) moveBatTarget(c, 0, 0, { x: 0, y: clamp((d.time - swipeAt) / duration, 0, 1) * BAT_LIMITS.travel });
    const old = stepBat(c, DT); stepDelivery(d, config, DT, c.pose, old);
  }
  assert.ok(d.hit, `${intent} stroke ${lead}s ahead meets the ball`);
  return { d, config };
}

test('the set field stands inside the rope, mirrors for a left-hander and clears the pavilion and floodlights', () => {
  assert.equal(FIELD.length, 10, 'a wicketkeeper and nine fielders; the bowler makes eleven');
  for (const f of FIELD) assert.ok(rope(f) < BOUNDARY.radius - 1, `${f.name} inside the rope: ${rope(f).toFixed(1)} m`);
  const left = fieldFor('left');
  FIELD.forEach((f, i) => { assert.equal(left[i].x, -f.x); assert.equal(left[i].z, f.z); });
  // Floodlights, pavilion, shed and sight screen, as the scene moves them out for a set field.
  const out = ([x, z]) => ({ x: SURROUNDS.x + (x - SURROUNDS.x) * SURROUNDS.scale, z: SURROUNDS.z + (z - SURROUNDS.z) * SURROUNDS.scale });
  for (const at of [[13, -30], [-13, -30], [16, 9], [-16, 9], [15.2, -31.35], [-18, -33], [0, -26.1], [3.5, -26.1]]) assert.ok(rope(out(at)) > BOUNDARY.radius, `${at} stands beyond the rope`);
});

test('a hit that carries the rope is six; one that reaches it along the ground is four', () => {
  const six = playOut(struck(110, 0, 25), SET);
  assert.equal(six.kind, 'six'); assert.equal(six.runs, 6); assert.ok(six.at.y > 1, 'still well up as it crosses the rope');
  const four = playOut(struck(120, 35, 4), SET);
  assert.equal(four.kind, 'four'); assert.equal(four.runs, 4);
  for (const play of [six, four]) assert.ok(Math.abs(rope(play.at) - BOUNDARY.radius) < .5, 'decided at the rope');
  assert.deepEqual(scoreBall({ hit: true, play: six }), { runs: 6, wicket: false, call: 'Six', kind: 'six' });
  assert.deepEqual(scoreBall({ hit: true, play: four }), { runs: 4, wicket: false, call: 'Four', kind: 'four' });
});

test('a ball in the air within a fielder’s reach is caught; the same line along the ground is only fielded', () => {
  const caught = playOut(struck(100, 60, 10), SET);
  assert.equal(caught.kind, 'caught'); assert.equal(caught.name, 'cover'); assert.equal(caught.runs, 0);
  assert.ok(caught.at.y > .3 && caught.at.y < FIELD[caught.fielder].catchHeight);
  assert.deepEqual(scoreBall({ hit: true, play: caught }), { runs: 0, wicket: true, call: 'Caught at cover', kind: 'out' });
  const edge = playOut(struck(70, 180, 10), SET);
  assert.equal(edge.kind, 'caught'); assert.equal(edge.name, 'wicketkeeper', 'a thin edge carries to the keeper');
  const grounded = playOut(struck(100, 60, -8), SET);
  assert.notEqual(grounded.kind, 'caught', 'a ball that has bounced cannot be caught');
});

test('a soft push is fielded for a dot and a ball cut off in the deep is worth a run', () => {
  const push = playOut(struck(30, 10, 0), SET);
  assert.equal(push.kind, 'fielded'); assert.equal(push.runs, 0);
  assert.equal(scoreBall({ hit: true, play: push }).call, 'Dot ball · ' + push.name);
  const deep = playOut(struck(60, 0, 0), SET);
  assert.equal(deep.kind, 'fielded'); assert.equal(deep.name, 'long-on'); assert.equal(deep.runs, 1);
  assert.deepEqual(scoreBall({ hit: true, play: deep }), { runs: 1, wicket: false, call: '1 run · long-on', kind: 'runs' });
  // Running: none before the first run is complete, then one more for every turn.
  assert.equal(runsFor(RUNNING.first - .01), 0); assert.equal(runsFor(RUNNING.first), 1);
  assert.equal(runsFor(RUNNING.first + RUNNING.next), 2); assert.equal(runsFor(60), RUNNING.most);
});

test('misses are dots, being bowled or playing on is a wicket, and each call is fixed', () => {
  assert.deepEqual(scoreBall(), { runs: 0, wicket: false, call: 'Dot ball', kind: 'dot' });
  assert.deepEqual(scoreBall({ bowled: true }), { runs: 0, wicket: true, call: 'Bowled', kind: 'out' });
  const d = createDelivery(SET, 42); d.p = { x: 0, y: .3, z: .9 }; d.v = { x: 0, y: 0, z: 9 }; d.hit = true; d.contactTime = d.time; d.contact = { x: .05, y: 0, edge: true, quality: .2 };
  const playedOn = playOut(d, SET);
  assert.equal(playedOn.kind, 'bowled'); assert.equal(scoreBall({ hit: true, play: playedOn }).wicket, true);
});

test('the live ball runs out exactly as it was played out, with no nets in a set field', () => {
  for (const [kmh, direction, elevation] of [[120, 35, 4], [100, 60, 10], [80, 0, -10], [110, -40, 25]]) {
    const live = struck(kmh, direction, elevation), play = playOut(live, SET);
    const events = [];
    while (live.time < play.t - 1e-9) events.push(...stepDelivery(live, SET, DT));
    assert.ok(!events.some(e => e.type === 'net'));
    for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(live.p[axis] - play.at[axis]) < 1e-9, `${kmh}/${direction}/${elevation}: ${axis}`);
  }
  // The same four in the nets: the side net still stops it and nothing else changes.
  const nets = struck(120, 35, 4, DEFAULTS), events = [];
  for (let i = 0; i < 480; i++) events.push(...stepDelivery(nets, DEFAULTS, DT));
  assert.ok(events.some(e => e.type === 'net')); assert.ok(Math.abs(nets.p.x) <= 2.87);
});

test('a ground ball in a set field settles and rolls to a stop on the outfield', () => {
  const d = struck(40, 20, -2);
  let rolling = 0;
  for (let i = 0; i < 240 * 10; i++) { stepDelivery(d, SET, DT); if (d.rolling) rolling++; }
  assert.ok(rolling > 0, 'it stops bouncing and rolls');
  assert.equal(Math.hypot(d.v.x, d.v.z), 0, 'and comes to rest');
  assert.ok(d.p.y < .07 && d.v.y === 0);
  assert.ok(OUTFIELD.roll > 0 && OUTFIELD.bounce < 1);
});

test('fielders chase: the taker runs onto the ball, two back up, none leave the field and all hold once it is dead', () => {
  const play = playOut(struck(60, 0, 0), SET), homes = fieldFor('right');
  assert.equal(play.chasers.length, 3); assert.equal(play.chasers[0].index, play.fielder);
  const before = fieldersAt(play, play.start, 'right');
  before.forEach((f, i) => { assert.equal(f.x, homes[i].x); assert.equal(f.z, homes[i].z); assert.equal(f.running, false); });
  let last = before;
  for (let t = play.start; t <= play.t + 1; t += .05) {
    const now = fieldersAt(play, t, 'right');
    now.forEach((f, i) => {
      assert.ok(rope(f) < BOUNDARY.radius, 'inside the rope');
      assert.ok(Math.hypot(f.x - last[i].x, f.z - last[i].z) <= FIELD[i].speed * .05 + 1e-9, 'no faster than the fielder runs');
      if (!play.chasers.some(c => c.index === i)) assert.deepEqual([f.x, f.z], [homes[i].x, homes[i].z], 'the rest hold their places');
    });
    last = now;
  }
  const taker = fieldersAt(play, play.t, 'right')[play.fielder];
  assert.ok(Math.hypot(taker.x - play.at.x, taker.z - play.at.z) <= FIELD[play.fielder].reach + 1e-9, 'the taker is within reach as it takes the ball');
  assert.deepEqual(fieldersAt(play, play.t + 3, 'right'), fieldersAt(play, play.t, 'right'), 'everyone holds once the ball is dead');
  assert.ok(runDistance(FIELD[3], FIELD[3].react) === 0 && runDistance(FIELD[3], 3) > runDistance(FIELD[3], 2));
  const leftPlay = playOut(struck(60, 0, 0, { ...SET, hand: 'left' }), { ...SET, hand: 'left' });
  assert.equal(leftPlay.kind, 'fielded');
  assert.ok(fieldersAt(leftPlay, leftPlay.t, 'left').every(f => Number.isFinite(f.x) && Number.isFinite(f.heading)));
});

test('real strokes against a seeded delivery end in dots, runs, fours, sixes and catches', () => {
  const outcomes = {};
  for (const [intent, lead, speed, duration] of [['grounded', .14, 100, .3], ['lofted', .14, 140, .3], ['grounded', .17, 140, .3], ['lofted', .13, 140, .18], ['lofted', .22, 140, .3]]) {
    const { d, config } = stroke({ intent, lead, speed, duration }), play = playOut(d, config);
    const call = scoreBall({ hit: true, play });
    outcomes[call.kind] = (outcomes[call.kind] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(outcomes).sort(), ['dot', 'four', 'out', 'runs', 'six']);
  const a = stroke(), b = stroke();
  assert.deepEqual(playOut(a.d, a.config), playOut(b.d, b.config), 'deterministic for a seed');
});
