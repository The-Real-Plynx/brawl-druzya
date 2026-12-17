// Главное меню: боец в 3D на подиуме, профиль, ресурсы, выбор бойца и режима.
import * as THREE from 'three';
import { FIGHTERS, DEFAULT_FIGHTER, PLAYABLE } from '@shared/fighters.js';
import { buildFighter } from './fighterModel.js';
import { portrait } from './portrait.js';
import { toon, withOutline } from './toon.js';
import { progressChanged, account } from './account.js';
import { paintAvatar, badgeHtml } from './profile.js';
import { devModes, findDevMode } from './dev.js';
import { MAPS } from '@shared/map.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('bd_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bd_' + k, JSON.stringify(v)); } catch {} progressChanged(); },
};
export const profile = {
  get name() { return store.get('name2', '') || 'Игрок'; },
  set name(v) { store.set('name2', v); },
  get avatar() { return store.get('avatar', ''); },
  set avatar(v) { store.set('avatar', v); },
  get role() { return account.user?.role || null; }, // значок: только от сервера
  get fighter() { const f = store.get('fighter', DEFAULT_FIGHTER); return PLAYABLE.includes(f) ? f : DEFAULT_FIGHTER; },
  set fighter(v) { store.set('fighter', v); },
  get mode() { const m = store.get('mode', 'bots'); return MODES[m] || findDevMode(m)?.maps.length ? m : 'bots'; },
  set mode(v) { store.set('mode', v); },
  coins: () => store.get('coins', 0),
  trophies: (f) => store.get('tr_' + f, 0),
  totalTrophies() { return PLAYABLE.reduce((s, f) => s + this.trophies(f), 0); },
  // гаджеты: купленные (номера) и взятый в бой у каждого бойца
  ownedGadgets: (f) => store.get('gown_' + f, []),
  gadget(f) { const g = store.get('gsel_' + f, null); return this.ownedGadgets(f).includes(g) && this.gadgetOpen(f, g) ? g : null; },
  // закрытые гаджеты (locked: 'maxed') — только при полной прокачке бойца (прокачки пока нет) или со статусом разработчика
  isDev: () => store.get('devstatus', false),
  maxed: (f) => false, // TODO: когда появится прокачка — true, если боец прокачан полностью
  gadgetOpen(f, i) { const g = FIGHTERS[f].gadgets?.[i]; return !g?.locked || this.isDev() || this.maxed(f); },
  setGadget(f, i) { store.set('gsel_' + f, i); },
  buyGadget(f, i) {
    const price = FIGHTERS[f].gadgets[i].price || 0;
    if (this.ownedGadgets(f).includes(i) || this.coins() < price) return false;
    store.set('coins', this.coins() - price);
    store.set('gown_' + f, [...this.ownedGadgets(f), i]);
    return true;
  },
  addCoins(n) { store.set('coins', Math.max(0, this.coins() + n)); }, // режим разраба
  // награда за выбивание: +10 монет, +1 кубок бойцу
  reward(f) { store.set('coins', this.coins() + 10); store.set('tr_' + f, this.trophies(f) + 1); },
};

const MODES = {
  bots: { name: 'Схватка с ботами', desc: 'Ты и 4 бота, каждый сам за себя. Работает без сервера.' },
  training: { name: 'Тренировочная пещера', desc: 'Пещера с роботами: мыши, боксёры, босс и снайпер, который стреляет в ответ.' },
  knockout: { name: 'Нокаут', desc: '3 на 3 с ботами. Выбитый ждёт следующего раунда. Всего 3 раунда, кто выиграл 2, тот победил.' },
  showdown: { name: 'Столкновение', desc: 'Ты и 9 ботов на Карте Ивана. Выбитые не возвращаются, побеждает последний.' },
  online: { name: 'Схватка онлайн', desc: 'Все против всех с друзьями. Нужен запущенный сервер игры.' },
};

