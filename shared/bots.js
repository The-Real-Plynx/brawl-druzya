// Боты для тренировки: ищут ближайшего врага, держат дистанцию, стреляют, бродят по карте.
import { FIGHTERS } from './fighters.js';
import { MAP_W, MAP_H, tileAt, blocksMove, blocksShot, moveCircle, isBush, markers } from './map.js';

const BOT_NAMES = ['Кекс', 'Шмель', 'Пончик', 'Гриша', 'Буся', 'Фантик'];
export const botName = (i) => 'Бот ' + BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? ' ' + (Math.floor(i / BOT_NAMES.length) + 1) : ''); // имена не повторяются

function clearShot(x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.25);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (blocksShot(tileAt(Math.floor(x0 + (x1 - x0) * t), Math.floor(z0 + (z1 - z0) * t)))) return false;
  }
  return true;
}
function randomFloor() {
  for (;;) {
    const i = 1 + Math.floor(Math.random() * (MAP_W - 2)), j = 1 + Math.floor(Math.random() * (MAP_H - 2));
    if (!blocksMove(tileAt(i, j))) return { x: i + 0.5, z: j + 0.5 };
  }
}

// бот иногда пускает в ход гаджет, если он готов и подходит к ситуации
function useGadget(p, def, fits, dist, aim) {
  const gs = def.gadgets || [];
  for (let i = 0; i < gs.length; i++) {
    if (i !== p.gadget || p.gcd?.[i] > 0 || !fits(gs[i]) || Math.random() > 0.02) continue;
    if (aim != null) p.gAim = aim;
    p.aimDist = dist;
    p.gq = i;
    return;
  }
}

export function runBots(players, dt) {
  for (const p of players.values()) {
    if (!p.bot || p.dummy || !p.joined) continue;
    if (!p.alive) { p.shoot = false; p.ai = null; continue; }
    const def = FIGHTERS[p.fighter], a = def.attack;
    const ai = (p.ai ||= { wp: randomFloor(), stuck: 0, lx: p.x, lz: p.z, strafe: 1, strafeT: 0, think: 0, target: null });
    // выбор цели раз в 0.3 с
    ai.think -= dt;
    if (ai.think <= 0) {
      ai.think = 0.3;
      let best = null, bd = Infinity;
      for (const o of players.values()) {
        if (o === p || !o.alive || !o.joined || (p.team != null && o.team === p.team)) continue; // своих по команде не трогаем
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (isBush(o.x, o.z) && d > 2.6) continue; // не видит в кустах
        if (d < bd) { bd = d; best = o; }
      }
      ai.target = best && bd < 13 ? best : null;
    }
    let mx = 0, mz = 0;
    p.shoot = false;
    const t = ai.target;
    if (t && t.alive) {
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
      const sees = clearShot(p.x, p.z, t.x, t.z);
      if (sees) {
        const want = a.range * 0.6;
        ai.strafeT -= dt;
        if (ai.strafeT <= 0) { ai.strafeT = 0.6 + Math.random() * 1.2; ai.strafe = Math.random() < 0.5 ? -1 : 1; }
        const toward = d > want + 0.8 ? 1 : d < want - 0.8 ? -0.7 : 0;
        mx = (dx / d) * toward + (-dz / d) * ai.strafe * 0.8;
        mz = (dz / d) * toward + (dx / d) * ai.strafe * 0.8;
        // упреждение и немного промахов
        const lead = d / (a.maxSpeed ?? a.speed) * 0.5;
        const tvx = (t.x - (t.prevX ?? t.x)) / dt, tvz = (t.z - (t.prevZ ?? t.z)) / dt;
        p.aim = Math.atan2(dx + tvx * lead, dz + tvz * lead) + (Math.random() - 0.5) * 0.25;
        if (d < a.range * 0.95 && Math.random() < 0.12) p.shoot = true;
        useGadget(p, def, (g) => g.kind === 'homing' && d < g.seek && !p.charged, d);
        useGadget(p, def, (g) => (g.kind === 'chain' || g.kind === 'carry') && d < a.range && !p.charged && p.carryLvl == null, d);
      } else {
        // за стеной: заряжаем «Свечу» и бьём навесом
        useGadget(p, def, (g) => g.kind === 'lob' && d < g.range && d > g.minRange && !p.charged, d);
        if (p.charged?.kind === 'lob' && d < p.charged.range && d > p.charged.minRange) { p.aim = Math.atan2(dx, dz); p.aimDist = d; p.shoot = true; }
        ai.wp = { x: t.x + (Math.random() - 0.5) * 4, z: t.z + (Math.random() - 0.5) * 4 };
      }
    }
    ai.boxAim = false;
    if (!t) {
      // никого рядом: подбираем банку, а если её нет — ломаем ближайший ящик
      let cube = null, cd = 10;
      for (const c of players.cubes || []) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < cd) { cd = d; cube = c; } }
      if (cube) ai.wp = { x: cube.x, z: cube.z };
      else {
        let box = null, bd = a.range * 0.9;
        for (const b of markers('x')) {
          if (tileAt(Math.floor(b.x), Math.floor(b.z)) !== 'x') continue; // уже сломан
          const d = Math.hypot(b.x - p.x, b.z - p.z);
          if (d >= bd) continue;
          const k = Math.max(0, (d - 0.7) / d); // линия до края ящика
          if (clearShot(p.x, p.z, p.x + (b.x - p.x) * k, p.z + (b.z - p.z) * k)) { bd = d; box = b; }
        }
        if (box) { p.aim = Math.atan2(box.x - p.x, box.z - p.z); ai.boxAim = true; if (Math.random() < 0.15) p.shoot = true; }
      }
    }
    if (!mx && !mz) {
      const dx = ai.wp.x - p.x, dz = ai.wp.z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.5) ai.wp = randomFloor();
      else { mx = dx / d; mz = dz / d; if (!ai.boxAim) p.aim = Math.atan2(mx, mz); }
    }
    const l = Math.hypot(mx, mz);
    if (l > 0.01) {
      const sp = def.speed * (p.speedX ?? 1); // speedX — правило своего режима
      const r = moveCircle(p.x, p.z, (mx / l) * sp * dt, (mz / l) * sp * dt, def.radius);
      p.want = r;
    } else p.want = null;
    // застрял — новая точка
    if (Math.hypot(p.x - ai.lx, p.z - ai.lz) < 0.02 && l > 0.01) { ai.stuck += dt; if (ai.stuck > 0.7) { ai.wp = randomFloor(); ai.stuck = 0; ai.strafe *= -1; } }
    else ai.stuck = 0;
    ai.lx = p.x; ai.lz = p.z;
  }
  for (const p of players.values()) { p.prevX = p.x; p.prevZ = p.z; }
}
