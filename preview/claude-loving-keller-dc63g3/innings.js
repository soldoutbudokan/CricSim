// The session sheet: a log of the balls faced and what it says about the batting.
// Everything here is plain data worked out from finished deliveries; the game
// draws it. Metres and milliseconds; +x is the off side for a right-hander.
import { BOUNDARY } from './fielding.js?v=32d2554545702e4b';
import { clamp } from './physics.js?v=32d2554545702e4b';

export const LOG_LIMIT = 120;
// Within this of the ideal moment a stroke counts as on time, the same limit the result card uses.
export const ON_TIME = 35;
const TIMED = new Set(['flow', 'standard']);
const median = values => { const s = [...values].sort((a, b) => a - b), m = s.length >> 1; return s.length ? s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 : null; };

// How far from the ideal moment a stroke met (or passed) the ball: + early, − late.
export function strokeOffset(stroke) {
  if (!stroke?.attempted || stroke.defending || !stroke.committed || stroke.cancelled || !TIMED.has(stroke.mode)) return null;
  const ms = (stroke.elapsed - stroke.idealContactTime) * 1000;
  return Number.isFinite(ms) ? Math.round(ms) : null;
}
// One finished ball. `play` is how a struck ball was fielded, or in the nets how
// it would have been; `call` is the scored outcome of the same.
export function entryFor(number, delivery, config, call, play = null, played = delivery.hit) {
  const side = config.hand === 'left' ? -1 : 1, offset = strokeOffset(delivery.stroke);
  return {
    number, speed: Math.round(delivery.speed), bowler: config.bowler, side, call: call.call, kind: call.kind, runs: call.runs, wicket: call.wicket,
    hit: delivery.hit, played, shot: played ? delivery.stroke?.name ?? 'Shot' : 'Leave', offset,
    bounce: delivery.bounce ? { x: delivery.bounce.x, z: delivery.bounce.z } : null,
    // How far off the blade's centre line the ball was, toward the off side.
    across: delivery.hit ? delivery.contact.x * side : played && delivery.miss ? delivery.miss.x * side : null,
    exit: delivery.hit ? Math.round(delivery.exitSpeed) : null, end: play ? { x: play.at.x, z: play.at.z } : null,
  };
}
export function addEntry(log, entry) { log.push(entry); if (log.length > LOG_LIMIT) log.shift(); return log; }

export function summarise(log) {
  const timed = log.filter(e => e.offset !== null), across = log.filter(e => e.across !== null && Math.abs(e.across) < .4).map(e => e.across);
  const runs = log.reduce((n, e) => n + e.runs, 0);
  return {
    balls: log.length, runs, wickets: log.filter(e => e.wicket).length, dots: log.filter(e => e.runs === 0 && !e.wicket).length,
    boundaries: log.filter(e => e.kind === 'four' || e.kind === 'six').length, strikeRate: log.length ? Math.round(runs / log.length * 100) : 0,
    onTime: timed.length ? Math.round(timed.filter(e => Math.abs(e.offset) < ON_TIME).length / timed.length * 100) : null,
    timing: median(timed.map(e => e.offset)), across: median(across), timed: timed.length, aimed: across.length,
  };
}
// The one thing most worth changing, from the middle of the last strokes rather than any single ball.
export function advice(log, mode = 'flow') {
  const s = summarise(log), start = mode === 'flow' ? 'the push' : mode === 'standard' ? 'the click' : 'the swipe';
  if (s.timed < 4 && s.aimed < 4) return 'Play a few strokes and the sheet will say what to work on.';
  if (s.timing !== null && Math.abs(s.timing) >= 20) {
    const ms = Math.round(Math.abs(s.timing));
    return s.timing > 0 ? `You are early: ${ms} ms in the middle of your range. Wait a touch longer before ${start}. Early strokes send the ball up.` : `You are late: ${ms} ms in the middle of your range. Start ${start} sooner. Late strokes drive the ball into the ground.`;
  }
  if (s.across !== null && Math.abs(s.across) >= .02) return `Your timing is good. The ball is meeting the ${s.across > 0 ? 'outside' : 'inside'} half of the blade: aim about ${Math.round(Math.abs(s.across) * 100)} cm further to the ${s.across > 0 ? 'off' : 'leg'} side.`;
  if (log.filter(e => e.kind === 'out' && e.call.startsWith('Caught')).length >= 2) return 'Your timing and line are good. The wickets are catches: keep more balls on the ground, or lean the stroke away from the fielders.';
  return 'Timing and line are both good. Lean the stroke toward the gaps to find more runs.';
}

// ---------------------------------------------------------------- where things sit on the charts
// Wagon wheel: a square of `size` units, the rope as a circle, the bowler at the top as the batter sees it.
export function wheelPoint(p, size = 200) {
  const scale = (size / 2 - 6) / BOUNDARY.radius;
  return { x: size / 2 + (p.x - BOUNDARY.x) * scale, y: size / 2 + (p.z - BOUNDARY.z) * scale };
}
export function wheelEnd(entry, size = 200) {
  if (!entry.end) return null;
  const dx = entry.end.x - BOUNDARY.x, dz = entry.end.z - BOUNDARY.z, r = Math.hypot(dx, dz), keep = Math.min(1, BOUNDARY.radius / Math.max(r, 1e-9));
  return wheelPoint({ x: BOUNDARY.x + dx * keep, z: BOUNDARY.z + dz * keep }, size);
}
// Pitch map: the batter's half of the strip, stumps at the bottom. `z` runs from 11 m out to the popping crease.
export const MAP = { width: 90, height: 200, near: 1.22, far: -9.5, half: 1.3 };
export function mapPoint(p) {
  return { x: clamp(MAP.width / 2 + p.x / MAP.half * (MAP.width / 2), 3, MAP.width - 3), y: clamp((p.z - MAP.far) / (MAP.near - MAP.far) * MAP.height, 3, MAP.height - 3) };
}
// Timing strip: late on the left, early on the right, ±`span` ms across `width`.
export function timingX(ms, width = 300, span = 120) { return clamp(width / 2 + ms / span * (width / 2 - 6), 6, width - 6); }
