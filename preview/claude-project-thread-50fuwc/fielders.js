// Ten fielders in whites. Each is the same modelled figure as the bowler at a lower level of detail,
// posed from {x, z, heading, stride, running}: relaxed before the ball, low and ready once it is struck
// at, and a full running gait whose feet keep pace with the ground they cover.
import { createFigure } from './cricketer.js?v=fcda2741bc28035c';

const TAU = Math.PI * 2, CYCLE = 2.9, STANCE = .34, REACH = .46;
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export function createFielders({ model, material, count }) {
  const men = Array.from({ length: count }, (_, i) => {
    const figure = createFigure(model, material), scale = .945 + ((i * 7) % 5) * .026; figure.group.scale.setScalar(scale); figure.group.name = `Fielder ${i + 1}`;
    return { figure, low: 0, run: 0, seed: i * 1.7, habit: i % 3 };
  });
  function pose(man, f, clock, dt) {
    const { figure } = man, { body, head, pelvis, legs, arms } = figure, ease = 1 - Math.exp(-dt * 7);
    man.run += ((f.running ? 1 : 0) - man.run) * ease; man.low += ((f.ready ? 1 : f.near ? .62 : 0) - man.low) * ease * .7;
    const run = man.run, low = man.low * (1 - run), breath = Math.sin(clock * 1.4 + man.seed), cycle = f.stride / CYCLE + man.seed;
    figure.group.position.set(f.x, .03, f.z); figure.group.rotation.y = f.heading;
    const bounce = Math.cos(cycle * TAU * 2) * .035 * run, drop = .30 * low + .075 * run;
    pelvis.position.y = body.position.y = figure.hipHeight - drop + bounce; pelvis.position.z = body.position.z = -.16 * low;
    pelvis.rotation.set(.45 * low + .08 * run, Math.sin(cycle * TAU) * .16 * run, 0);
    body.rotation.set(.72 * low + .24 * run + .012 * breath, -Math.sin(cycle * TAU) * .20 * run, 0); head.rotation.x = -.58 * low - .18 * run; head.rotation.y = (1 - run) * (1 - low) * .22 * Math.sin(clock * .31 + man.seed * 3);
    for (const leg of legs) {
      const half = leg.side > 0 ? 0 : .5, p = ((cycle + half) % 1 + 1) % 1, swing = (p - STANCE) / (1 - STANCE), planted = p < STANCE;
      const z = planted ? REACH * (1 - 2 * p / STANCE) : -REACH + 2 * REACH * smooth(swing), lift = planted ? 0 : Math.sin(Math.PI * Math.min(1, swing * 1.06)) ** 1.2 * .42 * (1 - swing * .45);
      const width = .12 + .17 * low, stand = leg.side * (width * (1 - run) + .06 * run), t = leg.target;
      t.x = stand; t.y = figure.ankleHeight + lift * run; t.z = z * run + (1 - run) * (leg.side * .05); t.yaw = leg.side * .22 * (1 - run); t.pitch = run * (planted ? .55 * smooth((p / STANCE - .55) / .45) : .9 * (1 - smooth(swing * 1.5)) - .25 * smooth((swing - .7) / .3)); t.roll = run * (planted ? .5 * smooth((p / STANCE - .6) / .4) : 0);
      figure.solveLeg(leg);
    }
    for (const arm of arms) {
      const s = Math.sin(cycle * TAU + (arm.side > 0 ? Math.PI : 0)); const rest = 1 - run - low;
      figure.setArm(arm, rest * [.06 + .02 * breath, .52, -.30][man.habit] + low * -.95 + run * (.15 - s * .85), rest * [-.32, -1.75, -1.35][man.habit] + low * -.75 + run * (-1.45 + s * .25), arm.side * (rest * [.12, .62, .02][man.habit] + low * .10 + run * .10), arm.side * rest * [0, -1.1, .9][man.habit], 0);
    }
    figure.update();
  }
  return { men, meshes: men.map(m => m.figure.group), update(list, clock, dt) { for (let i = 0; i < men.length; i++) if (list[i]) pose(men[i], list[i], clock, dt); } };
}
