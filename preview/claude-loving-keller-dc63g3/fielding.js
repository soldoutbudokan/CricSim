// A set field around the nets ground: where each fielder stands, how a struck
// ball is played out (dot, runs, four, six or a catch) and where the fielders
// are while they chase it. Pure and deterministic: the play-out runs the same
// physics steps the live ball does, so the ball the player watches is the ball
// that is scored. Metres; +z runs from the bowler towards the batter, and for a
// right-handed batter the off side is +x (the field mirrors for a left-hander).
import { DT, stepDelivery } from './physics.js?v=32d2554545702e4b';

// The rope: a circle about the middle of the pitch. Straight it is about 40 m
// from the bat, square about 30. The scene moves the pavilion, the shed, the
// sight screen and the floodlights out beyond it.
export const BOUNDARY = { x: 0, z: -8.84, radius: 31 };
// With the set field up, everything around the lanes (sight screen, buildings,
// floodlights, fence) stands this many times further from the batter's eye and is
// that much larger, so the view from the crease is the same over a bigger ground.
export const SURROUNDS = { x: 0, z: 1.2, scale: 1.55 };
// Batters' stumps at each end, for the throw back.
const ENDS = [{ x: 0, z: 1.22 }, { x: 0, z: -18.9 }];
const OUTFIELDER = { react: .35, speed: 7, accel: 6, reach: 1.2, catchHeight: 2.3 };
export const FIELD = [
  { name: 'wicketkeeper', x: .3, z: 4.6, react: .1, speed: 3.5, accel: 12, reach: 1.6, catchHeight: 2.1 },
  { name: 'slip', x: 1.5, z: 5.4, react: .15, speed: 3.5, accel: 12, reach: 1.4, catchHeight: 2.1 },
  { name: 'deep point', x: 25, z: -2 },
  { name: 'cover', x: 13, z: -8 },
  { name: 'mid-off', x: 6, z: -16 },
  { name: 'long-off', x: 14, z: -32 },
  { name: 'long-on', x: -11, z: -34 },
  { name: 'midwicket', x: -13, z: -7 },
  { name: 'deep square leg', x: -25, z: 0 },
  { name: 'fine leg', x: -13, z: 14 },
].map(f => ({ ...OUTFIELDER, ...f }));
// Running between the wickets and getting the ball back: the first run takes
// 3.2 s from the shot, each one after it 2.8 s; a fielder takes a second to
// gather and release, and throws at 25 m/s to the nearer end.
export const RUNNING = { first: 3.2, next: 2.8, gather: 1, throw: 25, most: 4 };
// Once the ball has bounced a fielder can stop it below this height; a play
// is followed for at most LONGEST seconds after the shot.
const STOP_HEIGHT = 1;
const LONGEST = 10;

export function fieldFor(hand = 'right') {
  const side = hand === 'left' ? -1 : 1;
  return FIELD.map(f => ({ ...f, x: f.x * side }));
}
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const ropeDistance = p => Math.hypot(p.x - BOUNDARY.x, p.z - BOUNDARY.z);
// A point on the line from the middle out to p, pulled `inside` metres in from the rope.
function insideRope(p, inside) {
  const r = ropeDistance(p), keep = Math.min(1, (BOUNDARY.radius - inside) / Math.max(r, 1e-9));
  return { x: BOUNDARY.x + (p.x - BOUNDARY.x) * keep, z: BOUNDARY.z + (p.z - BOUNDARY.z) * keep };
}
// How far a fielder has run `t` seconds after the shot: nothing while reacting,
// then accelerating to top speed.
export function runDistance(f, t) {
  const tau = Math.max(0, t - f.react), build = f.speed / f.accel;
  return tau < build ? .5 * f.accel * tau * tau : .5 * f.speed * build + f.speed * (tau - build);
}
export function runsFor(elapsed) {
  if (elapsed < RUNNING.first) return 0;
  return Math.min(RUNNING.most, 1 + Math.floor((elapsed - RUNNING.first) / RUNNING.next));
}

