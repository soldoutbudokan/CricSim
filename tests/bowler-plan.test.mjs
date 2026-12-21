import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, BOWLERS, PITCHES, createDelivery, stepDelivery } from '../dist/physics.js';
import { DIFFICULTIES, VARIATIONS, OVER, planOver, planBall, ballName, overPlans, isSpin } from '../dist/bowler-plan.js';

const PACE = Object.keys(BOWLERS).filter(b => !BOWLERS[b].turn), SPIN = Object.keys(BOWLERS).filter(b => BOWLERS[b].turn);
const LEVELS = Object.keys(DIFFICULTIES).filter(level => DIFFICULTIES[level].variations);
const setup = (extra = {}) => ({ ...DEFAULTS, speed: BOWLERS[extra.bowler ?? DEFAULTS.bowler].speed, ...extra });
// Fly a ball with no bat until it passes the stumps: where it bounced, its height
// at the popping crease (z = 0), when it got there and how it was called.
function fly(config, ball = null, seed = 42) {
  const d = createDelivery(config, seed, null, ball);
  let crease = null, result = null;
  for (let i = 0; i < 3000 && !result; i++) {
    const events = stepDelivery(d, config);
    if (crease === null && d.p.z >= 0) crease = { y: d.p.y, t: d.time };
    result = events.find(e => e.type === 'result')?.result ?? null;
  }
  return { d, crease, result };
}
const exact = kind => ({ kind, ...VARIATIONS[kind], lengthError: 0, lineError: 0 });
// The planner's own ball of a kind for this bowler, bowled exactly on its mark.
function onMark(config, kind) {
  for (let seed = 1; seed < 500; seed++) for (const ball of planOver({ ...config, difficulty: 'international' }, 0, seed))
    if (ball.kind === kind && !ball.missed) return { ...ball, lengthError: 0, lineError: 0 };
}

test('Practice is the default and bowls no plan, so every seed delivers exactly as before', () => {
  assert.equal(DEFAULTS.difficulty, 'practice');
  assert.equal(DIFFICULTIES.practice.variations, 0);
  for (const bowler of Object.keys(BOWLERS)) for (let n = 0; n < 24; n++) {
    assert.equal(planOver(setup({ bowler }), n, 99), null);
    assert.equal(planBall(setup({ bowler }), n, 99), null);
  }
  // No planned ball and an unplanned call are the same delivery; a stock ball
  // bowled on its mark differs only by being labelled.
  for (const length of ['good', 'mixed']) for (const line of ['off', 'mixed']) for (const speedSpread of ['none', 'mixed']) {
    const c = setup({ length, line, speedSpread });
    assert.deepEqual(createDelivery(c, 7, null, null), createDelivery(c, 7));
    const { kind, ...rest } = createDelivery(c, 7, null, { kind: 'stock', lengthError: 0, lineError: 0 });
    assert.equal(kind, 'stock'); assert.deepEqual(rest, createDelivery(c, 7));
  }
});

test('a bouncer climbs past the batter’s chest on a true deck, a damp one takes the sting out', () => {
  for (const bowler of PACE) for (const arm of ['right', 'left']) for (const hand of ['right', 'left']) {
    const c = setup({ bowler, arm, hand, pitch: 'hard' });
    const stock = fly(c), bouncer = fly(c, exact('bouncer'));
    assert.ok(Math.abs(bouncer.d.bounce.z - VARIATIONS.bouncer.length) < .3, `${bowler}: pitched at ${bouncer.d.bounce.z}`);
    assert.ok(bouncer.crease.y > 1.45 && bouncer.crease.y < 2.1, `${bowler}/${arm}/${hand}: ${bouncer.crease.y} m at the crease`);
    assert.ok(bouncer.crease.y > stock.crease.y + .8, 'well above a good-length ball');
    assert.notEqual(bouncer.result, 'Bowled', 'a bouncer goes over the stumps');
    assert.ok(Math.abs(bouncer.d.speed - stock.d.speed) < 1, 'bowled at the stock pace');
    // Aimed at the body: on the leg side of middle for either stance.
    assert.equal(Math.sign(bouncer.d.targetLine), hand === 'left' ? 1 : -1);
  }
  const hard = fly(setup({ pitch: 'hard' }), exact('bouncer')), soft = fly(setup({ pitch: 'soft' }), exact('bouncer'));
  assert.ok(soft.crease.y < hard.crease.y - .4, `damp ${soft.crease.y} vs hard ${hard.crease.y}`);
  for (const pitch of Object.keys(PITCHES)) assert.ok(fly(setup({ pitch }), exact('bouncer')).crease.y > .8, `${pitch}: still a short ball`);
});

