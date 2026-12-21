// The bowler's plan for an over: stock balls that set the batter up, then the
// bouncer, yorker or slower ball the plan was built around. The stock ball is
// whatever the conditions describe (length, line, pace); a variation replaces
// the length, the line or the pace, and is handed to createDelivery as a
// planned ball. Plans are seeded per session and per over, so a seed always
// bowls the same over. Practice, the default, has no plan at all: every ball is
// the stock ball, exactly as before plans existed.
import { BOWLERS, random } from './physics.js?v=523d03242154c119';

export const OVER = 6;
// variations: how many of the plan's variations he bowls in an over (the rest
// become stock balls, keeping the ones the plan is built around).
// scatter: how far any ball, stock or not, can stray from its mark (metres of
// length and of line either way). miss: the chance a variation goes wrong (a
// yorker that becomes a full toss, a bouncer that sits up wide, a slower ball
// with little taken off). slower and flight: the pace a pace bowler's slower
// ball and a spinner's flighted ball keep.
export const DIFFICULTIES = {
  practice: { name: 'Practice', variations: 0, description: 'Bowls exactly what you set: the same length, line and pace every ball, with no plan.' },
  club: { name: 'Club', variations: 1, scatter: { length: .5, line: .1 }, miss: .3, slower: .86, flight: .9, description: 'One surprise an over, and the odd ball strays from its mark.' },
  county: { name: 'County', variations: 2, scatter: { length: .3, line: .06 }, miss: .15, slower: .8, flight: .87, description: 'Works you over: stock balls set you up for two variations an over.' },
  international: { name: 'International', variations: 3, scatter: { length: .15, line: .03 }, miss: .06, slower: .76, flight: .84, description: 'Three variations an over, on the spot, with a bigger change of pace.' },
};
// Where each variation is aimed, in the units of physics.js: length is the
// bounce point along the pitch (0 is the batter's popping crease), line is
// across it for a right-hander (positive is the off side).
export const VARIATIONS = {
  // Pitched short enough to pass a right-hander's head on a hard deck, at the body.
  bouncer: { length: -9.0, line: -.1 },
  // At the base of the stumps.
  yorker: { length: -.65, line: 0 },
};
const MISSED = {
  bouncer: { length: -7.6, line: .32 },
  yorker: { length: .5 },
};
// Each entry is a ball of the over; `kind:rank` marks a variation, rank 1 being
// the ball the plan is built around. The first ball is always a stock ball.
const PACE_PLANS = [
  { name: 'Push back, then york', balls: ['stock', 'stock', 'bouncer:2', 'stock', 'slower:3', 'yorker:1'] },
  { name: 'Fourth stump, then the slower ball', balls: ['stock', 'stock', 'yorker:3', 'bouncer:2', 'stock', 'slower:1'] },
  { name: 'The short-ball barrage', balls: ['stock', 'bouncer:3', 'stock', 'slower:2', 'bouncer:1', 'stock'] },
  { name: 'Take pace off, then rush him', balls: ['stock', 'stock', 'slower:2', 'stock', 'bouncer:1', 'yorker:3'] },
];
// Spinners have no bouncer: the slower ball is tossed up, the yorker fired in.
const SPIN_PLANS = [
  { name: 'Flight and dip', balls: ['stock', 'stock', 'slower:1', 'stock', 'yorker:3', 'slower:2'] },
  { name: 'Draw him forward, then fire it in', balls: ['stock', 'slower:2', 'stock', 'stock', 'yorker:1', 'slower:3'] },
  { name: 'Tie him down, then toss it up', balls: ['stock', 'stock', 'yorker:2', 'slower:3', 'slower:1', 'stock'] },
];
const parse = entry => { const [kind, rank] = entry.split(':'); return { kind, rank: Number(rank) || 0 }; };
export const isSpin = config => Boolean(BOWLERS[config.bowler]?.turn);
export function overPlans(config) { return isSpin(config) ? SPIN_PLANS : PACE_PLANS; }

// The six balls of one over, or null when the level has no plan. `over` counts
// from 0; the plan for each over comes from a seeded shuffle of the bowler's
// plans, so consecutive overs differ until every plan has been bowled.
export function planOver(config, over, seed) {
  const level = DIFFICULTIES[config.difficulty];
  if (!level?.variations) return null;
  const plans = overPlans(config), spin = isSpin(config);
  const cycle = Math.floor(over / plans.length), order = plans.map((_, i) => i);
  const shuffle = random((seed ^ Math.imul(cycle + 1, 0x2545F491)) >>> 0);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(shuffle() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const plan = plans[order[over % plans.length]];
  const rng = random((seed ^ Math.imul(over + 1, 0x9E3779B1)) >>> 0);
  return plan.balls.map((entry, index) => {
    const planned = parse(entry);
    const kind = planned.rank && planned.rank <= level.variations ? planned.kind : 'stock';
    // Three draws for every ball, so the scatter of one ball never depends on
    // what the balls before it were.
    const missed = rng() < level.miss, lengthError = (rng() * 2 - 1) * level.scatter.length, lineError = (rng() * 2 - 1) * level.scatter.line;
    const ball = { kind, over, index, plan: plan.name, missed: kind !== 'stock' && missed, lengthError, lineError };
    if (kind === 'slower') {
      // A flighted ball also carries more revolutions; a slower ball that goes
      // wrong has little pace taken off it.
      ball.pace = ball.missed ? .94 : spin ? level.flight : level.slower;
      if (spin) ball.spin = 1.15;
    } else if (kind !== 'stock') {
      Object.assign(ball, VARIATIONS[kind], ball.missed ? MISSED[kind] : null);
      // A spinner fires his yorker in flatter and quicker, with less on it.
      if (spin) { ball.pace = 1.06; ball.spin = .6; }
    }
    return ball;
  });
}
// The planned ball for the nth delivery (from 0) of a spell, or null.
export function planBall(config, n, seed) {
  return planOver(config, Math.floor(n / OVER), seed)?.[n % OVER] ?? null;
}
// What the result card calls the ball.
export function ballName(ball, config) {
  if (!ball) return '';
  const spin = isSpin(config);
  if (ball.kind === 'slower') return spin ? (ball.missed ? 'Flighted · barely' : 'Flighted ball') : ball.missed ? 'Slower ball · little off it' : 'Slower ball';
  if (ball.kind === 'bouncer') return ball.missed ? 'Bouncer · sat up wide' : 'Bouncer';
  if (ball.kind === 'yorker') return ball.missed ? 'Yorker · full toss' : 'Yorker';
  return 'Stock ball';
}
