// Run chases: a target, a number of balls, wickets in hand and an attack that
// changes every over. Pure and deterministic for a seed; the game asks for the
// next ball's conditions and hands back the scored call.
import { random } from './physics.js?v=a4d856b168ec6516';

export const OVER = 6;
// Each bowler in an attack has a plan: how often each length and line comes up.
const SCATTER = .07;
const PLANS = {
  hittable: { length: { full: 4, good: 5, short: 1 }, line: { middle: 5, off: 5 } },
  tight: { length: { good: 7, full: 2, short: 1 }, line: { off: 7, middle: 2, wide: 1 } },
  attack: { length: { good: 5, full: 3, short: 2 }, line: { off: 5, middle: 3, leg: 1, wide: 1 } },
  hostile: { length: { good: 4, short: 4, yorker: 1, full: 1 }, line: { off: 4, middle: 4, wide: 1 } },
  death: { length: { yorker: 5, full: 3, short: 2 }, line: { middle: 4, off: 4, wide: 2 } },
  spin: { length: { good: 6, full: 3, short: 1 }, line: { off: 5, middle: 4, wide: 1 } },
};
// In order of difficulty. All are open from the start; stars, best score and attempts are kept for each.
export const CHASES = [
  { id: 'village', name: 'Village green', note: 'Gentle pace, straight and full.', target: 8, balls: 12, wickets: 3,
    ground: { pitch: 'hard', weather: 'clear', wind: 0, age: 20 },
    attack: [{ bowler: 'fast', speed: 120, plan: 'hittable' }, { bowler: 'outswing', speed: 108, plan: 'hittable' }] },
  { id: 'sunday', name: 'Sunday league', note: 'A bit of swing, then some spin.', target: 17, balls: 18, wickets: 3,
    ground: { pitch: 'hard', weather: 'clear', wind: 5, age: 10 },
    attack: [{ bowler: 'outswing', speed: 118, plan: 'tight' }, { bowler: 'offspin', speed: 80, plan: 'spin' }, { bowler: 'fast', speed: 126, plan: 'tight' }] },
  { id: 'lights', name: 'Under lights', note: 'Quicker, and the leg-spinner has two overs.', target: 26, balls: 24, wickets: 3,
    ground: { pitch: 'hard', weather: 'evening', wind: 0, age: 6 },
    attack: [{ bowler: 'fast', speed: 136, plan: 'attack' }, { bowler: 'legspin', speed: 80, plan: 'spin' }, { bowler: 'inswing', arm: 'left', speed: 128, plan: 'attack' }, { bowler: 'legspin', speed: 82, plan: 'spin' }] },
  { id: 'green', name: 'Green seamer', note: 'Cloud, grass and a new ball.', target: 30, balls: 24, wickets: 2,
    ground: { pitch: 'green', weather: 'overcast', wind: 8, age: 1 },
    attack: [{ bowler: 'outswing', speed: 134, plan: 'tight' }, { bowler: 'fast', speed: 142, plan: 'attack' }, { bowler: 'inswing', speed: 132, plan: 'attack' }, { bowler: 'fast', speed: 144, plan: 'hostile' }] },
  { id: 'turner', name: 'Fifth-day turner', note: 'Dry, cracked and spinning both ways.', target: 21, balls: 30, wickets: 3,
    ground: { pitch: 'dry', weather: 'clear', wind: 0, age: 55 },
    attack: [{ bowler: 'offspin', speed: 84, plan: 'spin' }, { bowler: 'legspin', speed: 80, plan: 'spin' }, { bowler: 'offspin', arm: 'left', speed: 86, plan: 'spin' }, { bowler: 'legspin', speed: 84, wicket: 'around', plan: 'spin' }, { bowler: 'fast', speed: 138, plan: 'death' }] },
  { id: 'final', name: 'The final', note: 'Express pace, yorkers at the end.', target: 64, balls: 30, wickets: 3,
    ground: { pitch: 'hard', weather: 'evening', wind: 0, age: 4 },
    attack: [{ bowler: 'fast', speed: 148, plan: 'attack' }, { bowler: 'outswing', speed: 138, plan: 'attack' }, { bowler: 'legspin', speed: 86, plan: 'spin' }, { bowler: 'fast', arm: 'left', speed: 146, wicket: 'around', plan: 'hostile' }, { bowler: 'fast', speed: 152, plan: 'death' }] },
];
export const chaseById = id => CHASES.find(c => c.id === id) ?? null;

