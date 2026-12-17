// Профиль игрока: ник, аватарка, значок роли. Для разработчиков — поиск игроков,
// выдача ролей и смена чужих ников/аватарок; для главного разработчика — запросы от разработчиков.
import { AVATAR_COLORS, AVATAR_ICONS, parseAvatar, cleanAvatar, ROLES, isDevRole } from '@shared/profile.js';
import { account, authed } from './account.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- значки ----------
// Свои символы, не эмодзи. Главный — золотая звезда-орден с камнем, разработчик — шестигранник с </>,
// авторизованный — галочка в зубчатом круге.
const SVG = {
  owner: `<svg viewBox="0 0 32 32" aria-hidden="true"><defs>
      <linearGradient id="bgO" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6a8"/><stop offset=".45" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff8a00"/></linearGradient>
      <linearGradient id="bgG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7ad9"/><stop offset=".5" stop-color="#b44cff"/><stop offset="1" stop-color="#3fd0ff"/></linearGradient></defs>
    <path d="M16 1.5l3.2 6.1 6.7-1.7-1.7 6.7 6.3 3.4-6.3 3.4 1.7 6.7-6.7-1.7L16 30.5l-3.2-6.1-6.7 1.7 1.7-6.7L1.5 16l6.3-3.4-1.7-6.7 6.7 1.7z" fill="url(#bgO)" stroke="#1c1838" stroke-width="2" stroke-linejoin="round"/>
    <path d="M16 8.5l5.5 7.5-5.5 7.5-5.5-7.5z" fill="url(#bgG)" stroke="#1c1838" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M16 10.5l2.2 3-2.2 1-2.2-1z" fill="#fff" opacity=".85"/></svg>`,
  dev: `<svg viewBox="0 0 32 32" aria-hidden="true"><defs>
      <linearGradient id="bgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ef0ff"/><stop offset="1" stop-color="#6a3cf0"/></linearGradient></defs>
    <path d="M16 2l12 7v14l-12 7-12-7V9z" fill="url(#bgD)" stroke="#1c1838" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M12.5 11.5L8.5 16l4 4.5M19.5 11.5l4 4.5-4 4.5M17.3 10l-2.6 12" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  ok: `<svg viewBox="0 0 32 32" aria-hidden="true"><defs>
      <linearGradient id="bgK" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7dff9b"/><stop offset="1" stop-color="#12a84a"/></linearGradient></defs>
    <path d="M16 2l3 2.6 3.9-.6 1.5 3.6 3.6 1.5-.6 3.9L30 16l-2.6 3 .6 3.9-3.6 1.5-1.5 3.6-3.9-.6L16 30l-3-2.6-3.9.6-1.5-3.6-3.6-1.5.6-3.9L2 16l2.6-3-.6-3.9 3.6-1.5L9.1 4l3.9.6z" fill="url(#bgK)" stroke="#1c1838" stroke-width="2" stroke-linejoin="round"/>
    <path d="M10.5 16.3l3.8 3.8 7.4-8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};
// у каждого значка свои id градиентов: иначе значок в спрятанном окне ломает остальные
let badgeN = 0;
export const badgeHtml = (role) => (SVG[role]
  ? `<i class="rbadge ${role}" title="${ROLES[role].name}">${SVG[role].replace(/bg([OGDK])/g, `bg$1${++badgeN}`)}</i>` : '');

// ---------- аватарки ----------
export function paintAvatar(el, avatar, name) {
  const a = parseAvatar(avatar);
  const [c1, c2] = AVATAR_COLORS[a.color];
  el.style.background = `linear-gradient(${c1}, ${c2})`;
  el.style.color = a.color === 7 ? '#fff' : '';
  el.classList.toggle('emo', a.icon !== 'letter');
  el.textContent = a.icon === 'letter' ? (String(name || 'И')[0] || 'И').toUpperCase() : AVATAR_ICONS[a.icon];
}
export const avatarHtml = (avatar, name, cls = '') => {
  const d = document.createElement('span'); d.className = 'avatar ' + cls; paintAvatar(d, avatar, name); return d.outerHTML;
};

// ---------- окно профиля ----------
let lobby, profile, panel, body;
let tab = 'me';
let toast = null;

// редактор ника и аватарки; save(name, avatar) → Promise<сообщение или ''>
// tag: показать поле тега (только разработчикам); save получает третьим аргументом тег без #
function editor(box, { name, avatar, tag, title, saveText, save }) {
  let cur = parseAvatar(avatar);
  box.innerHTML = `
    <div class="pf-head"><span class="pf-av"></span><div><div class="pf-nm"></div>${title || ''}</div></div>
    <label class="pf-lbl">Ник</label>
    <input class="pf-name" maxlength="16" placeholder="Игрок" autocomplete="off">
    ${tag != null ? `<label class="pf-lbl">Тег</label><div class="pf-tagrow"><span>#</span><input class="pf-tag" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>
      <p class="itext small pf-taghint">Латинские буквы и цифры, от 3 до 12. Пусто = тег по номеру.</p>` : ''}
    <label class="pf-lbl">Цвет</label><div class="pf-colors"></div>
    <label class="pf-lbl">Аватарка</label><div class="pf-icons"></div>
    <p class="acc-err" hidden></p>
    <button class="savebtn pf-save">${saveText || 'Сохранить'}</button>`;
  const q = (s) => box.querySelector(s);
  const inp = q('.pf-name');
  const tagInp = q('.pf-tag');
  if (tagInp) {
    tagInp.value = String(tag).replace(/^#/, '');
    tagInp.oninput = () => { tagInp.value = tagInp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); };
  }
  inp.value = name === 'Игрок' ? '' : name;
  const draw = () => {
    const nm = inp.value.trim() || 'Игрок';
    paintAvatar(q('.pf-av'), cleanAvatar(`${cur.color}:${cur.icon}`), nm);
    q('.pf-nm').textContent = nm;
    box.querySelectorAll('.pf-colors button').forEach((b) => b.classList.toggle('on', +b.dataset.c === cur.color));
    box.querySelectorAll('.pf-icons button').forEach((b) => { b.classList.toggle('on', b.dataset.i === cur.icon); paintAvatar(b, `${cur.color}:${b.dataset.i}`, nm); });
  };
  AVATAR_COLORS.forEach(([c1, c2], i) => {
    const b = document.createElement('button'); b.dataset.c = i; b.style.background = `linear-gradient(${c1}, ${c2})`;
    b.onclick = () => { cur.color = i; draw(); }; q('.pf-colors').append(b);
  });
  Object.keys(AVATAR_ICONS).forEach((k) => {
    const b = document.createElement('button'); b.dataset.i = k; b.className = 'avatar';
    b.onclick = () => { cur.icon = k; draw(); }; q('.pf-icons').append(b);
  });
  inp.oninput = draw;
  const go = async () => {
    const err = q('.acc-err'); err.hidden = true;
    const btn = q('.pf-save'); btn.disabled = true;
    try {
      const msg = await save(inp.value.trim().slice(0, 16) || 'Игрок', cleanAvatar(`${cur.color}:${cur.icon}`), tagInp?.value);
      if (msg) { err.textContent = msg; err.hidden = false; err.classList.add('ok'); }
    } catch (e) { err.textContent = e.message; err.hidden = false; err.classList.remove('ok'); }
    btn.disabled = false;
  };
  q('.pf-save').onclick = go;
  inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  draw();
  setTimeout(() => inp.focus({ preventScroll: true }), 50);
}

// «Точно?» — второе подтверждение для важных кнопок
function confirmBox(box, text, okText, run) {
  const d = document.createElement('div');
  d.className = 'pf-confirm';
  d.innerHTML = `<p>${text}</p><div><button class="pf-yes">${okText}</button><button class="pf-no">Отмена</button></div>`;
  d.querySelector('.pf-no').onclick = () => d.remove();
  d.querySelector('.pf-yes').onclick = async () => { d.querySelectorAll('button').forEach((b) => (b.disabled = true)); try { await run(); } finally { d.remove(); } };
  box.querySelector('.pf-confirm')?.remove();
  box.append(d);
  d.scrollIntoView({ block: 'nearest' });
}

function render() {
  const me = account.user;
  const role = me?.role || null;
  const tabs = [['me', 'Мой профиль']];
  if (isDevRole(role)) tabs.push(['players', 'Игроки']);
  if (role === 'owner') tabs.push(['requests', 'Запросы' + (requestsCount ? ` <b class="pf-cnt">${requestsCount}</b>` : '')]);
  if (!tabs.some(([k]) => k === tab)) tab = 'me';
  body.innerHTML = (tabs.length > 1 ? `<div class="acc-tabs">${tabs.map(([k, t]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('')}</div>` : '')
    + '<div class="pf-body"></div>';
  body.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
  const box = body.querySelector('.pf-body');
  if (tab === 'players') return renderPlayers(box);
  if (tab === 'requests') return renderRequests(box);

  editor(box, {
    name: profile.name, avatar: profile.avatar,
    tag: isDevRole(role) ? me.tag : undefined,
    title: role ? `<div class="pf-role">${badgeHtml(role)} ${ROLES[role].name}</div>` : '',
    save: async (name, avatar, tag) => {
      if (isDevRole(role) && '#' + (tag || '') !== me.tag) {
        // свой тег меняет сервер; ник и аватарку заодно
        const r = await authed('POST', '/api/player', { id: me.id, name, avatar, tag: tag || '' });
        me.tag = r.player.tag;
      }
      profile.name = name; profile.avatar = avatar; lobby.refresh(); close(); return '';
    },
  });
  if (account.available && !me) {
    const p = document.createElement('p');
    p.className = 'itext small';
    p.innerHTML = 'Значок у ника дают разработчики. Сначала <a href="#" class="pf-login">войди в Друзья ID</a>.';
    p.querySelector('a').onclick = (e) => { e.preventDefault(); close(); account.open(); };
    box.append(p);
  }
}

// ---------- вкладка «Игроки» ----------
let lastQuery = '';
function renderPlayers(box) {
  box.innerHTML = `<input class="pf-search" placeholder="Ник или тег игрока, например #8V0JP" autocomplete="off"><div class="pf-list"><p class="itext small">Ищу…</p></div>
    <p class="itext small">Здесь только игроки с аккаунтом.</p>`;
  const inp = box.querySelector('.pf-search');
  inp.value = lastQuery;
  let t = null;
  const load = async () => {
    lastQuery = inp.value.trim();
    const list = box.querySelector('.pf-list');
    try {
      const { players } = await authed('GET', '/api/players?q=' + encodeURIComponent(lastQuery));
      if (inp.value.trim() !== lastQuery) return;
      list.innerHTML = players.length ? '' : '<p class="itext small">Никого не нашёл</p>';
      for (const p of players) {
        const b = document.createElement('button');
        b.className = 'pf-row';
        b.innerHTML = `${avatarHtml(p.avatar, p.name, 'sm')}<span class="pf-rn">${esc(p.name)}${badgeHtml(p.role)}</span><span class="pf-id">${esc(p.tag || '')}</span>`;
        b.onclick = () => renderPlayer(box, p);
        list.append(b);
      }
    } catch (e) { list.innerHTML = `<p class="acc-err">${esc(e.message)}</p>`; }
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  load();
  setTimeout(() => inp.focus({ preventScroll: true }), 50);
}

function renderPlayer(box, p) {
  const myRole = account.user?.role;
  const self = p.id === account.user?.id;
  const owner = myRole === 'owner';
  box.innerHTML = `<button class="pf-back">‹ Назад</button>
    <div class="pf-head">${avatarHtml(p.avatar, p.name)}<div><div class="pf-nm">${esc(p.name)}${badgeHtml(p.role)}</div>
      <div class="pf-role">${p.role ? ROLES[p.role].name : 'Обычный игрок'} · ${esc(p.tag || '')}</div></div></div>
    <div class="pf-acts"></div>`;
  box.querySelector('.pf-back').onclick = () => renderPlayers(box);
  const acts = box.querySelector('.pf-acts');
  const act = (html, cls, fn) => { const b = document.createElement('button'); b.className = 'pf-act ' + cls; b.innerHTML = html; b.onclick = fn; acts.append(b); };
  const setRole = (role, text) => confirmBox(box, text, 'Точно подтвердить', async () => {
    try { const r = await authed('POST', '/api/role', { id: p.id, role }); renderPlayer(box, r.player); flash(role ? `Готово: ${ROLES[role].name}` : 'Роль снята'); }
    catch (e) { flash(e.message, true); }
  });
  const name = `<b>${esc(p.name)}</b>`;
  if (!self && p.role !== 'owner') {
    if (p.role !== 'ok' && p.role !== 'dev') act(`${badgeHtml('ok')} Добавить как авторизованного`, 'ok', () => setRole('ok', `Сделать ${name} авторизованным игроком? У ника появится галочка.`));
    if (owner && p.role !== 'dev') act(`${badgeHtml('dev')} Добавить как разработчика`, 'dev', () => setRole('dev', `Сделать ${name} разработчиком? Он сможет искать игроков и выдавать галочку.`));
    if (p.role === 'ok' || (owner && p.role === 'dev')) act('Снять роль', 'off', () => setRole(null, `Снять с ${name} роль «${ROLES[p.role].name}»?`));
  }
  if (owner || (!self && p.role !== 'owner')) {
    act(owner ? '✏️ Изменить ник, аватарку и тег' : '✏️ Попросить поменять ник, аватарку или тег', 'edit', () => {
      box.innerHTML = '<button class="pf-back">‹ Назад</button><div class="pf-ed"></div>';
      box.querySelector('.pf-back').onclick = () => renderPlayer(box, p);
      editor(box.querySelector('.pf-ed'), {
        name: p.name, avatar: p.avatar, tag: p.tag,
        title: owner ? '' : '<div class="pf-role">Изменения применятся, когда их одобрит главный разработчик</div>',
        saveText: owner ? 'Сохранить' : 'Отправить главному разработчику',
        save: async (nm, av, tg) => {
          const r = await authed('POST', '/api/player', { id: p.id, name: nm, avatar: av, tag: tg || '' });
          if (r.pending) return 'Запрос отправлен. Главный разработчик решит.';
          if (self) { profile.name = r.player.name; profile.avatar = r.player.avatar; account.user.tag = r.player.tag; lobby.refresh(); }
          renderPlayer(box, r.player); flash('Готово');
          return '';
        },
      });
    });
  }
  if (!acts.children.length) acts.innerHTML = '<p class="itext small">Тут ничего нельзя поменять.</p>';
}

// ---------- вкладка «Запросы» (только главный) ----------
let requestsCount = 0;
async function loadRequests() {
  if (account.user?.role !== 'owner') { requestsCount = 0; return []; }
  try { const { requests } = await authed('GET', '/api/requests'); requestsCount = requests.length; markMenu(); return requests; }
  catch { return []; }
}
async function renderRequests(box) {
  box.innerHTML = '<p class="itext small">Загружаю…</p>';
  const list = await loadRequests();
  box.innerHTML = list.length ? '' : '<p class="itext">Запросов нет</p>';
  for (const r of list) {
    const d = document.createElement('div');
    d.className = 'pf-req';
    const changes = [];
    if (r.name !== r.target.name) changes.push(`ник <b>${esc(r.target.name)}</b> → <b>${esc(r.name)}</b>`);
    if (r.tag && r.tag !== r.target.tag) changes.push(`тег <b>${esc(r.target.tag)}</b> → <b>${esc(r.tag)}</b>`);
    if (r.avatar !== r.target.avatar) changes.push(`аватарку ${avatarHtml(r.target.avatar, r.target.name, 'xs')} → ${avatarHtml(r.avatar, r.name, 'xs')}`);
    d.innerHTML = `<p><b>${esc(r.by.name)}</b>${badgeHtml(r.by.role)} просит поменять игроку ${esc(r.target.tag || '')}: ${changes.join(', ') || 'ничего не меняется'}</p>
      <div><button class="pf-yes">Одобрить</button><button class="pf-no">Отклонить</button></div>`;
    const answer = (ok) => async () => {
      d.querySelectorAll('button').forEach((b) => (b.disabled = true));
      try { await authed('POST', '/api/requests/answer', { id: r.id, ok }); } catch (e) { flash(e.message, true); }
      renderRequests(box);
    };
    d.querySelector('.pf-yes').onclick = answer(true);
    d.querySelector('.pf-no').onclick = answer(false);
    box.append(d);
  }
  if (!list.length) render(); // убрать цифру со вкладки
}

function flash(text, bad) {
  toast?.remove();
  toast = document.createElement('div');
  toast.className = 'pf-toast' + (bad ? ' bad' : '');
  toast.textContent = text;
  panel.querySelector('.sheetbox').append(toast);
  setTimeout(() => toast?.remove(), 2200);
}
function markMenu() { $('profile')?.classList.toggle('has-req', requestsCount > 0); }

function open() { tab = 'me'; render(); panel.hidden = false; loadRequests().then(() => { if (!panel.hidden && account.user?.role === 'owner') render(); }); }
function close() { panel.hidden = true; }

export function setupProfile({ lobby: l, profile: p }) {
  lobby = l; profile = p;
  panel = document.createElement('div');
  panel.id = 'profilePanel'; panel.className = 'sheet'; panel.hidden = true;
  panel.innerHTML = `<div class="sheetbox pf-box"><div class="sheethead"><h2>Профиль</h2><button class="x" aria-label="Закрыть">✕</button></div><div class="pf-wrap"></div></div>`;
  $('lobby').append(panel);
  body = panel.querySelector('.pf-wrap');
  panel.querySelector('.x').onclick = close;
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) close(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') close(); });
  $('profile').onclick = open;
  return { open, refresh: () => loadRequests() };
}