export function setupLobby(renderer, { offlineOnly, onPlay }) {
  const scene = new THREE.Scene();
  // фон: градиент с лучами
  const bg = document.createElement('canvas'); bg.width = 512; bg.height = 512;
  const g = bg.getContext('2d');
  const grad = g.createRadialGradient(256, 300, 20, 256, 300, 420);
  grad.addColorStop(0, '#4fd1ff'); grad.addColorStop(0.55, '#2f6bff'); grad.addColorStop(1, '#2a1f8f');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
  g.globalAlpha = 0.09; g.fillStyle = '#fff';
  for (let i = 0; i < 16; i += 2) { g.beginPath(); g.moveTo(256, 300); g.arc(256, 300, 700, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2); g.fill(); }
  const bgTex = new THREE.CanvasTexture(bg); bgTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = bgTex;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x6a5acd, 1.6));
  const key = new THREE.DirectionalLight(0xfff2dd, 2.4); key.position.set(2, 5, 4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fe8ff, 1.5); rim.position.set(-3, 3, -4); scene.add(rim);

  // подиум
  const pod = new THREE.Group();
  const base = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.35, 40), toon(0xffc94d)), 0.05);
  base.position.y = -0.175; base.receiveShadow = true;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.04, 40), toon(0xfff1b8));
  top.position.y = 0.01; top.receiveShadow = true;
  pod.add(base, top);
  scene.add(pod);

  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  let holder = new THREE.Group(), model = null, spin = -0.35, drag = null, t = 0;
  scene.add(holder);

  let shownId = null;
  async function showFighter(id) {
    shownId = id;
    const m = await buildFighter(FIGHTERS[id]);
    if (id !== shownId) return;
    holder.clear();
    m.root.scale.setScalar(1.35);
    m.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    holder.add(m.root);
    model = m;
    holder.scale.setScalar(0.01); // появление «пружинкой»
    if (id !== profile.fighter) return;
    $('fname').textContent = FIGHTERS[id].name.toUpperCase();
    $('fdesc').textContent = FIGHTERS[id].description;
    $('ftrophy').textContent = profile.trophies(id);
    fillGadgets(id);
  }

  // гаджеты бойца: купить за монеты, в бой берётся только один
  let confirmBuy = null;
  function fillGadgets(id, boxId = 'fgadgets') {
    const box = $(boxId), gs = FIGHTERS[id].gadgets || [];
    const tipText = (t) => { const el = box.querySelector('.gtip'); if (el) el.textContent = t; };
    box.innerHTML = '';
    if (!gs.length) return;
    const owned = profile.ownedGadgets(id), sel = profile.gadget(id);
    gs.forEach((g, i) => {
      const b = document.createElement('button');
      const has = owned.includes(i), on = sel === i, ask = confirmBuy === i;
      if (!profile.gadgetOpen(id, i)) { // закрыт до полной прокачки
        b.className = 'gchip locked';
        b.title = g.desc;
        b.innerHTML = `<span class="gci">🔒</span><span class="gct"><b>${g.name}</b><small>Полная прокачка</small></span>`;
        b.onclick = () => tipText(`«${g.name}» откроется, когда ${FIGHTERS[id].name} будет полностью прокачан. ${g.desc}`);
        box.append(b);
        return;
      }
      b.className = 'gchip' + (on ? ' on' : '') + (has ? ' own' : '') + (ask ? ' ask' : '');
      b.title = g.desc;
      const state = on ? 'В бою ✓' : has ? 'Взять' : ask ? 'Купить?' : `<i class="ico coin"></i>${g.price}`;
      b.innerHTML = `<span class="gci">${g.icon}</span><span class="gct"><b>${g.name}</b><small>${state}</small></span>`;
      b.onclick = () => {
        if (has) profile.setGadget(id, on ? null : i);
        else if (profile.coins() < g.price) { b.classList.add('poor'); tipText(`Нужно ${g.price} монет, у тебя ${profile.coins()}. Выбивай соперников: +10 за каждого.`); return; }
        else if (!ask) { confirmBuy = i; fillGadgets(id, boxId); return; }
        else if (profile.buyGadget(id, i)) { profile.setGadget(id, i); refreshTop(); }
        confirmBuy = null;
        fillGadgets(id, boxId);
        onGadgetsChanged(id);
      };
      box.append(b);
    });
    const tip = document.createElement('div');
    tip.className = 'gtip';
    tip.textContent = confirmBuy != null ? `Нажми ещё раз, чтобы купить «${gs[confirmBuy].name}» за ${gs[confirmBuy].price} монет.` : sel != null ? gs[sel].desc + ' Клавиша Q.' : 'В бой можно взять один гаджет.';
    box.append(tip);
  }

  // ---------- интерфейс ----------
  function refreshTop() {
    $('pname').textContent = profile.name;
    paintAvatar($('pavatar'), profile.avatar, profile.name);
    $('pbadge').innerHTML = badgeHtml(profile.role);
    $('coins').textContent = profile.coins().toLocaleString('ru-RU');
    $('trophies').textContent = profile.totalTrophies();
    $('fsCoins').textContent = profile.coins().toLocaleString('ru-RU');
    $('modeName').textContent = (MODES[profile.mode]?.name ?? findDevMode(profile.mode)?.name ?? '')
      + (profile.mode === 'knockout' && MAPS[store.get('komap')] ? ' · ' + MAPS[store.get('komap')].title : '');
  }
  if (offlineOnly && profile.mode === 'online') profile.mode = 'bots';
  refreshTop();
  showFighter(profile.fighter);

  const open = (id) => { $(id).hidden = false; };
  const close = (id) => { $(id).hidden = true; };
  document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => close(b.dataset.close)));

  // профиль
  $('profile').onclick = () => { $('nameInput').value = profile.name === 'Игрок' ? '' : profile.name; open('namePanel'); setTimeout(() => $('nameInput').focus(), 50); };
  const saveName = () => { profile.name = $('nameInput').value.trim().slice(0, 16) || 'Игрок'; refreshTop(); close('namePanel'); };
  $('nameSave').onclick = saveName;
  $('nameInput').onkeydown = (e) => { if (e.key === 'Enter') saveName(); };

  // ---------- экран «Бойцы»: сетка карточек → карточка бойца с 3D-моделью ----------
  const RARITY = {
    common: { name: 'Обычный', color: '#a9bfd4' },
    rare: { name: 'Редкий', color: '#5be36b' },
    super: { name: 'Сверхредкий', color: '#3fa9f5' },
    epic: { name: 'Эпический', color: '#b25cff' },
    mythic: { name: 'Мифический', color: '#ff4d5e' },
    legendary: { name: 'Легендарный', color: '#ffd23f' },
  };
  const RORDER = Object.keys(RARITY);
  const rarityOf = (id) => RARITY[FIGHTERS[id].rarity] ? FIGHTERS[id].rarity : 'common';
  let viewing = null; // открытая карточка бойца (null — показана сетка)
  const fsOpen = () => !$('fightersScreen').hidden;
  const detailOpen = () => fsOpen() && viewing != null;
  try { $('fsSort').value = store.get('fsort', 'rarity'); } catch {}
  if (!$('fsSort').value) $('fsSort').value = 'rarity';

  function sortedIds() {
    const by = $('fsSort').value, ids = [...PLAYABLE];
    const name = (a, b) => FIGHTERS[a].name.localeCompare(FIGHTERS[b].name, 'ru', { numeric: true });
    if (by === 'trophies') return ids.sort((a, b) => profile.trophies(b) - profile.trophies(a) || name(a, b));
    if (by === 'name') return ids.sort(name);
    return ids.sort((a, b) => RORDER.indexOf(rarityOf(a)) - RORDER.indexOf(rarityOf(b)) || PLAYABLE.indexOf(a) - PLAYABLE.indexOf(b));
  }
  function card(id) {
    const f = FIGHTERS[id], r = RARITY[rarityOf(id)];
    const b = document.createElement('button');
    b.className = 'fs-card' + (id === profile.fighter ? ' cur' : '');
    b.dataset.id = id;
    b.style.setProperty('--rc', r.color);
    b.title = `${f.name} · ${r.name}`;
    b.innerHTML = `<span class="fs-pic">${thumbs[id] ? `<img alt="" src="${thumbs[id]}">` : ''}</span>`
      + `<span class="fs-ct"><i class="ico trophy"></i>${profile.trophies(id)}</span>`
      + (id === profile.fighter ? '<span class="fs-badge">В бою</span>' : '')
      + `<span class="fs-cn">${f.name}</span>`;
    b.onclick = () => openDetail(id);
    return b;
  }
  function fillGrid() {
    const grid = $('fighterGrid'), byRarity = $('fsSort').value === 'rarity';
    grid.innerHTML = '';
    let last = null;
    for (const id of sortedIds()) {
      const r = rarityOf(id);
      if (byRarity && r !== last) {
        last = r;
        const n = PLAYABLE.filter((x) => rarityOf(x) === r).length;
        const h = document.createElement('div');
        h.className = 'fs-sec'; h.style.setProperty('--rc', RARITY[r].color);
        h.innerHTML = `<b>${RARITY[r].name}</b><span>${n}</span>`;
        grid.append(h);
      }
      grid.append(card(id));
    }
    $('fsCount').textContent = `${PLAYABLE.length}/${PLAYABLE.length}`;
  }
  function statRows(f) {
    const a = f.attack;
    const dmg = a.damageFar ? `${a.damage}–${a.damageFar}` : a.bullets > 1 ? `${a.bullets} × ${a.damage}` : `${a.damage}`;
    const dmgMax = a.damageFar || a.damage * a.bullets;
    return [
      ['Здоровье', f.hp.toLocaleString('ru-RU'), f.hp / 4000, 'hp'],
      ['Урон', dmg, dmgMax / 1800, 'dmg'],
      ['Дальность', `${a.range} клеток`, a.range / 13, 'rng'],
      ['Скорость', `${f.speed}`, f.speed / 6, 'spd'],
      ['Заряды', `${a.ammo} · перезарядка ${a.reload} с`, a.ammo / 4, 'amm'],
    ];
  }
  function gadgetsTitle(id) {
    const gs = FIGHTERS[id].gadgets || [];
    return gs.length ? `Гаджеты · куплено ${profile.ownedGadgets(id).length} из ${gs.length}` : 'Гаджеты';
  }
  function onGadgetsChanged(id) { if (detailOpen() && viewing === id) $('fsGadBlock').querySelector('h3').textContent = gadgetsTitle(id); }
  function fillDetail(id) {
    const f = FIGHTERS[id], r = RARITY[rarityOf(id)];
    $('fsDetail').style.setProperty('--rc', r.color);
    $('fsRarity').textContent = r.name;
    $('fsName').textContent = f.name.toUpperCase();
    $('fsTrophy').textContent = profile.trophies(id);
    $('fsDesc').textContent = f.description;
    $('fsStats').innerHTML = statRows(f).map(([n, v, k, c]) =>
      `<div class="fs-stat ${c}"><span class="sn">${n}</span><b class="sv">${v}</b><span class="sb"><i style="width:${Math.round(Math.max(0.08, Math.min(1, k)) * 100)}%"></i></span></div>`).join('');
    $('fsAttackName').textContent = f.attack.title || 'обычная';
    $('fsAttack').textContent = f.attack.desc || f.description;
    $('fsGadBlock').querySelector('h3').textContent = gadgetsTitle(id);
    if ((f.gadgets || []).length) fillGadgets(id, 'fsGadgets');
    else $('fsGadgets').innerHTML = '<div class="gtip">У этого бойца пока нет гаджетов.</div>';
    const cur = id === profile.fighter;
    $('fsPick').textContent = cur ? 'В БОЮ ✓' : 'ВЫБРАТЬ';
    $('fsPick').classList.toggle('cur', cur);
  }
  function openDetail(id) {
    viewing = id; confirmBuy = null;
    fillDetail(id); showFighter(id);
    $('fsGridView').hidden = true; $('fsDetail').hidden = false; $('fsSortBox').hidden = true;
    $('fightersScreen').classList.add('detail');
    $('fsDetail').querySelector('.fs-info').scrollTop = 0;
  }
  function showGrid() {
    if (viewing != null && viewing !== profile.fighter) showFighter(profile.fighter);
    viewing = null; confirmBuy = null;
    $('fsGridView').hidden = false; $('fsDetail').hidden = true; $('fsSortBox').hidden = false;
    $('fightersScreen').classList.remove('detail');
    fillGrid();
  }
  function openFighters() { $('lobby').classList.add('fs-open'); open('fightersScreen'); showGrid(); $('fsGridView').scrollTop = 0; }
  function closeFighters() {
    showGrid();
    $('lobby').classList.remove('fs-open'); close('fightersScreen');
  }
  $('btnFighters').onclick = openFighters;
  $('fsBack').onclick = () => (viewing != null ? showGrid() : closeFighters());
  $('fsSort').onchange = () => { store.set('fsort', $('fsSort').value); fillGrid(); };
  $('fsPick').onclick = () => {
    if (viewing !== profile.fighter) { profile.fighter = viewing; confirmBuy = null; refreshTop(); showFighter(viewing); refreshTileIcon(); }
    closeFighters();
  };
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && fsOpen()) $('fsBack').onclick(); });

  // режимы
  $('modeBtn').onclick = () => {
    const list = $('modeList'); list.innerHTML = '';
    for (const [id, m] of Object.entries(MODES)) {
      const b = document.createElement('button');
      b.className = 'mcell' + (id === profile.mode ? ' sel' : '');
      b.disabled = offlineOnly && id === 'online';
      b.innerHTML = `<b>${m.name}</b><span>${b.disabled ? 'Появится, когда игра будет на сервере.' : m.desc}</span>`;
      b.onclick = () => { profile.mode = id; refreshTop(); close('modePanel'); };
      list.append(b);
      if (id === 'knockout') koMapPicker(b, list); // у «Нокаута» стрелочка: выезжают карты на выбор
    }
    // свои режимы из режима разраба
    for (const m of devModes()) {
      const b = document.createElement('button');
      b.className = 'mcell own' + (m.id === profile.mode ? ' sel' : '');
      b.disabled = !m.maps.length;
      const n = m.maps.length;
      b.innerHTML = `<b>${m.name.replace(/[<&]/g, '')}</b><span>${n ? `${(m.summary || 'Свой режим, бой с ботами').replace(/[<&]/g, '')} · ${n} ${n === 1 ? 'карта' : n < 5 ? 'карты' : 'карт'}` : 'Карт пока нет: добавь их в панели «Разраб».'}</span>`;
      b.onclick = () => { profile.mode = m.id; refreshTop(); close('modePanel'); };
      list.append(b);
    }
    open('modePanel');
  };

  // «Нокаут»: стрелочка › справа, нажал — она вниз, выезжают карты, выбираешь одну
  const KO_MAPS = ['knockout', 'knockout2'];
  function koMapPicker(cell, list) {
    const maps = KO_MAPS.filter((k) => MAPS[k]);
    if (!maps.length) return;
    const arrow = document.createElement('i');
    arrow.className = 'mx'; arrow.textContent = '›';
    cell.classList.add('has-mx'); cell.append(arrow);
    const box = document.createElement('div');
    box.className = 'komaps';
    const cur = maps.includes(store.get('komap')) ? store.get('komap') : maps[0];
    for (const k of maps) {
      const c = document.createElement('button');
      c.className = 'komap' + (k === cur ? ' sel' : '');
      c.append(mapPreview(MAPS[k].rows));
      c.insertAdjacentHTML('beforeend', `<b>${MAPS[k].title || k}</b>`);
      c.onclick = () => { store.set('komap', k); profile.mode = 'knockout'; refreshTop(); close('modePanel'); };
      box.append(c);
    }
    arrow.onclick = (e) => { e.stopPropagation(); const on = !box.classList.contains('open'); box.classList.toggle('open', on); arrow.classList.toggle('open', on); };
    list.append(box);
  }
  // маленькая картинка карты: клетки разного цвета
  function mapPreview(rows) {
    const cv = document.createElement('canvas'), s = 4;
    cv.width = rows[0].length * s; cv.height = rows.length * s;
    const g = cv.getContext('2d');
    const C = { '#': '#a86ec8', o: '#4a2a9a', x: '#c94a70', k: '#c94a70', '*': '#2f9e3a', '~': '#16b3c6', S: '#ffd84d' };
    g.fillStyle = '#3c2560'; g.fillRect(0, 0, cv.width, cv.height);
    rows.forEach((r, j) => [...r].forEach((ch, i) => { if (C[ch]) { g.fillStyle = C[ch]; g.fillRect(i * s, j * s, s, s); } }));
    return cv;
  }

  // приглашение друга
  const openInvite = () => {
    const link = window.BRAVL_SHARE_URL || location.origin + '/';
    $('inviteLink').value = link;
    $('inviteCopy').textContent = 'Копировать';
    $('inviteNote').textContent = offlineOnly
      ? 'Пока друг сможет играть с ботами, совместные бои заработают, когда игра будет на сервере. Чтобы ссылка открылась у друга, включи доступ кнопкой «Поделиться» на этой странице.'
      : 'Друг откроет ссылку, выберет режим «Схватка онлайн» и окажется с тобой на одной арене.';
    open('invitePanel');
  };
  document.querySelectorAll('.invite').forEach((b) => (b.onclick = openInvite));
  $('inviteCopy').onclick = () => {
    const done = () => { $('inviteCopy').textContent = 'Скопировано'; };
    navigator.clipboard?.writeText($('inviteLink').value).then(done, () => { $('inviteLink').select(); });
  };

  $('playBig').onclick = () => onPlay({ name: profile.name, fighter: profile.fighter, mode: profile.mode, gadget: profile.gadget(profile.fighter) });

  // вращение бойца мышью или пальцем
  const cv = renderer.domElement;
  const down = (e) => { if (!$('lobby').hidden) drag = e.clientX; };
  const move = (e) => { if (drag != null) { spin += (e.clientX - drag) * 0.012; drag = e.clientX; } };
  const up = () => { drag = null; };
  cv.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up);

  // портреты бойцов для списка (и для кнопки «Бойцы» в меню)
  const thumbs = {};
  (async () => {
    const ids = [profile.fighter, ...PLAYABLE.filter((x) => x !== profile.fighter)];
    for (const id of ids) {
      try { thumbs[id] = await portrait(id); } catch (e) { console.warn('портрет', id, e); continue; }
      if (id === profile.fighter) refreshTileIcon();
      if (fsOpen() && viewing == null) { const img = document.querySelector(`#fighterGrid .fs-card[data-id="${id}"] .fs-pic`); if (img) img.innerHTML = `<img alt="" src="${thumbs[id]}">`; }
    }
  })();
  function refreshTileIcon() {
    portrait(profile.fighter).then((url) => { $('btnFighters').querySelector('.ico, .tile-pic').outerHTML = `<img class="tile-pic" alt="" src="${url}">`; }, () => {});
  }

  function resize() {
    cam.aspect = innerWidth / innerHeight;
    const narrow = cam.aspect < 1;
    // в карточке бойца модель сдвигается: влево от панели (компьютер) или вверх над ней (телефон)
    if (detailOpen()) {
      if (narrow) cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.2, innerWidth, innerHeight);
      else cam.setViewOffset(innerWidth, innerHeight, Math.min(230, innerWidth * 0.2), 0, innerWidth, innerHeight);
    } else cam.clearViewOffset();
    cam.fov = narrow ? 50 : 30;
    cam.position.set(0, narrow ? 1.6 : 1.5, narrow ? (detailOpen() ? 10 : 7.4) : 8);
    cam.lookAt(0, narrow ? 0.35 : 0.55, 0);
    cam.updateProjectionMatrix();
  }

  return {
    refresh() { refreshTop(); showFighter(profile.fighter); refreshTileIcon(); },
    render(dt) {
      t += dt;
      resize();
      if (drag == null) spin += Math.sin(t * 0.5) * 0.002;
      holder.rotation.y = spin;
      const s = holder.scale.x;
      if (s < 0.999) holder.scale.setScalar(Math.min(1, s + (1.08 - s) * Math.min(1, dt * 10)));
      if (model) { model.update(dt, false); model.tick(dt); }
      pod.rotation.y += dt * 0.1;
      renderer.render(scene, cam);
    },
  };
}
