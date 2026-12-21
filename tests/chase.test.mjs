import test from 'node:test';
import assert from 'node:assert/strict';
import { BOWLERS, DEFAULTS, PITCHES, createDelivery } from '../dist/physics.js';
import { CHASES, OVER, bowlerFor, chaseById, chaseConditions, createChase, equation, readRecords, recordBall, saveResult, starsFor, verdict } from '../dist/chase.js';

const ball = (runs = 0, wicket = false) => ({ runs, wicket });
const play = (level, calls, scale) => { const c = createChase(level, 9); for (const call of calls) recordBall(c, call, scale); return c; };
const level = chaseById('village');

test('every chase is well formed, winnable on paper and has a bowler for each over', () => {
  assert.equal(new Set(CHASES.map(c => c.id)).size, CHASES.length);
  for (const c of CHASES) {
    assert.equal(c.balls % OVER, 0); assert.equal(c.attack.length, c.balls / OVER, c.id);
    assert.ok(c.target > 0 && c.target < c.balls * 6 && c.wickets >= 1);
    assert.ok(PITCHES[c.ground.pitch]);
    for (const b of c.attack) assert.ok(b.speed >= BOWLERS[b.bowler].min && b.speed <= BOWLERS[b.bowler].max, `${c.id}: ${b.bowler} at ${b.speed}`);
  }
});

test('each ball’s conditions are legal, repeatable for a seed, vary, and change bowler with the over', () => {
  for (const l of CHASES) {
    const a = createChase(l, 42), b = createChase(l, 42), seen = new Set();
    for (let i = 0; i < l.balls; i++) {
      const c = chaseConditions(a); assert.deepEqual(c, chaseConditions(b));
      assert.equal(c.field, 'set'); assert.equal(c.bowler, l.attack[Math.floor(i / OVER)].bowler);
      assert.ok(['yorker', 'full', 'good', 'short'].includes(c.length) && ['leg', 'middle', 'off', 'wide'].includes(c.line));
      assert.ok(Number.isFinite(createDelivery({ ...DEFAULTS, ...c }, i).v.x)); seen.add(c.length + c.line);
      a.balls++; b.balls++;
    }
    assert.ok(seen.size >= 3, `${l.id} mixes it up: ${seen.size}`);
    assert.ok(bowlerFor(a), 'still a bowler to name once the balls have run out');
  }
});

test('scatter moves only the line and length of a seed', () => {
  const plain = createDelivery(DEFAULTS, 42), scattered = createDelivery({ ...DEFAULTS, scatter: .07 }, 42);
  assert.notEqual(plain.targetLine, scattered.targetLine); assert.notEqual(plain.length, scattered.length);
  for (const key of ['seam', 'swing', 'turn', 'seamNoise', 'bounceNoise']) assert.equal(plain[key], scattered[key]);
  assert.ok(Math.abs(scattered.targetLine - plain.targetLine) <= .14 + 1e-9);
});

test('a chase is won on reaching the target, lost on the last wicket or ball, and closed after that', () => {
  const won = play(level, [ball(4), ball(4)]);
  assert.equal(won.status, 'won'); assert.equal(equation(won), 'Won'); assert.match(verdict(won).detail, /3 wickets with 10 balls/);
  recordBall(won, ball(6)); assert.equal(won.runs, 8, 'nothing is scored once it is over');
  const out = play(level, [ball(0, true), ball(1), ball(0, true), ball(0, true)]);
  assert.equal(out.status, 'lost'); assert.match(verdict(out).detail, /All out with 8 balls left, 7 runs short/);
  const slow = play(level, Array(12).fill(ball()));
  assert.equal(slow.status, 'lost'); assert.match(verdict(slow).detail, /Out of balls, 8 runs short/);
  assert.equal(play(level, [...Array(11).fill(ball()), ball(6)]).status, 'lost');
  const live = play(level, Array(6).fill(ball(1)));
  assert.equal(equation(live), '2 off 6'); assert.deepEqual(live.overs, [['1', '1', '1', '1', '1', '1'], []]);
});

test('stars reward a win, real time, and wickets or an over in hand', () => {
  assert.equal(starsFor(play(level, Array(12).fill(ball()))), 0);
  assert.equal(starsFor(play(level, [ball(4), ball(4)], .5)), 1);
  const scrape = [ball(0, true), ...Array(6).fill(ball()), ball(4), ball(4)];
  assert.equal(starsFor(play(level, scrape)), 2);
  assert.equal(starsFor(play(level, [...Array(10).fill(ball()), ball(6), ball(6)])), 3);
  assert.equal(starsFor(play(level, [ball(0, true), ball(4), ball(4)])), 3);
});

test('records keep the best result, survive a round trip and ignore damaged data', () => {
  const records = readRecords(null);
  saveResult(records, play(level, [ball(4), ball(4)])); saveResult(records, play(level, Array(12).fill(ball())));
  assert.deepEqual(records.village, { stars: 3, best: 8, played: 2 });
  assert.deepEqual(readRecords(JSON.parse(JSON.stringify(records))), records);
  assert.deepEqual(readRecords({ village: { stars: 99, best: 'x', played: -2 }, unknown: { stars: 3 }, final: 7 }), { village: { stars: 3, best: 0, played: 0 } });
});
