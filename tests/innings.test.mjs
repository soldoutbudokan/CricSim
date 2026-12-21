import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../dist/physics.js';
import { BOUNDARY } from '../dist/fielding.js';
import { LOG_LIMIT, MAP, addEntry, advice, entryFor, mapPoint, strokeOffset, summarise, timingX, wheelEnd, wheelPoint } from '../dist/innings.js';

const stroke = (ms, extra = {}) => ({ attempted: true, committed: true, cancelled: false, defending: false, mode: 'flow', elapsed: .1 + ms / 1000, idealContactTime: .1, name: 'Straight drive', ...extra });
const hit = (ms, x = 0) => ({ hit: true, speed: 140.4, exitSpeed: 99.6, stroke: stroke(ms), contact: { x }, bounce: { x: .1, y: 0, z: -4 } });
const four = { runs: 4, wicket: false, call: 'Four', kind: 'four' }, dot = { runs: 0, wicket: false, call: 'Dot ball', kind: 'dot' }, caught = { runs: 0, wicket: true, call: 'Caught at cover', kind: 'out' };
const entries = (n, ms, x, call = four, config = DEFAULTS) => Array.from({ length: n }, (_, i) => entryFor(i + 1, hit(ms, x), config, call, { at: { x: 5, z: -20 } }));

test('timing is read only from attacking strokes with a fixed ideal moment', () => {
  assert.equal(strokeOffset(stroke(42)), 42); assert.equal(strokeOffset(stroke(-30)), -30);
  for (const none of [null, { attempted: false }, stroke(0, { defending: true }), stroke(0, { cancelled: true }), stroke(0, { mode: 'manual' })]) assert.equal(strokeOffset(none), null);
});

test('an entry records the ball, mirrors the line for a left-hander and leaves a leave blank', () => {
  const e = entryFor(3, hit(10, .02), DEFAULTS, four, { at: { x: 1, z: -30 } });
  assert.deepEqual([e.number, e.speed, e.exit, e.runs, e.offset, e.across], [3, 140, 100, 4, 10, .02]);
  assert.equal(entryFor(1, hit(0, .02), { ...DEFAULTS, hand: 'left' }, four).across, -.02);
  const left = entryFor(1, { hit: false, speed: 130, stroke: { attempted: false }, miss: { x: .3 } }, DEFAULTS, dot);
  assert.deepEqual([left.shot, left.offset, left.across, left.end], ['Leave', null, null, null]);
});

test('the summary adds up and the log is bounded', () => {
  const s = summarise([...entries(2, 0, 0), ...entries(1, 60, 0, dot), ...entries(1, 0, 0, caught)]);
  assert.deepEqual([s.balls, s.runs, s.wickets, s.dots, s.boundaries, s.strikeRate, s.onTime], [4, 8, 1, 1, 2, 200, 75]);
  assert.equal(summarise([]).onTime, null);
  const log = []; for (const e of entries(LOG_LIMIT + 5, 0, 0)) addEntry(log, e);
  assert.equal(log.length, LOG_LIMIT); assert.equal(log[0].number, 6);
});

test('advice names the largest habit: timing first, then line, then catches', () => {
  assert.match(advice(entries(2, 60, 0)), /Play a few strokes/);
  assert.match(advice(entries(6, 40, .04)), /early: 40 ms.*longer before the push/);
  assert.match(advice(entries(6, -40, 0), 'standard'), /late: 40 ms.*the click sooner/);
  assert.match(advice(entries(6, 5, .03)), /outside half.*3 cm further to the off side/);
  assert.match(advice(entries(6, 5, -.03)), /inside half.*leg side/);
  assert.match(advice(entries(6, 0, 0, caught)), /catches/);
  assert.match(advice(entries(6, 0, 0)), /gaps/);
});

test('chart positions stay inside their frames and keep their directions', () => {
  const far = wheelEnd({ end: { x: 200, z: -200 } }), middle = wheelPoint(BOUNDARY);
  assert.ok(Math.hypot(far.x - 100, far.y - 100) <= 94 + 1e-9); assert.deepEqual(middle, { x: 100, y: 100 });
  assert.ok(wheelPoint({ x: 5, z: 0 }).x > 100 && wheelPoint({ x: 0, z: -30 }).y < 100, 'off side right, bowler at the top');
  assert.equal(wheelEnd({ end: null }), null);
  assert.ok(mapPoint({ x: 0, z: -7 }).y < mapPoint({ x: 0, z: -2 }).y, 'fuller is nearer the stumps');
  for (const p of [mapPoint({ x: 9, z: 9 }), mapPoint({ x: -9, z: -40 })]) assert.ok(p.x >= 0 && p.x <= MAP.width && p.y >= 0 && p.y <= MAP.height);
  assert.ok(timingX(-50) < timingX(0) && timingX(0) < timingX(50)); assert.equal(timingX(9999), 294);
});