test('a yorker lands at the batter’s feet and hits the stumps if left', () => {
  for (const bowler of ['fast', ...SPIN]) for (const arm of ['right', 'left']) for (const hand of ['right', 'left']) {
    const c = setup({ bowler, arm, hand, length: 'short' });
    const yorker = fly(c, onMark(c, 'yorker'));
    assert.ok(yorker.d.bounce.z > -1 && yorker.d.bounce.z < 0, `${bowler}: pitched at ${yorker.d.bounce.z}`);
    assert.ok(yorker.crease.y < .35, `${bowler}/${arm}/${hand}: ${yorker.crease.y} m at the crease`);
    assert.equal(yorker.result, 'Bowled', `${bowler}/${arm}/${hand} yorker left alone`);
  }
});

test('a slower ball keeps the length and comes out later; a flighted ball has more revolutions', () => {
  for (const bowler of Object.keys(BOWLERS)) for (const pitch of ['hard', 'dry']) {
    const c = setup({ bowler, pitch }), spin = isSpin(c);
    const pace = spin ? DIFFICULTIES.county.flight : DIFFICULTIES.county.slower;
    const stock = fly(c), slower = fly(c, { kind: 'slower', pace, spin: spin ? 1.15 : undefined, lengthError: 0, lineError: 0 });
    const ratio = slower.d.speed / stock.d.speed;
    assert.ok(Math.abs(ratio - pace) < .03, `${bowler}: ${ratio}`);
    assert.ok(Math.abs(slower.d.bounce.z - stock.d.bounce.z) < .3, `${bowler}: same length`);
    assert.ok(slower.crease.t > stock.crease.t + (spin ? .1 : .08), `${bowler}: ${Math.round((slower.crease.t - stock.crease.t) * 1000)} ms later`);
    if (spin) assert.ok(slower.d.spin > stock.d.spin);
  }
});

test('each level bowls its number of variations per over, set up by stock balls', () => {
  for (const difficulty of LEVELS) for (const bowler of Object.keys(BOWLERS)) for (let seed = 1; seed <= 40; seed++) for (let over = 0; over < 6; over++) {
    const c = setup({ bowler, difficulty }), balls = planOver(c, over, seed), level = DIFFICULTIES[difficulty];
    assert.equal(balls.length, OVER);
    assert.equal(balls.filter(b => b.kind !== 'stock').length, level.variations, `${difficulty}/${bowler}`);
    assert.equal(balls[0].kind, 'stock', 'the over opens with a stock ball');
    for (const [index, ball] of balls.entries()) {
      assert.equal(ball.index, index); assert.equal(ball.over, over);
      assert.ok(overPlans(c).some(plan => plan.name === ball.plan));
      assert.ok(Math.abs(ball.lengthError) <= level.scatter.length && Math.abs(ball.lineError) <= level.scatter.line);
      if (ball.kind === 'stock') { assert.equal(ball.length, undefined); assert.equal(ball.line, undefined); assert.equal(ball.pace, undefined); }
      assert.deepEqual(planBall(c, over * OVER + index, seed), ball);
    }
  }
});

test('the plan is built around its key ball: Club keeps that one, harder levels add to it', () => {
  for (const bowler of Object.keys(BOWLERS)) for (let over = 0; over < 8; over++) {
    const club = planOver(setup({ bowler, difficulty: 'club' }), over, 5), county = planOver(setup({ bowler, difficulty: 'county' }), over, 5), top = planOver(setup({ bowler, difficulty: 'international' }), over, 5);
    assert.equal(club[0].plan, top[0].plan, 'the same plan at every level for a seed');
    const key = club.findIndex(b => b.kind !== 'stock');
    assert.ok(key >= 2, `${bowler}: the key ball comes after at least two set-up balls`);
    assert.equal(county[key].kind, club[key].kind); assert.equal(top[key].kind, club[key].kind);
    for (const [i, ball] of county.entries()) if (ball.kind !== 'stock') assert.equal(top[i].kind, ball.kind);
  }
});

