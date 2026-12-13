// Тренировочная пещера: манекены стоят на своих местах, один ходит туда-сюда.
import { markers, moveCircle, tileAt, blocksShot } from './map.js';
import { FIGHTERS, ROBOTS } from './fighters.js';

export function addDummies(game) {
  const list = [];
  const opts = (pos, extra = {}) => ({ bot: true, extra: { fixed: pos, dummy: true, respawnTime: 1.5, regenDelay: 1.5, regenRate: 0.6, ...extra } });
  for (const pos of markers('D')) list.push(game.connect(null, opts(pos)));
  for (const pos of markers('M')) list.push(game.connect(null, opts(pos, { patrol: { x0: pos.x - 1, x1: pos.x + 6, dir: 1 } })));
  list.forEach((c) => c.message({ t: 'join', name: 'Манекен', fighter: 'dummy' }));
  addRobots(game);
}

// Роботы с карты (b, B, n, m): стоят на своих клетках, снайпер стреляет.
// Сами не лечатся. Выбитые роботы возвращаются все сразу, когда 5 секунд ни один робот не получал урона.
const ROBOT_QUIET = 5;
const quiet = new WeakMap(); // players -> сколько секунд роботов никто не бил
export function addRobots(game) {
  for (const [ch, id] of Object.entries(ROBOTS))
    for (const pos of markers(ch))
      game.connect(null, { bot: true, extra: { fixed: pos, dummy: true, robot: true, respawnTime: 1e9, regenRate: 0 } }).message({ t: 'join', name: FIGHTERS[id].name, fighter: id });
}

function clearShot(x0, z0, x1, z1) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25);
  for (let i = 1; i < n; i++) if (blocksShot(tileAt(Math.floor(x0 + (x1 - x0) * i / n), Math.floor(z0 + (z1 - z0) * i / n)))) return false;
  return true;
}

export function runDummies(players, dt) {
  let q = (quiet.get(players) ?? 0) + dt;
  for (const p of players.values()) {
    if (!p.robot) continue;
    if (p.lastHurt !== p.seenHurt) { p.seenHurt = p.lastHurt; q = 0; }
  }
  if (q >= ROBOT_QUIET) for (const p of players.values()) if (p.robot && !p.alive) p.respawnT = 0;
  quiet.set(players, q);
  for (const p of players.values()) {
    if (!p.dummy || !p.alive) continue;
    p.shoot = false;
    const def = FIGHTERS[p.fighter];
    if (def.shoots) { // снайпер: целится в ближайшего, кого видит
      let best = null, bd = def.attack.range * 0.95;
      for (const o of players.values()) {
        if (o.dummy || !o.alive || !o.joined) continue;
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < bd && clearShot(p.x, p.z, o.x, o.z)) { bd = d; best = o; }
      }
      if (best) { p.aim = Math.atan2(best.x - p.x, best.z - p.z) + (Math.random() - 0.5) * 0.08; p.shoot = true; }
    }
    if (!p.patrol) { p.want = null; continue; }
    const pt = p.patrol;
    if (p.x >= pt.x1) pt.dir = -1; else if (p.x <= pt.x0) pt.dir = 1;
    p.want = moveCircle(p.x, p.z, pt.dir * FIGHTERS.dummy.speed * dt, 0, FIGHTERS.dummy.radius);
    p.aim = 0;
  }
}