// Play out a ball from the moment it leaves the bat. Returns what happened and
// when (in delivery time), where, who was involved, and who chases it.
export function playOut(d, config) {
  const field = fieldFor(config.hand), ball = structuredClone({ ...d, path: [] });
  const start = ball.contactTime ?? ball.time, bounced = ball.bounces;
  let end = null;
  while (!end && ball.time - start < LONGEST) {
    const events = stepDelivery(ball, config, DT);
    const t = ball.time, p = ball.p, airborne = ball.bounces === bounced && !ball.rolling;
    if (events.some(e => e.type === 'result' && e.result === 'Bowled')) { end = { kind: 'bowled', t, at: { ...p }, fielder: -1 }; break; }
    if (ropeDistance(p) >= BOUNDARY.radius) { end = { kind: airborne ? 'six' : 'four', t, at: { ...p }, fielder: -1 }; break; }
    let best = -1, bestGap = Infinity;
    for (let i = 0; i < field.length; i++) {
      const f = field[i], gap = flat(f, p) - f.reach - runDistance(f, t - start);
      const takeable = airborne ? p.y <= f.catchHeight : p.y <= STOP_HEIGHT;
      if (takeable && gap <= 0 && gap < bestGap) { best = i; bestGap = gap; }
    }
    if (best >= 0) end = { kind: airborne ? 'caught' : 'fielded', t, at: { ...p }, fielder: best };
  }
  // A ball nobody reached in ten seconds is still a dead ball where it stopped.
  end ??= { kind: 'fielded', t: ball.time, at: { ...ball.p }, fielder: field.reduce((b, f, i) => flat(f, ball.p) < flat(field[b], ball.p) ? i : b, 0) };
  let runs = 0;
  if (end.kind === 'four') runs = 4;
  else if (end.kind === 'six') runs = 6;
  else if (end.kind === 'fielded') {
    const throwBack = Math.min(...ENDS.map(e => flat(e, end.at))) / RUNNING.throw;
    runs = runsFor(end.t - start + RUNNING.gather + throwBack);
  }
  // Who runs: the fielder who takes it runs onto the ball; the two others
  // nearest the spot back up and stop a few metres short. At the rope the two
  // nearest chase it to the boundary and stop inside it.
  const spot = end.kind === 'four' || end.kind === 'six' ? insideRope(end.at, 1.5) : insideRope(end.at, .5);
  const order = field.map((f, i) => i).filter(i => i !== end.fielder).sort((a, b) => flat(field[a], spot) - flat(field[b], spot));
  const chasers = [];
  if (end.fielder >= 0) chasers.push({ index: end.fielder, target: spot, short: 0 });
  if (end.kind !== 'bowled') for (const i of order.slice(0, 2)) chasers.push({ index: i, target: spot, short: end.fielder >= 0 ? 3 : 0 });
  return { ...end, start, runs, wicket: end.kind === 'caught', name: end.fielder >= 0 ? field[end.fielder].name : null, chasers };
}

// Where every fielder is at delivery time t: at home, facing the batter, until
// the ball is struck; a chaser then runs from home towards its target once it
// has reacted, and stops there (or `short` of it) when it arrives or the ball is dead.
export function fieldersAt(play, t, hand = 'right') {
  const field = fieldFor(hand);
  return field.map((f, i) => {
    const facing = Math.atan2(-f.x, -f.z);
    const chase = play?.chasers.find(c => c.index === i);
    if (!chase) return { x: f.x, z: f.z, heading: facing, stride: 0, running: false };
    const dx = chase.target.x - f.x, dz = chase.target.z - f.z, length = Math.hypot(dx, dz);
    const room = Math.max(0, length - chase.short);
    const ran = Math.min(room, runDistance(f, Math.min(t, play.t) - play.start));
    const k = length > 0 ? ran / length : 0;
    return { x: f.x + dx * k, z: f.z + dz * k, heading: ran > 0 ? Math.atan2(dx, dz) : facing, stride: ran, running: ran > 0 && ran < room && t < play.t };
  });
}

// What the umpire signals and the scorer writes for one ball in a set field.
export function scoreBall({ bowled = false, hit = false, play = null } = {}) {
  if (bowled || play?.kind === 'bowled') return { runs: 0, wicket: true, call: 'Bowled', kind: 'out' };
  if (!hit || !play) return { runs: 0, wicket: false, call: 'Dot ball', kind: 'dot' };
  if (play.kind === 'caught') return { runs: 0, wicket: true, call: 'Caught at ' + play.name, kind: 'out' };
  if (play.kind === 'six') return { runs: 6, wicket: false, call: 'Six', kind: 'six' };
  if (play.kind === 'four') return { runs: 4, wicket: false, call: 'Four', kind: 'four' };
  if (play.runs === 0) return { runs: 0, wicket: false, call: 'Dot ball · ' + play.name, kind: 'dot' };
  return { runs: play.runs, wicket: false, call: `${play.runs} run${play.runs === 1 ? '' : 's'} · ${play.name}`, kind: 'runs' };
}