test('plans are seeded: the same session bowls the same overs, overs differ and every plan comes round', () => {
  for (const bowler of ['fast', 'offspin']) {
    const c = setup({ bowler, difficulty: 'county' }), plans = overPlans(c);
    assert.deepEqual(planOver(c, 3, 11), planOver(c, 3, 11));
    const names = Array.from({ length: plans.length }, (_, over) => planOver(c, over, 11)[0].plan);
    assert.equal(new Set(names).size, plans.length, 'each plan once before any repeats');
    const sessions = new Set(Array.from({ length: 20 }, (_, seed) => planOver(c, 0, seed).map(b => b.kind).join()));
    assert.ok(sessions.size > 1, 'different sessions open differently');
  }
});

test('pace bowlers use bouncers, yorkers and slower balls; spinners never bowl a bouncer', () => {
  const seen = { pace: new Set(), spin: new Set() };
  for (const bowler of Object.keys(BOWLERS)) for (let seed = 1; seed <= 20; seed++) for (let over = 0; over < 4; over++)
    for (const ball of planOver(setup({ bowler, difficulty: 'international' }), over, seed)) seen[isSpin(setup({ bowler })) ? 'spin' : 'pace'].add(ball.kind);
  assert.deepEqual([...seen.pace].sort(), ['bouncer', 'slower', 'stock', 'yorker']);
  assert.deepEqual([...seen.spin].sort(), ['slower', 'stock', 'yorker']);
  assert.equal(ballName({ kind: 'slower' }, setup({ bowler: 'legspin' })), 'Flighted ball');
  assert.equal(ballName({ kind: 'slower' }, setup()), 'Slower ball');
  assert.equal(ballName({ kind: 'yorker', missed: true }, setup()), 'Yorker · full toss');
  assert.equal(ballName(null, setup()), '');
});

test('harder levels hit their marks more often, scatter less and take more pace off', () => {
  const stats = {};
  for (const difficulty of LEVELS) {
    let variations = 0, missed = 0, scatter = 0, balls = 0;
    for (let seed = 1; seed <= 150; seed++) for (const ball of planOver(setup({ difficulty }), 0, seed)) {
      balls++; scatter += Math.abs(ball.lengthError);
      if (ball.kind !== 'stock') { variations++; if (ball.missed) missed++; }
    }
    stats[difficulty] = { miss: missed / variations, scatter: scatter / balls };
  }
  assert.ok(stats.club.miss > stats.county.miss && stats.county.miss > stats.international.miss, JSON.stringify(stats));
  assert.ok(stats.club.scatter > stats.county.scatter && stats.county.scatter > stats.international.scatter, JSON.stringify(stats));
  assert.ok(DIFFICULTIES.club.slower > DIFFICULTIES.county.slower && DIFFICULTIES.county.slower > DIFFICULTIES.international.slower);
  // A missed yorker is a full toss, a missed bouncer sits up wide, a missed slower ball keeps most of its pace.
  const c = setup({ difficulty: 'club' });
  const missed = kind => { for (let seed = 1; seed < 400; seed++) for (const ball of planOver(c, 0, seed)) if (ball.kind === kind && ball.missed) return ball; };
  const fullToss = fly(c, { ...missed('yorker'), lengthError: 0, lineError: 0 });
  assert.ok(fullToss.d.bounce.z > 0, 'a full toss reaches the crease on the full');
  const sitter = fly(c, { ...missed('bouncer'), lengthError: 0, lineError: 0 }), bouncer = fly(c, exact('bouncer'));
  assert.ok(sitter.crease.y < bouncer.crease.y && sitter.d.targetLine > 0, 'lower and wider');
  assert.ok(missed('slower').pace > DIFFICULTIES.club.slower);
});

test('every ball of a planned over reaches the stumps for every bowler, surface and stance', () => {
  for (const difficulty of LEVELS) for (const bowler of Object.keys(BOWLERS)) for (const pitch of Object.keys(PITCHES)) for (const hand of ['right', 'left']) {
    const c = setup({ bowler, pitch, hand, difficulty });
    for (const ball of planOver(c, 1, 3)) {
      const { d, result } = fly(c, ball, 17);
      assert.ok(result, `${difficulty}/${bowler}/${pitch}/${ball.kind} never reached the stumps`);
      for (const k of ['x', 'y', 'z']) assert.ok(Number.isFinite(d.p[k]));
      assert.equal(d.kind, ball.kind);
      assert.ok(d.speed > BOWLERS[bowler].speed * .7 && d.speed < BOWLERS[bowler].speed * 1.12, `${bowler} ${ball.kind}: ${d.speed}`);
    }
  }
});