export function createChase(level, seed = 1) {
  return { level, seed: seed >>> 0, runs: 0, wickets: 0, balls: 0, overs: [[]], status: 'live', slowest: 1 };
}
function pick(weights, roll) {
  const entries = Object.entries(weights);
  let left = roll * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [value, weight] of entries) if ((left -= weight) < 0) return value;
  return entries.at(-1)[0];
}
export const bowlerFor = chase => chase.level.attack[Math.min(chase.level.attack.length - 1, Math.floor(chase.balls / OVER))];
// The next ball's conditions, to lay over the player's own settings. The same
// chase and ball number always give the same ball to bowl.
export function chaseConditions(chase) {
  const b = bowlerFor(chase), rng = random(chase.seed + chase.balls * 7919 + 13), plan = PLANS[b.plan];
  return { ...chase.level.ground, field: 'set', bowler: b.bowler, speed: b.speed, arm: b.arm ?? 'right', wicket: b.wicket ?? 'over',
    speedSpread: 'natural', scatter: SCATTER, length: pick(plan.length, rng()), line: pick(plan.line, rng()) };
}
export const ballsLeft = chase => chase.level.balls - chase.balls;
export const runsNeeded = chase => Math.max(0, chase.level.target - chase.runs);
export const wicketsLeft = chase => chase.level.wickets - chase.wickets;

// Score one ball. `timeScale` is the simulation speed it was faced at.
export function recordBall(chase, call, timeScale = 1) {
  if (chase.status !== 'live') return chase;
  chase.balls++; chase.runs += call.runs; if (call.wicket) chase.wickets++;
  chase.slowest = Math.min(chase.slowest, timeScale);
  chase.overs.at(-1).push(call.wicket ? 'W' : String(call.runs));
  if (runsNeeded(chase) === 0) chase.status = 'won';
  else if (wicketsLeft(chase) <= 0 || ballsLeft(chase) <= 0) chase.status = 'lost';
  else if (chase.balls % OVER === 0) chase.overs.push([]);
  return chase;
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export function equation(chase) {
  if (chase.status === 'won') return 'Won';
  if (chase.status === 'lost') return 'Lost';
  return `${runsNeeded(chase)} off ${ballsLeft(chase)}`;
}
// One star for a win, two for a win with every ball faced in real time, three
// for one of those without losing a wicket or with an over to spare.
export function starsFor(chase) {
  if (chase.status !== 'won') return 0;
  if (chase.slowest < 1) return 1;
  return chase.wickets === 0 || ballsLeft(chase) >= OVER ? 3 : 2;
}
export function verdict(chase) {
  const need = runsNeeded(chase);
  if (chase.status === 'won') return { title: 'Chased down', detail: `Won by ${plural(wicketsLeft(chase), 'wicket')} with ${plural(ballsLeft(chase), 'ball')} to spare.` };
  if (chase.status === 'lost') {
    const how = wicketsLeft(chase) <= 0 ? `All out with ${plural(ballsLeft(chase), 'ball')} left` : 'Out of balls';
    return { title: 'Fell short', detail: `${how}, ${plural(need, 'run')} short of the target.` };
  }
  return { title: `Need ${equation(chase)}`, detail: `${plural(wicketsLeft(chase), 'wicket')} in hand.` };
}

// Saved results: the best stars and score for each chase.
export function readRecords(saved) {
  const records = {};
  if (saved && typeof saved === 'object') for (const { id } of CHASES) {
    const r = saved[id];
    if (r && typeof r === 'object') records[id] = { stars: Math.max(0, Math.min(3, Math.floor(Number(r.stars) || 0))), best: Math.max(0, Math.floor(Number(r.best) || 0)), played: Math.max(0, Math.floor(Number(r.played) || 0)) };
  }
  return records;
}
export function saveResult(records, chase) {
  const old = records[chase.level.id] ?? { stars: 0, best: 0, played: 0 };
  records[chase.level.id] = { stars: Math.max(old.stars, starsFor(chase)), best: Math.max(old.best, chase.runs), played: old.played + 1 };
  return records;
}
