// Тренировочная пещера: манекены стоят на своих местах, один ходит туда-сюда.
import { markers, moveCircle, tileAt, blocksShot, blocksMove, MAP_W, MAP_H } from './map.js';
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
    if (p.route) { walkRoute(p, dt); continue; }
    if (!p.patrol) { p.want = null; continue; }
    const pt = p.patrol;
    if (p.x >= pt.x1) pt.dir = -1; else if (p.x <= pt.x0) pt.dir = 1;
    p.want = moveCircle(p.x, p.z, pt.dir * FIGHTERS.dummy.speed * dt, 0, FIGHTERS.dummy.radius);
    p.aim = 0;
  }
}

// Манекен из режима разраба ходит по точкам маршрута (обходит стены по клеткам карты).
// mode: loop — по кругу 1→2→…→N→1, pingpong — туда и обратно 1→N→1, random — каждый раз случайная другая точка.
const ROUTE_SPEED = 3; // скорость по умолчанию; манекен из панели разраба несёт свою в speedX
// путь по клеткам от (x,z) до точки t: поиск в ширину, возвращает центры клеток
function findPath(x, z, t) {
  const W = MAP_W, H = MAP_H, s = Math.floor(z) * W + Math.floor(x), g = Math.floor(t.z) * W + Math.floor(t.x);
  if (s === g) return [];
  const prev = new Int32Array(W * H).fill(-1), q = [s];
  prev[s] = s;
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    if (c === g) break;
    const ci = c % W, cj = (c - ci) / W;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const i = ci + di, j = cj + dj, n = j * W + i;
      if (i < 0 || j < 0 || i >= W || j >= H || prev[n] !== -1 || blocksMove(tileAt(i, j))) continue;
      if (di && dj && (blocksMove(tileAt(ci + di, cj)) || blocksMove(tileAt(ci, cj + dj)))) continue; // не срезаем углы стен
      prev[n] = c; q.push(n);
    }
  }
  if (prev[g] === -1) return null; // не дойти
  const out = [];
  for (let c = g; c !== s; c = prev[c]) out.push({ x: (c % W) + 0.5, z: Math.floor(c / W) + 0.5 });
  return out.reverse();
}
function nextPoint(r) {
  const n = r.pts.length;
  if (n > 1) {
    if (r.mode === 'random') { let k; do k = Math.floor(Math.random() * n); while (k === r.i); r.i = k; }
    else if (r.mode === 'pingpong') { if (r.i + r.dir >= n || r.i + r.dir < 0) r.dir *= -1; r.i += r.dir; }
    else r.i = (r.i + r.dir + n) % n; // dir -1 — по кругу в обратную сторону
  }
  r.path = null;
}
function walkRoute(p, dt) {
  const r = p.route, def = FIGHTERS[p.fighter];
  // скорость со знаком: минус — точки по порядку в обратную сторону (с последней), 0 — стоит
  const sp = p.speedX != null ? def.speed * p.speedX : ROUTE_SPEED, back = sp < 0;
  if (!sp) { p.want = null; return; }
  if (r.life !== p.life) { r.life = p.life; r.i = back ? r.pts.length - 1 : 0; r.dir = back ? -1 : 1; r.stuck = 0; r.path = null; } // после возвращения в бой — снова с первой точки
  const t = r.pts[r.i];
  if (Math.hypot(t.x - p.x, t.z - p.z) < 0.25) { nextPoint(r); p.want = null; return; }
  if (!r.path) { r.path = findPath(p.x, p.z, t); if (!r.path) { nextPoint(r); p.want = null; return; } }
  // ближайшая клетка пути, потом сама точка
  while (r.path.length && Math.hypot(r.path[0].x - p.x, r.path[0].z - p.z) < 0.3) r.path.shift();
  const goal = r.path.length > 1 ? r.path[0] : t;
  const dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz) || 1;
  const step = Math.min(d, Math.abs(sp) * dt);
  const m = moveCircle(p.x, p.z, (dx / d) * step, (dz / d) * step, def.radius);
  r.stuck = Math.hypot(m.x - p.x, m.z - p.z) < step * 0.2 ? (r.stuck || 0) + dt : 0;
  if (r.stuck > 1) { r.stuck = 0; r.path = null; } // упёрся — пересчитаем путь
  p.want = m;
  p.aim = Math.atan2(dx, dz);
}
