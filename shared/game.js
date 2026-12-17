// Логика матча. Работает и на сервере (Node), и прямо в браузере (режим с ботами).
import { MAP_ROWS, MAP_W, MAP_H, spawnPoints, moveCircle, tileAt, blocksShot, blocksMove, isBush, markers, boxKey, setBoxBroken } from './map.js';
import { FIGHTERS, DEFAULT_FIGHTER } from './fighters.js';

export const TICK = 1 / 30;
const RESPAWN = 3;
const REGEN_DELAY = 3, REGEN_RATE = 0.12; // доля здоровья в секунду
// Ящики и банки: ящик ломается пулями, из него выпадает банка. Каждая банка: +10% к урону и к ХП.
const CUBE_BONUS = 0.1, CUBE_PICK = 0.75;
// ломающиеся клетки: x ящик с банкой, k черепки
export const BREAKABLE = { x: { hp: 4000, respawn: 30, cube: true }, k: { hp: 2000, respawn: 45, cube: false, pierce: true } }; // черепки ломаются с одного попадания, снаряд летит дальше

export function createGame() {
  // ---------- матч ----------
  const players = new Map();
  const projectiles = [];
  const lobs = []; // навесные удары в полёте
  let nextId = 1, time = 0, events = [];
  const ally = (a, b) => a?.team != null && a.team === b?.team; // «Нокаут»: свои по команде не бьют друг друга

  // ---------- ящики и банки ----------
  const boxes = new Map(); // ключ клетки -> { i, j, ch, hp, max, respawnT }
  const cubes = []; // банки на земле: { id, x, z }
  players.cubes = cubes; // ботам видно, где лежат банки
  for (const ch of Object.keys(BREAKABLE)) for (const m of markers(ch)) {
    const i = Math.floor(m.x), j = Math.floor(m.z), k = boxKey(i, j);
    setBoxBroken(k, false);
    boxes.set(k, { i, j, ch, hp: BREAKABLE[ch].hp, max: BREAKABLE[ch].hp, respawnT: 0 });
  }
  // проломленные кулаком Доминика стены и бочки: ключ клетки -> сколько секунд до восстановления
  const WALL_BACK = 40;
  const brokenWalls = new Map();
  for (const ch of ['#', 'o']) for (const m of markers(ch)) setBoxBroken(boxKey(Math.floor(m.x), Math.floor(m.z)), false);
  const isEdge = (i, j) => i <= 0 || j <= 0 || i >= MAP_W - 1 || j >= MAP_H - 1;
  function smashWall(i, j, edges = false) { // true — клетку проломили, снаряд летит дальше; edges — можно и края карты («Пролом»)
    if (i < 0 || j < 0 || i >= MAP_W || j >= MAP_H) return false;
    const t = tileAt(i, j);
    if ((t !== '#' && t !== 'o') || (isEdge(i, j) && !edges)) return false;
    const k = boxKey(i, j);
    setBoxBroken(k, true); brokenWalls.set(k, WALL_BACK);
    events.push({ e: 'wb', x: i + 0.5, z: j + 0.5, k: t });
    return true;
  }
  function stepWalls(dt) {
    for (const [k, left] of brokenWalls) {
      if (left - dt > 0) { brokenWalls.set(k, left - dt); continue; }
      const i = k % MAP_W, j = Math.floor(k / MAP_W);
      if ([...players.values()].some((p) => p.alive && Math.abs(p.x - i - 0.5) < 1.1 && Math.abs(p.z - j - 0.5) < 1.1)) continue; // не на бойце
      setBoxBroken(k, false); brokenWalls.delete(k);
    }
  }
  // hpX, dmgX, speedX, reloadX, noRegen — правила своего режима из режима разраба (по умолчанию 1 / выкл)
  const maxHpOf = (p) => Math.round((p.maxHp ?? FIGHTERS[p.fighter].hp) * (p.hpX ?? 1) * (1 + CUBE_BONUS * (p.cubes || 0)));
  const dmgMul = (p) => (1 + CUBE_BONUS * (p?.cubes || 0)) * (p?.dmgX ?? 1);
  function dropCube(x, z) {
    const c = { id: nextId++, x: +x.toFixed(2), z: +z.toFixed(2) };
    cubes.push(c);
    return c;
  }
  function boxAt(x, z) {
    const i = Math.floor(x), j = Math.floor(z);
    const b = boxes.get(boxKey(i, j));
    return b && b.hp > 0 ? b : null;
  }
  function hitBox(b, dmg) {
    if (BREAKABLE[b.ch].pierce) dmg = b.hp; // черепки — с одного удара
    b.hp -= dmg;
    if (!BREAKABLE[b.ch].pierce) events.push({ e: 'bh', x: b.i + 0.5, z: b.j + 0.5, d: Math.round(dmg) });
    if (b.hp <= 0) {
      b.hp = 0; b.respawnT = BREAKABLE[b.ch].respawn;
      setBoxBroken(boxKey(b.i, b.j), true);
      if (BREAKABLE[b.ch].cube) dropCube(b.i + 0.5, b.j + 0.5);
      events.push({ e: 'bb', x: b.i + 0.5, z: b.j + 0.5, k: b.ch });
    }
  }
  function stepBoxes(dt) {
    for (const [k, b] of boxes) {
      if (b.hp > 0) continue;
      b.respawnT -= dt;
      if (b.respawnT > 0) continue;
      // ящик не появится прямо на бойце или на лежащей банке
      const busy = [...players.values()].some((p) => p.alive && Math.abs(p.x - b.i - 0.5) < 1.1 && Math.abs(p.z - b.j - 0.5) < 1.1)
        || cubes.some((c) => Math.floor(c.x) === b.i && Math.floor(c.z) === b.j);
      if (busy) { b.respawnT = 1; continue; }
      b.hp = b.max;
      setBoxBroken(k, false);
    }
    for (let n = cubes.length - 1; n >= 0; n--) {
      const c = cubes[n];
      for (const p of players.values()) {
        if (!p.alive || !p.joined || p.dummy) continue;
        if (Math.hypot(p.x - c.x, p.z - c.z) > CUBE_PICK) continue;
        const before = maxHpOf(p);
        p.cubes = (p.cubes || 0) + 1;
        p.hp += maxHpOf(p) - before; // банка сразу добавляет здоровье
        events.push({ e: 'cg', id: p.id, x: c.x, z: c.z });
        cubes.splice(n, 1);
        break;
      }
    }
  }

  function pickSpawn() {
    const pts = spawnPoints();
    let best = pts[0], bestD = -1;
    for (const p of pts) { // самая дальняя от живых врагов точка
      let d = Infinity;
      for (const o of players.values()) if (o.alive) d = Math.min(d, Math.hypot(o.x - p.x, o.z - p.z));
      d += Math.random() * 3;
      if (d > bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function spawn(p) {
    const s = p.fixed || pickSpawn();
    const def = FIGHTERS[p.fighter];
    p.life = (p.life || 0) + 1;
    p.want = null; p.moveBudget = 0;
    Object.assign(p, { x: s.x, z: s.z, hp: maxHpOf(p), alive: true, ammo: def.attack.ammo, reloadT: 0, cdT: 0, lastHurt: -99, lastShot: -99,
      gcd: (def.gadgets || []).map(() => 0), gq: null, charged: null, holdT: 0 });
    events.push({ e: 'spawn', id: p.id });
  }

  // заряд удержанием: прибавка к урону растёт всё быстрее, пока удар не станет hold.max (30 000)
  function holdBonus(a, t, p) {
    const h = a.hold, s = Math.max(0, t - h.delay);
    return Math.min(h.max - a.damage * dmgMul(p), h.rate * s + h.accel * s * s); // на полном заряде любой удар = h.max
  }
  function holdShot(p, a) {
    if (!p.holdBonus || !a.hold) return { fast: 1, smash: false };
    const k = holdPower(a, p.holdBonus);
    return { fast: 1 + k * (a.hold.speedUp ?? 0), smash: k >= (a.hold.smashAt ?? 2) };
  }
  const holdPower = (a, bonus) => +Math.min(1, bonus / (a.hold.max - a.damage)).toFixed(2);

  function fire(p) {
    const a = FIGHTERS[p.fighter].attack;
    if (p.charged && (p.charged.kind === 'lob' || p.charged.kind === 'homing')) { // заряженный гаджетом удар: «Крученый» или «Свеча»
      const g = p.charged; p.charged = null;
      if (g.kind === 'lob') fireLob(p, g); else fireHoming(p, g);
      return;
    }
    if (a.charge) { fireCharged(p, a); return; }
    const n = a.bullets, spread = (a.spreadDeg * Math.PI) / 180;
    for (let k = 0; k < n; k++) {
      const ang = p.aim + (n > 1 ? -spread / 2 + (spread * k) / (n - 1) : 0);
      // скорость может расти в полёте (accel/maxSpeed), урон может расти с дальностью (damageFar)
      const hp = holdShot(p, a); // заряд удержанием: мяч быстрее и при сильном заряде проламывает стены
      const pr = { id: nextId++, owner: p.id, x: p.x, z: p.z, dx: Math.sin(ang), dz: Math.cos(ang), s: a.speed * hp.fast,
        vmax: (a.maxSpeed ?? a.speed) * hp.fast, acc: (a.accel ?? 0) * hp.fast, range: a.range, went: 0, smash: hp.smash,
        dmg: a.damage * dmgMul(p) + (p.holdBonus || 0), dmgFar: (a.damageFar ?? a.damage) * dmgMul(p) + (p.holdBonus || 0), cap: a.hold?.max, r: a.radius, bounce: a.bounce };
      projectiles.push(pr);
      events.push({ e: 'proj', id: pr.id, o: p.id, x: +pr.x.toFixed(2), z: +pr.z.toFixed(2), dx: +pr.dx.toFixed(4), dz: +pr.dz.toFixed(4), s: pr.s, mx: pr.vmax, ac: pr.acc, l: a.range, c: a.color, v: a.visual || 'orb', r: a.radius, ...(p.holdBonus ? { pw: holdPower(a, p.holdBonus) } : {}) });
    }
    p.ammo -= 1;
    p.cdT = a.cooldown;
    p.lastShot = time;
  }

  // Заряд наводкой (Доминик): просто наведи прицел на врага, не нажимая. Под врагом заполняется круг,
  // за полным кругом — следующий поверх, и так без конца. Увёл прицел — круги понемногу убывают.
  // Выстрел: урон растёт с числом кругов, кулак летит к врагу дугой; чем больше заряд, тем сильнее доворот,
  // а с ch.fullHome кругов наводка как у «Крученого» Назара (огибает стены и всегда попадает).
  function aimedEnemy(p, a) {
    const ch = a.charge, dx = Math.sin(p.aim), dz = Math.cos(p.aim);
    let best = null, bp = Infinity;
    for (const t of players.values()) {
      if (!t.alive || !t.joined || t.id === p.id || ally(t, p) || !seesTarget(t, p.x, p.z)) continue;
      const rx = t.x - p.x, rz = t.z - p.z, along = rx * dx + rz * dz, perp = Math.abs(rx * dz - rz * dx);
      if (along <= 0 || along > a.range + 1.5) continue;
      if (perp <= (ch.aimWidth ?? 0.9) + FIGHTERS[t.fighter].radius && perp < bp) { bp = perp; best = t; }
    }
    return best;
  }
  function chargeTick(p, a, dt) {
    const ch = a.charge;
    p.cg ||= new Map();
    const t = aimedEnemy(p, a);
    p.cgT = t?.id ?? null;
    for (const [id, v] of p.cg) {
      if (id === p.cgT) continue;
      const nv = v - dt / ch.drain;
      if (nv <= 0 || !players.get(id)?.alive) p.cg.delete(id); else p.cg.set(id, nv);
    }
    if (t) p.cg.set(t.id, (p.cg.get(t.id) || 0) + dt / ch.fill);
  }
  function fireCharged(p, a) {
    const ch = a.charge;
    const gz = ['chain', 'carry', 'breach'].includes(p.charged?.kind) ? p.charged : null; // гаджет Доминика на этот удар
    if (gz) p.charged = null;
    let tid = p.cgT; // цель — враг под прицелом, а если прицел с него ушёл — тот, у кого больше всего кругов
    if (tid == null && p.cg) { let bv = 0; for (const [id, v] of p.cg) if (v > bv && players.get(id)?.alive) { bv = v; tid = id; } }
    let target = tid != null ? players.get(tid) : null, lvl = target ? p.cg.get(target.id) || 0 : 0;
    if (p.bot) { target = aimedEnemy(p, a); lvl = Math.random() * 1.5; }
    // «Добивка»: первый удар после гаджета запоминает заряд, следующий удар бьёт другого врага с тем же зарядом
    if (p.carryLvl != null) {
      if (!target) target = aimedEnemy(p, a) || coneEnemy(p, a);
      lvl = Math.max(lvl, p.carryLvl); p.carryLvl = null;
    } else if (gz?.kind === 'carry') p.carryLvl = lvl;
    if (target) p.cg?.delete(target.id);
    const f = Math.min(1, lvl / ch.fullHome), ang = p.aim;
    const dmg = (a.damage + ch.perCircle * lvl) * dmgMul(p);
    const pr = { id: nextId++, owner: p.id, x: p.x, z: p.z, dx: Math.sin(ang), dz: Math.cos(ang), s: a.speed,
      vmax: a.speed, acc: 0, range: a.range, went: 0, dmg, dmgFar: dmg, dmgRange: a.range, r: a.radius };
    if (target && f >= 1) { // полная наводка, как у «Крученого»
      Object.assign(pr, { home: { turn: ch.turn, turnGrow: ch.turnGrow }, target: target.id,
        straight: Math.min(ch.straight, Math.hypot(target.x - p.x, target.z - p.z) * 0.45) });
    } else if (target && f > 0.05) pr.curve = { target: target.id, turn: ch.turnMax * f * f };
    if (target && ch.smash) pr.smash = true; // летит во врага — проламывает стены и бочки
    if (gz?.kind === 'chain') pr.chain = { mul: gz.mul, range: gz.range }; // «Цепной кулак»: после попадания отскочит в другого врага
    if (gz?.kind === 'breach') { pr.smash = true; pr.breach = true; } // «Пролом»: ломает всё на пути, даже края карты
    projectiles.push(pr);
    events.push({ e: 'proj', id: pr.id, o: p.id, x: +pr.x.toFixed(2), z: +pr.z.toFixed(2), dx: +pr.dx.toFixed(4), dz: +pr.dz.toFixed(4), s: pr.s, mx: pr.s, ac: 0, l: a.range, c: a.color, v: a.visual || 'orb', r: a.radius, ck: +Math.min(1, lvl).toFixed(2), ...(pr.home ? { h: 1 } : {}) });
    p.ammo -= 1;
    p.cdT = a.cooldown;
    p.lastShot = time;
  }
  function coneEnemy(p, a) { // ближайший видимый враг перед бойцом (для «Добивки», если прицел ни на ком)
    let best = null, bd = a.range + 1;
    for (const t of players.values()) {
      if (!t.alive || !t.joined || t.id === p.id || ally(t, p) || !seesTarget(t, p.x, p.z)) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      let da = Math.atan2(t.x - p.x, t.z - p.z) - p.aim; da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
      if (da < 0.9 && d < bd) { bd = d; best = t; }
    }
    return best;
  }
  // «Цепной кулак» попал: от врага отскакивает новый кулак в ближайшего другого врага, урон меньше
  function chainHop(pr, hitT, dmg) {
    let next = null, bd = pr.chain.range;
    for (const t of players.values()) {
      if (!t.alive || !t.joined || t.id === hitT.id || t.id === pr.owner || ally(t, players.get(pr.owner)) || !seesTarget(t, hitT.x, hitT.z)) continue;
      const d = Math.hypot(t.x - hitT.x, t.z - hitT.z);
      if (d < bd) { bd = d; next = t; }
    }
    if (!next) return;
    const ang = Math.atan2(next.x - hitT.x, next.z - hitT.z), a = FIGHTERS[players.get(pr.owner)?.fighter]?.attack;
    const ch = a?.charge || { turn: 1.6, turnGrow: 5 };
    const d2 = dmg * pr.chain.mul;
    const np = { id: nextId++, owner: pr.owner, x: hitT.x, z: hitT.z, dx: Math.sin(ang), dz: Math.cos(ang), s: pr.s, vmax: pr.s, acc: 0,
      range: bd + 3, went: 0, dmg: d2, dmgFar: d2, dmgRange: bd + 3, r: pr.r, smash: pr.smash, skip: hitT.id,
      home: { turn: ch.turn, turnGrow: ch.turnGrow }, target: next.id, straight: 0 };
    projectiles.push(np);
    events.push({ e: 'proj', id: np.id, o: pr.owner, x: +np.x.toFixed(2), z: +np.z.toFixed(2), dx: +np.dx.toFixed(4), dz: +np.dz.toFixed(4), s: np.s, mx: np.s, ac: 0, l: np.range, c: 0x7fd8ff, v: 'fist', r: np.r, ck: 1, h: 1, ch: 1 });
  }
  function curveStep(pr, h) {
    const t = players.get(pr.curve.target);
    if (!t || !t.alive) { pr.curve = null; return; }
    const cur = Math.atan2(pr.dx, pr.dz), want = Math.atan2(t.x - pr.x, t.z - pr.z);
    let da = want - cur; da = Math.atan2(Math.sin(da), Math.cos(da));
    const ang = cur + Math.max(-pr.curve.turn * h, Math.min(pr.curve.turn * h, da));
    pr.dx = Math.sin(ang); pr.dz = Math.cos(ang);
  }

  // ---------- гаджеты ----------
  const seesTarget = (t, x, z) => !(isBush(t.x, t.z) && Math.hypot(t.x - x, t.z - z) > 2.6); // в кустах не видно издалека
  function nearestEnemy(owner, x, z, maxD) {
    let best = null, bd = maxD;
    for (const t of players.values()) {
      if (!t.alive || !t.joined || t.id === owner || ally(t, players.get(owner))) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bd && seesTarget(t, x, z)) { bd = d; best = t; }
    }
    return best;
  }
  function useGadget(p, i) {
    const g = FIGHTERS[p.fighter].gadgets?.[i];
    if (!g || i !== p.gadget || p.gcd[i] > 0) return; // в бою работает только взятый гаджет
    p.gcd[i] = g.cooldown;
    if (g.kind === 'homing' || g.kind === 'lob' || g.kind === 'chain' || g.kind === 'carry' || g.kind === 'breach') { // chain/carry — гаджеты Доминика
      // не стреляет сразу: над бойцом появляется мяч, и следующая обычная атака станет закрученной («Крученый»)
      // или навесной («Свеча»)
      p.charged = g;
      events.push({ e: 'charge', id: p.id });
    }
  }
  // «Свеча»: навес по дуге над стенами, бьёт по площади в точке приземления; тратит один заряд
  function fireLob(p, g) {
    const a = FIGHTERS[p.fighter].attack;
    p.ammo -= 1;
    p.cdT = a.cooldown;
    p.lastShot = time;
    {
      const d = Math.max(g.minRange, Math.min(g.range, p.aimDist ?? g.range)), aim = p.gAim ?? p.aim;
      p.gAim = null;
      const cl = (v, max) => Math.max(1.5, Math.min(max - 1.5, v)); // не улетает за край карты
      const lb = { id: nextId++, owner: p.id, x: cl(p.x + Math.sin(aim) * d, MAP_W), z: cl(p.z + Math.cos(aim) * d, MAP_H), t: 0, g, mul: dmgMul(p), bonus: p.holdBonus || 0, cap: FIGHTERS[p.fighter].attack.hold?.max };
      lobs.push(lb);
      events.push({ e: 'lob', id: lb.id, o: p.id, x0: +p.x.toFixed(2), z0: +p.z.toFixed(2), x: +lb.x.toFixed(2), z: +lb.z.toFixed(2), T: g.flight, H: g.height, rc: g.center, re: g.edge });
    }
  }
  // заряженный удар: мяч закручен и сам доворачивает на ближайшего врага; тратит один заряд, как обычный выстрел
  function fireHoming(p, g) {
    const a = FIGHTERS[p.fighter].attack;
    p.ammo -= 1;
    p.cdT = a.cooldown;
    p.lastShot = time;
    {
      // мяч вылетает туда, куда целится игрок. Цель — враг, который ближе всего к линии прицела
      // (в конусе впереди), а не просто ближайший: назад к другому врагу мяч не повернёт.
      const ang = p.aim, cone = ((g.coneDeg ?? 40) * Math.PI) / 180;
      let target = null, best = Infinity;
      for (const t of players.values()) {
        if (!t.alive || !t.joined || t.id === p.id || ally(t, p)) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        if (d > g.seek || !seesTarget(t, p.x, p.z)) continue;
        let da = Math.atan2(t.x - p.x, t.z - p.z) - ang; da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
        if (da > Math.PI / 2) continue; // за спиной не ищем
        const score = da * 3 + d * 0.1 + (da > cone ? 10 : 0); // важнее, насколько точно целился
        if (score < best) { best = score; target = t; }
      }
      const hp = holdShot(p, a);
      const pr = { id: nextId++, owner: p.id, x: p.x, z: p.z, dx: Math.sin(ang), dz: Math.cos(ang), s: (g.speed ?? a.speed + 4) * hp.fast,
        vmax: (g.maxSpeed ?? a.maxSpeed ?? a.speed) * hp.fast, acc: (g.accel ?? a.accel ?? 0) * hp.fast, range: g.range, went: 0, smash: hp.smash,
        dmg: a.damage * dmgMul(p) + (p.holdBonus || 0), dmgFar: (a.damageFar ?? a.damage) * dmgMul(p) + (p.holdBonus || 0), cap: a.hold?.max, dmgRange: a.range, r: a.radius, bounce: a.bounce, home: g, target: target?.id ?? null,
        // сначала мяч летит прямо по прицелу, и только потом загибается (если враг близко — прямой участок короче)
        straight: target ? Math.min(g.straight ?? 0, Math.hypot(target.x - p.x, target.z - p.z) * 0.45) : 0 };
      projectiles.push(pr);
      events.push({ e: 'proj', id: pr.id, o: p.id, x: +pr.x.toFixed(2), z: +pr.z.toFixed(2), dx: +pr.dx.toFixed(4), dz: +pr.dz.toFixed(4), s: pr.s, mx: pr.vmax, ac: pr.acc, l: g.range, c: g.color, v: 'ball', r: a.radius, h: 1 });
    }
  }
  // «Крученый» в полёте: дугой доворачивает на свою цель (поворот всё круче, так что мяч не промахивается)
  // и огибает стены, если они на пути
  const wallAt = (x, z) => blocksShot(tileAt(Math.floor(x), Math.floor(z)));
  function homeStep(pr, h) {
    const t = players.get(pr.target);
    if (!t || !t.alive) { pr.target = null; pr.range = Math.min(pr.range, pr.went + 4); return; }
    pr.range = pr.went + 6; // пока цель жива, мяч летит, сколько нужно
    if (pr.went < pr.straight && !pr.bounced) return; // прямой участок
    pr.age = (pr.age || 0) + h;
    const g = pr.home, turn = (g.turn + pr.age * (g.turnGrow ?? 6)) * h;
    const cur = Math.atan2(pr.dx, pr.dz), want = Math.atan2(t.x - pr.x, t.z - pr.z);
    let da = want - cur; da = Math.atan2(Math.sin(da), Math.cos(da));
    let ang = cur + Math.max(-turn, Math.min(turn, da));
    // стена впереди — заворачиваем в ту сторону, где свободно и ближе к цели
    const blocked = (a2) => [0.3, 0.6, 0.9].some((l) => wallAt(pr.x + Math.sin(a2) * l, pr.z + Math.cos(a2) * l));
    if (pr.bounced && blocked(ang)) { // после отскока огибаем стены, чтобы мяч всё равно долетел
      let found = null;
      const side = pr.avoid || (da >= 0 ? 1 : -1); // однажды выбрав сторону обхода, держим её, чтобы не метаться
      for (let k = 1; k <= 14 && found == null; k++) {
        for (const s of [side, -side]) {
          const a2 = ang + s * k * 0.2;
          if (!blocked(a2)) { found = a2; pr.avoid = s; break; }
        }
      }
      if (found != null) ang = found;
    } else if (!wallAt(pr.x + Math.sin(want) * 1.5, pr.z + Math.cos(want) * 1.5)) pr.avoid = 0; // путь к цели свободен
    pr.dx = Math.sin(ang); pr.dz = Math.cos(ang);
  }

  function landLob(lb) {
    const g = lb.g, owner = players.get(lb.owner);
    events.push({ e: 'land', id: lb.id, x: +lb.x.toFixed(2), z: +lb.z.toFixed(2), re: g.edge });
    for (const t of players.values()) {
      if (!t.alive || t.id === lb.owner || ally(t, owner)) continue;
      const d = Math.hypot(t.x - lb.x, t.z - lb.z), r = FIGHTERS[t.fighter].radius;
      if (d > g.edge + r) continue;
      const center = d <= g.center + r * 0.5, dmg = Math.round(Math.min(lb.cap ?? Infinity, (center ? g.damageCenter : g.damage) * (lb.mul ?? 1) + (lb.bonus || 0)));
      events.push({ e: 'hit', t: t.id, x: +t.x.toFixed(2), z: +t.z.toFixed(2), d: dmg, c: center ? 1 : 0 });
      hurt(t, dmg, owner);
    }
    for (const b of boxes.values()) { // навес ломает и ящики
      if (b.hp <= 0) continue;
      const d = Math.hypot(b.i + 0.5 - lb.x, b.j + 0.5 - lb.z);
      if (d <= g.edge + 0.5) hitBox(b, (d <= g.center + 0.3 ? g.damageCenter : g.damage) * (lb.mul ?? 1));
    }
  }

  function hurt(target, dmg, attacker) {
    target.lastHurt = time;
    if (target.god) return; // неубиваемый манекен из режима разраба: цифры урона видны, ХП не тратится
    target.hp -= dmg;
    if (target.hp <= 0) {
      target.hp = 0; target.alive = false; target.respawnT = target.respawnTime ?? RESPAWN; target.deaths++;
      if (attacker && attacker !== target) attacker.kills++;
      events.push({ e: 'kill', k: attacker?.id, v: target.id });
      // половина банок выпадает на землю рядом с выбитым
      const n = Math.floor((target.cubes || 0) / 2);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.random(), rr = n > 1 ? 0.7 : 0;
        let x = target.x + Math.sin(a) * rr, z = target.z + Math.cos(a) * rr;
        if (blocksMove(tileAt(Math.floor(x), Math.floor(z)))) { x = target.x; z = target.z; }
        dropCube(x, z);
      }
      target.cubes = (target.cubes || 0) - n;
    }
  }

  function step(dt) {
    time += dt;
    for (const p of players.values()) {
      if (!p.alive) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) spawn(p);
        continue;
      }
      const def = FIGHTERS[p.fighter];
      // движение: клиент сообщает позицию, сервер ограничивает скорость и стены
      if (p.want) {
        let dx = p.want.x - p.x, dz = p.want.z - p.z;
        // запас хода: копится чуть быстрее скорости бойца, чтобы после рывка сети сервер догонял игрока, а не отставал (иначе у игрока «откат назад»)
        const sp = def.speed * Math.abs(p.speedX ?? 1); // speedX бывает отрицательным у манекена (обратный маршрут)
        p.moveBudget = Math.min((p.moveBudget ?? 0) + sp * dt * 1.2, sp * 0.8);
        const max = Math.max(p.moveBudget, 0), d = Math.hypot(dx, dz);
        if (d > max) { dx *= max / d; dz *= max / d; }
        p.moveBudget -= Math.min(d, max);
        if (p.noclip) { // режим разраба: сквозь стены, только не за край карты
          p.x = Math.max(0.5, Math.min(MAP_W - 0.5, p.x + dx)); p.z = Math.max(0.5, Math.min(MAP_H - 0.5, p.z + dz));
        } else {
          const m = moveCircle(p.x, p.z, dx, dz, def.radius);
          p.x = m.x; p.z = m.z;
        }
      }
      // заряды
      const a = def.attack;
      p.cdT = Math.max(0, p.cdT - dt);
      if (p.ammo < a.ammo) {
        p.reloadT += dt * (p.reloadX ?? 1);
        if (p.reloadT >= a.reload) { p.ammo++; p.reloadT = 0; }
      } else p.reloadT = 0;
      if (a.charge) chargeTick(p, a, dt); // Доминик: наводка копит круги под врагом
      if (a.hold && !p.bot) { // Назар: держишь атаку — мяч копит силу, отпустил — удар
        if (p.shoot && (p.holdT > 0 || (p.ammo >= 1 && p.cdT <= 0))) p.holdT = (p.holdT || 0) + dt;
        else if (!p.shoot && p.holdT > 0) {
          if (p.ammo >= 1) { p.holdBonus = holdBonus(a, p.holdT, p); fire(p); p.holdBonus = 0; }
          p.holdT = 0;
        }
      } else if (p.shoot && p.ammo >= 1 && p.cdT <= 0) fire(p);
      // гаджеты
      if (p.gcd) for (let i = 0; i < p.gcd.length; i++) if (!p.charged && p.carryLvl == null) p.gcd[i] = Math.max(0, p.gcd[i] - dt); // пока мяч заряжен, перезарядка стоит
      if (p.gq != null) { useGadget(p, p.gq); p.gq = null; }
      // лечение вне боя
      const rd = p.regenDelay ?? REGEN_DELAY;
      const mh = maxHpOf(p);
      if (!p.noRegen && time - p.lastHurt > rd && time - p.lastShot > rd && p.hp < mh)
        p.hp = Math.min(mh, p.hp + mh * (p.regenRate ?? REGEN_RATE) * dt);
    }
    // снаряды
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i];
      const sub = 3;
      let dead = false;
      for (let s = 0; s < sub && !dead; s++) {
        const h = dt / sub;
        pr.s = Math.min(pr.vmax, pr.s + pr.acc * h);
        if (pr.home && pr.target != null) homeStep(pr, h);
        if (pr.curve) curveStep(pr, h);
        const ox = pr.x, oz = pr.z;
        pr.x += pr.dx * pr.s * h; pr.z += pr.dz * pr.s * h;
        const bx = boxAt(pr.x, pr.z);
        if (bx && BREAKABLE[bx.ch].pierce) hitBox(bx, bx.hp); // черепки: разбились, снаряд летит дальше как по воздуху
        else if (bx) { // попал в ящик: ящик получает урон, снаряд пропадает
          const dmg = pr.dmg + (pr.dmgFar - pr.dmg) * Math.min(1, pr.went / (pr.dmgRange ?? pr.range));
          dead = true; events.push({ e: 'ph', id: pr.id, x: pr.x, z: pr.z, w: 1 });
          hitBox(bx, dmg);
          break;
        }
        if (pr.smash && blocksShot(tileAt(Math.floor(pr.x), Math.floor(pr.z)))) smashWall(Math.floor(pr.x), Math.floor(pr.z), pr.breach);
        if (pr.home && pr.target != null && !pr.bounced && blocksShot(tileAt(Math.floor(pr.x), Math.floor(pr.z)))) {
          // «Крученый» ударился о стену: отскакивает, как настоящий мяч, и дальше снова закручивается к цели
          const bx = blocksShot(tileAt(Math.floor(pr.x), Math.floor(oz))), bz = blocksShot(tileAt(Math.floor(ox), Math.floor(pr.z)));
          if (bx || !bz) pr.dx = -pr.dx;
          if (bz || !bx) pr.dz = -pr.dz;
          pr.x = ox; pr.z = oz;
          pr.bounced = true; pr.s *= 0.7; pr.age = 0;
          events.push({ e: 'bnc', id: pr.id, x: +pr.x.toFixed(2), z: +pr.z.toFixed(2), dx: +pr.dx.toFixed(4), dz: +pr.dz.toFixed(4), s: +pr.s.toFixed(1), k: 1 });
        } else if (pr.home && pr.target != null && blocksShot(tileAt(Math.floor(pr.x), Math.floor(pr.z)))) {
          // «Крученый» упёрся в угол стены — не разбивается, а скользит вдоль неё
          pr.x = ox; pr.z = oz;
          const sx = !blocksShot(tileAt(Math.floor(ox + pr.dx * pr.s * h), Math.floor(oz))), sz = !blocksShot(tileAt(Math.floor(ox), Math.floor(oz + pr.dz * pr.s * h)));
          if (sx && (!sz || Math.abs(pr.dx) >= Math.abs(pr.dz))) { pr.dx = Math.sign(pr.dx) || 1; pr.dz = 0; }
          else if (sz) { pr.dz = Math.sign(pr.dz) || 1; pr.dx = 0; }
          pr.x += pr.dx * pr.s * h; pr.z += pr.dz * pr.s * h;
        }
        pr.went += pr.s * h;
        if (pr.went >= pr.range) { dead = true; events.push({ e: 'ph', id: pr.id, x: pr.x, z: pr.z, w: 0 }); break; }
        if (blocksShot(tileAt(Math.floor(pr.x), Math.floor(pr.z)))) {
          if (pr.bounce && !pr.bounced) {
            // мяч отскакивает от стены, как настоящий: отражаем направление, он теряет скорость и катится чуть-чуть
            const bx = blocksShot(tileAt(Math.floor(pr.x), Math.floor(oz))), bz = blocksShot(tileAt(Math.floor(ox), Math.floor(pr.z)));
            if (bx || !bz) pr.dx = -pr.dx;
            if (bz || !bx) pr.dz = -pr.dz;
            pr.x = ox; pr.z = oz;
            pr.bounced = true; pr.target = null;
            // чем быстрее мяч летел (а он разгоняется с дальностью), тем дальше и сильнее отскок
            const k = Math.max(0.08, Math.min(1, pr.went / (pr.dmgRange ?? pr.range) * 1.3)), dist = +(pr.bounce.dist * k).toFixed(2);
            pr.s = Math.max(2, pr.bounce.speed * k); pr.vmax = pr.s; pr.acc = 0;
            pr.range = pr.went + dist;
            events.push({ e: 'bnc', id: pr.id, x: +pr.x.toFixed(2), z: +pr.z.toFixed(2), dx: +pr.dx.toFixed(4), dz: +pr.dz.toFixed(4), s: +pr.s.toFixed(1), l: dist, p: +k.toFixed(2) });
            continue;
          }
          dead = true; events.push({ e: 'ph', id: pr.id, x: pr.x, z: pr.z, w: 1 }); break;
        }
        for (const t of players.values()) {
          if (!t.alive || t.id === pr.owner || t.id === pr.skip || ally(t, players.get(pr.owner))) continue; // skip — тот, от кого отскочил «Цепной кулак»
          const r = FIGHTERS[t.fighter].radius + pr.r;
          if ((t.x - pr.x) ** 2 + (t.z - pr.z) ** 2 < r * r) {
            dead = true;
            const dmg = Math.round(Math.min(pr.cap ?? Infinity, pr.dmg + (pr.dmgFar - pr.dmg) * Math.min(1, pr.went / (pr.dmgRange ?? pr.range))));
            events.push({ e: 'ph', id: pr.id, x: pr.x, z: pr.z, w: 2, t: t.id, d: dmg });
            hurt(t, dmg, players.get(pr.owner));
            if (pr.chain) chainHop(pr, t, dmg);
            break;
          }
        }
      }
      if (dead) projectiles.splice(i, 1);
    }
    stepBoxes(dt);
    stepWalls(dt);
    for (let i = lobs.length - 1; i >= 0; i--) {
      const lb = lobs[i];
      lb.t += dt;
      if (lb.t >= lb.g.flight) { landLob(lb); lobs.splice(i, 1); }
    }
  }

  function snapshot() {
    const ps = [];
    for (const p of players.values()) {
      if (!p.joined) continue;
      ps.push({ id: p.id, n: p.name, f: p.fighter, x: +p.x.toFixed(3), z: +p.z.toFixed(3), hp: Math.round(p.hp), a: +p.aim.toFixed(3),
        al: p.alive, b: p.alive && isBush(p.x, p.z), am: +(p.ammo + p.reloadT / FIGHTERS[p.fighter].attack.reload).toFixed(2),
        k: p.kills, d: p.deaths, l: p.life, rt: p.alive ? 0 : +p.respawnT.toFixed(1),
        ...(p.gadget != null ? { g: p.gcd[p.gadget] && +p.gcd[p.gadget].toFixed(1), gi: p.gadget } : {}),
        ...((p.charged || p.carryLvl != null) && p.alive ? { ch: p.charged?.kind === 'lob' ? 2 : p.carryLvl != null ? 3 : 1 } : {}), ...(p.maxHp || p.cubes || (p.hpX ?? 1) !== 1 ? { mh: maxHpOf(p) } : {}), ...(p.cubes ? { cb: p.cubes } : {}), ...(p.god ? { gd: 1 } : {}), ...(p.role ? { rl: p.role } : {}), ...(p.team != null ? { tm: p.team } : {}),
        ...(p.holdT > 0 && p.alive ? { hd: Math.round(holdBonus(FIGHTERS[p.fighter].attack, p.holdT, p)), hp1: holdPower(FIGHTERS[p.fighter].attack, holdBonus(FIGHTERS[p.fighter].attack, p.holdT, p) || 0) } : {}),
        ...(p.cg?.size ? { cg: [...p.cg].map(([id, v]) => [id, +v.toFixed(2)]) } : {}) }); // круги заряда Доминика
    }
    // самонаводящиеся мячи меняют курс, поэтому их положение рассылаем каждый тик
    const hm = projectiles.filter((pr) => pr.home || pr.curve).map((pr) => [pr.id, +pr.x.toFixed(2), +pr.z.toFixed(2), +pr.dx.toFixed(3), +pr.dz.toFixed(3), +pr.s.toFixed(1)]);
    // ящики, которые побиты или сломаны (у остальных полное здоровье), и банки на земле
    const bx = []; for (const [k, b] of boxes) if (b.hp < b.max) bx.push([k, Math.round(b.hp)]);
    return JSON.stringify({ t: 's', time: +time.toFixed(3), p: ps, e: events, ...(hm.length ? { h: hm } : {}),
      ...(bx.length ? { bx } : {}), ...(brokenWalls.size ? { bw: [...brokenWalls.keys()] } : {}), ...(cubes.length ? { cu: cubes.map((c) => [c.id, c.x, c.z]) } : {}) });
  }


  // подключение игрока: send(строка) — как отправить ему сообщение
  function connect(send, opts = {}) {
    const p = { id: nextId++, send, bot: !!opts.bot, ...(opts.extra || {}), name: 'Игрок', fighter: DEFAULT_FIGHTER, x: 0, z: 0, aim: 0, kills: 0, deaths: 0, joined: false, shoot: false, want: null };
    players.set(p.id, p);
    return {
      player: p,
      message(m) {
        if (m.t === 'join' && !p.joined) {
          p.name = String(m.name || 'Игрок').slice(0, 16);
          p.role = m.rl === 'owner' || m.rl === 'dev' || m.rl === 'ok' ? m.rl : null; // значок у ника
          p.fighter = FIGHTERS[m.fighter] ? m.fighter : DEFAULT_FIGHTER;
          p.gadget = Number.isInteger(m.gadget) && FIGHTERS[p.fighter].gadgets?.[m.gadget] ? m.gadget : null;
          p.joined = true;
          spawn(p);
          send?.(JSON.stringify({ t: 'welcome', id: p.id, map: MAP_ROWS }));
        } else if (m.t === 'in' && p.joined) {
          if (m.l === p.life && Number.isFinite(m.x) && Number.isFinite(m.z)) p.want = { x: m.x, z: m.z };
          if (Number.isFinite(m.a)) p.aim = m.a;
          p.shoot = !!m.s;
          if (Number.isFinite(m.ad)) p.aimDist = m.ad;
          if (Number.isInteger(m.g)) p.gq = m.g;
        }
      },
      close() { players.delete(p.id); events.push({ e: 'left', id: p.id }); },
    };
  }

  // один шаг матча + рассылка состояния
  function tick(beforeStep) {
    beforeStep?.(players, TICK);
    step(TICK);
    const msg = snapshot();
    events = [];
    for (const p of players.values()) if (p.joined && p.send) p.send(msg);
  }

  // убрать игрока из матча (режим разраба: удаление ботов)
  function remove(id) {
    if (!players.delete(id)) return;
    for (let i = projectiles.length - 1; i >= 0; i--) if (projectiles[i].owner === id) { events.push({ e: 'ph', id: projectiles[i].id, x: projectiles[i].x, z: projectiles[i].z, w: 0 }); projectiles.splice(i, 1); }
    events.push({ e: 'left', id });
  }

  // новый раунд («Нокаут»): снаряды исчезают, все снова на своих местах
  function newRound() {
    for (const pr of projectiles) events.push({ e: 'ph', id: pr.id, x: pr.x, z: pr.z, w: 0 });
    projectiles.length = 0; lobs.length = 0;
    for (const p of players.values()) if (p.joined) { p.cubes = 0; p.carryLvl = null; p.cg?.clear?.(); spawn(p); }
  }

  return { connect, tick, players, remove, newRound };
}
