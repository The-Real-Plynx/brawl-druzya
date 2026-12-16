// Логика матча. Работает и на сервере (Node), и прямо в браузере (режим с ботами).
import { MAP_ROWS, MAP_W, MAP_H, spawnPoints, moveCircle, tileAt, blocksShot, isBush } from './map.js';
import { FIGHTERS, DEFAULT_FIGHTER } from './fighters.js';

export const TICK = 1 / 30;
const RESPAWN = 3;
const REGEN_DELAY = 3, REGEN_RATE = 0.12; // доля здоровья в секунду

export function createGame() {
  // ---------- матч ----------
  const players = new Map();
  const projectiles = [];
  const lobs = []; // навесные удары в полёте
  let nextId = 1, time = 0, events = [];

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
    Object.assign(p, { x: s.x, z: s.z, hp: p.maxHp ?? def.hp, alive: true, ammo: def.attack.ammo, reloadT: 0, cdT: 0, lastHurt: -99, lastShot: -99,
      gcd: (def.gadgets || []).map(() => 0), gq: null, charged: null });
    events.push({ e: 'spawn', id: p.id });
  }

  function fire(p) {
    const a = FIGHTERS[p.fighter].attack;
    if (p.charged) { // заряженный гаджетом удар: «Крученый» или «Свеча»
      const g = p.charged; p.charged = null;
      if (g.kind === 'lob') fireLob(p, g); else fireHoming(p, g);
      return;
    }
    const n = a.bullets, spread = (a.spreadDeg * Math.PI) / 180;
    for (let k = 0; k < n; k++) {
      const ang = p.aim + (n > 1 ? -spread / 2 + (spread * k) / (n - 1) : 0);
      // скорость может расти в полёте (accel/maxSpeed), урон может расти с дальностью (damageFar)
      const pr = { id: nextId++, owner: p.id, x: p.x, z: p.z, dx: Math.sin(ang), dz: Math.cos(ang), s: a.speed,
        vmax: a.maxSpeed ?? a.speed, acc: a.accel ?? 0, range: a.range, went: 0,
        dmg: a.damage, dmgFar: a.damageFar ?? a.damage, r: a.radius, bounce: a.bounce };
      projectiles.push(pr);
      events.push({ e: 'proj', id: pr.id, o: p.id, x: +pr.x.toFixed(2), z: +pr.z.toFixed(2), dx: +pr.dx.toFixed(4), dz: +pr.dz.toFixed(4), s: pr.s, mx: pr.vmax, ac: pr.acc, l: a.range, c: a.color, v: a.visual || 'orb', r: a.radius });
    }
    p.ammo -= 1;
    p.cdT = a.cooldown;
    p.lastShot = time;
  }

  // ---------- гаджеты ----------
  const seesTarget = (t, x, z) => !(isBush(t.x, t.z) && Math.hypot(t.x - x, t.z - z) > 2.6); // в кустах не видно издалека
  function nearestEnemy(owner, x, z, maxD) {
    let best = null, bd = maxD;
    for (const t of players.values()) {
      if (!t.alive || !t.joined || t.id === owner) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bd && seesTarget(t, x, z)) { bd = d; best = t; }
    }
    return best;
  }
  function useGadget(p, i) {
    const g = FIGHTERS[p.fighter].gadgets?.[i];
    if (!g || i !== p.gadget || p.gcd[i] > 0) return; // в бою работает только взятый гаджет
    p.gcd[i] = g.cooldown;
    if (g.kind === 'homing' || g.kind === 'lob') {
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
      const lb = { id: nextId++, owner: p.id, x: cl(p.x + Math.sin(aim) * d, MAP_W), z: cl(p.z + Math.cos(aim) * d, MAP_H), t: 0, g };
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
        if (!t.alive || !t.joined || t.id === p.id) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        if (d > g.seek || !seesTarget(t, p.x, p.z)) continue;
        let da = Math.atan2(t.x - p.x, t.z - p.z) - ang; da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
        if (da > Math.PI / 2) continue; // за спиной не ищем
        const score = da * 3 + d * 0.1 + (da > cone ? 10 : 0); // важнее, насколько точно целился
        if (score < best) { best = score; target = t; }
      }
      const pr = { id: nextId++, owner: p.id, x: p.x, z: p.z, dx: Math.sin(ang), dz: Math.cos(ang), s: g.speed ?? a.speed + 4,
        vmax: g.maxSpeed ?? a.maxSpeed ?? a.speed, acc: g.accel ?? a.accel ?? 0, range: g.range, went: 0,
        dmg: a.damage, dmgFar: a.damageFar ?? a.damage, dmgRange: a.range, r: a.radius, bounce: a.bounce, home: g, target: target?.id ?? null,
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
      if (!t.alive || t.id === lb.owner) continue;
      const d = Math.hypot(t.x - lb.x, t.z - lb.z), r = FIGHTERS[t.fighter].radius;
      if (d > g.edge + r) continue;
      const dmg = d <= g.center + r * 0.5 ? g.damageCenter : g.damage;
      events.push({ e: 'hit', t: t.id, x: +t.x.toFixed(2), z: +t.z.toFixed(2), d: dmg, c: dmg === g.damageCenter ? 1 : 0 });
      hurt(t, dmg, owner);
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
        p.moveBudget = Math.min((p.moveBudget ?? 0) + def.speed * dt * 1.2, def.speed * 0.8);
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
        p.reloadT += dt;
        if (p.reloadT >= a.reload) { p.ammo++; p.reloadT = 0; }
      } else p.reloadT = 0;
      if (p.shoot && p.ammo >= 1 && p.cdT <= 0) fire(p);
      // гаджеты
      if (p.gcd) for (let i = 0; i < p.gcd.length; i++) if (!p.charged) p.gcd[i] = Math.max(0, p.gcd[i] - dt); // пока мяч заряжен, перезарядка стоит
      if (p.gq != null) { useGadget(p, p.gq); p.gq = null; }
      // лечение вне боя
      const rd = p.regenDelay ?? REGEN_DELAY;
      const mh = p.maxHp ?? def.hp;
      if (time - p.lastHurt > rd && time - p.lastShot > rd && p.hp < mh)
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
        const ox = pr.x, oz = pr.z;
        pr.x += pr.dx * pr.s * h; pr.z += pr.dz * pr.s * h;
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
          if (!t.alive || t.id === pr.owner) continue;
          const r = FIGHTERS[t.fighter].radius + pr.r;
          if ((t.x - pr.x) ** 2 + (t.z - pr.z) ** 2 < r * r) {
            dead = true;
            const dmg = Math.round(pr.dmg + (pr.dmgFar - pr.dmg) * Math.min(1, pr.went / (pr.dmgRange ?? pr.range)));
            events.push({ e: 'ph', id: pr.id, x: pr.x, z: pr.z, w: 2, t: t.id, d: dmg });
            hurt(t, dmg, players.get(pr.owner));
            break;
          }
        }
      }
      if (dead) projectiles.splice(i, 1);
    }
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
        ...(p.charged && p.alive ? { ch: p.charged.kind === 'lob' ? 2 : 1 } : {}), ...(p.maxHp ? { mh: p.maxHp } : {}), ...(p.god ? { gd: 1 } : {}), ...(p.role ? { rl: p.role } : {}) });
    }
    // самонаводящиеся мячи меняют курс, поэтому их положение рассылаем каждый тик
    const hm = projectiles.filter((pr) => pr.home).map((pr) => [pr.id, +pr.x.toFixed(2), +pr.z.toFixed(2), +pr.dx.toFixed(3), +pr.dz.toFixed(3), +pr.s.toFixed(1)]);
    return JSON.stringify({ t: 's', time: +time.toFixed(3), p: ps, e: events, ...(hm.length ? { h: hm } : {}) });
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

  return { connect, tick, players, remove };
}
