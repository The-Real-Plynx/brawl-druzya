// Аккаунт игрока: регистрация по почте, вход через Google, сохранение прогресса на сервере.
// Прогресс (имя, монеты, кубки, гаджеты, выбранный боец) живёт в localStorage (bd_*),
// а у вошедшего игрока ещё и на сервере: после каждого изменения он уходит туда.
const TOKEN = 'bd_token';
const PROGRESS = /^bd_(name2|avatar|fighter|coins|tr_|gown_|gsel_)/;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let token = null;
let user = null;
let config = null;
let onChange = () => {};
let saveTimer = null;
let ready = false;

try { token = localStorage.getItem(TOKEN); } catch {}

function readProgress() {
  const p = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (PROGRESS.test(k)) p[k.slice(3)] = JSON.parse(localStorage.getItem(k));
    }
  } catch {}
  return p;
}
function writeProgress(p) {
  try {
    const old = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (PROGRESS.test(k)) old.push(k); }
    old.forEach((k) => localStorage.removeItem(k));
    for (const [k, v] of Object.entries(p || {})) if (PROGRESS.test('bd_' + k)) localStorage.setItem('bd_' + k, JSON.stringify(v));
  } catch {}
}
const hasProgress = (p) => Object.keys(p || {}).some((k) => k !== 'name2' && k !== 'fighter');

async function api(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    keepalive: method === 'POST' && url === '/api/progress',
  });
  let data = {};
  try { data = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(data.error || 'Нет связи с сервером'); e.status = r.status; throw e; }
  return data;
}

// запросы от имени вошедшего игрока (окно профиля)
export const authed = (method, url, body) => api(method, url, body);
export const authToken = () => (user ? token : null);

function setToken(t) {
  token = t;
  try { t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN); } catch {}
}

// вызывается из лобби после каждого изменения прогресса
export function progressChanged() {
  if (!user || !ready) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushProgress, 1500);
}
function pushProgress() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!user) return;
  const p = readProgress();
  api('POST', '/api/progress', { progress: p, name: p.name2 || 'Игрок' }).then((r) => {
    // ник или аватарку поменял главный разработчик — берём с сервера
    if (r?.name != null) {
      try { localStorage.setItem('bd_name2', JSON.stringify(r.name)); localStorage.setItem('bd_avatar', JSON.stringify(r.avatar || '')); } catch {}
      if (user) { user.name = r.name; user.avatar = r.avatar || ''; }
      onChange();
    }
  }).catch((e) => { if (e.status === 401) signedOut(); });
}
addEventListener('pagehide', () => { if (saveTimer) pushProgress(); });
addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) pushProgress(); });

// после входа: прогресс с сервера главнее; если там пусто, а тут есть — отправляем свой
// ---------- аккаунты на этом устройстве (быстрая смена, как в играх) ----------
const SAVED = 'bd_ids';
const savedList = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || []; } catch { return []; } };
function remember(u, t) {
  const list = savedList().filter((a) => a.id !== u.id);
  list.unshift({ id: u.id, tag: u.tag, name: u.name, avatar: u.avatar || '', email: u.email || '', token: t });
  try { localStorage.setItem(SAVED, JSON.stringify(list.slice(0, 5))); } catch {}
}
function forget(id) { try { localStorage.setItem(SAVED, JSON.stringify(savedList().filter((a) => a.id !== id))); } catch {} }

// fresh: вход в другой аккаунт — прогресс гостя с этого устройства в него не переносим
function signedIn(res, fresh) {
  setToken(res.token);
  user = res.user;
  if (fresh) writeProgress({});
  if (hasProgress(user.progress)) writeProgress(user.progress);
  else { const p = readProgress(); if (!p.name2 && user.name && user.name !== 'Игрок') p.name2 = user.name; writeProgress(p); ready = true; pushProgress(); }
  ready = true;
  remember(user, res.token);
  step = 'card';
  onChange();
  render();
}
function signedOut() {
  setToken(null);
  user = null;
  ready = false;
  step = 'email';
  render();
}
// выйти с этого устройства: прогресс остаётся в аккаунте, тут начинаем заново
function leave() {
  if (saveTimer) pushProgress();
  signedOut();
  writeProgress({});
  onChange();
}

export const account = {
  get user() { return user; },
  get available() { return !!config; },
  open() { step = user ? 'card' : 'email'; render(); $('accountPanel').hidden = false; },
};

// ---------- окно «Друзья ID» ----------
// шаги: card (вошёл) → email → code (код с почты) или pass (пароль)
let step = 'email';
let email = '';
let check = null; // ответ /api/check
let switching = false; // «Сменить аккаунт»: новый вход не берёт прогресс с устройства
let tab = 'login'; // для текста кнопки Google

const LOGO = '';
const avatarSpan = (a) => `<span class="avatar bid-av" data-av="${esc(a.avatar || '')}" data-nm="${esc(a.name || 'Игрок')}"></span>`;
async function paintAvatars(box) {
  const { paintAvatar } = await import('./profile.js');
  box.querySelectorAll('.bid-av').forEach((el) => paintAvatar(el, el.dataset.av, el.dataset.nm));
}

function render() {
  const box = $('accountBody');
  if (!box) return;
  const btn = $('accBadge');
  if (btn) { btn.hidden = !config; btn.classList.toggle('on', !!user); btn.title = user ? 'Друзья ID: ' + (user.tag || '') : 'Войти в Друзья ID'; }
  if (!config) return;
  if (user && step === 'card') return renderCard(box);
  if (step === 'code') return renderCode(box);
  if (step === 'pass') return renderPass(box);
  renderEmail(box);
}

function renderCard(box) {
  box.innerHTML = `${LOGO}
    <div class="bid-card">
      ${avatarSpan(user)}
      <div class="bid-who"><b>${esc(user.name || 'Игрок')}</b><span class="bid-tag">${esc(user.tag || '')}</span></div>
      <button class="bid-copy" title="Скопировать тег">⧉</button>
    </div>
    <p class="acc-mail">${user.google ? 'Google · ' : '✉️ '}${esc(user.email || '')}</p>
    <p class="itext small">Монеты, кубки, бойцы и гаджеты хранятся в Друзья ID. Войди с этой почтой на другом телефоне или компьютере, и всё будет там. Тег нужен, чтобы друзья и разработчики нашли тебя.</p>
    <div class="bid-btns"><button class="bid-switch">Сменить аккаунт</button><button class="acc-out">Выйти</button></div>`;
  paintAvatars(box);
  box.querySelector('.bid-copy').onclick = (e) => { navigator.clipboard?.writeText(user.tag).then(() => { e.target.textContent = '✓'; }).catch(() => {}); };
  box.querySelector('.bid-switch').onclick = () => { switching = true; step = 'email'; email = ''; render(); };
  box.querySelector('.acc-out').onclick = leave;
}

function renderEmail(box) {
  const others = savedList().filter((a) => a.id !== user?.id);
  box.innerHTML = `${LOGO}
    ${user ? '<button class="pf-back bid-back">‹ Назад</button>' : ''}
    <p class="itext bid-lead">${switching ? 'Войди в другой аккаунт' : 'Сохрани прогресс и играй на любом устройстве'}</p>
    ${others.length ? `<p class="pf-lbl">Аккаунты на этом устройстве</p><div class="bid-saved">${others.map((a) =>
      `<button class="pf-row" data-id="${a.id}">${avatarSpan(a)}<span class="pf-rn">${esc(a.name)}</span><span class="pf-id">${esc(a.tag || '')}</span></button>`).join('')}</div>
      <div class="acc-or"><span>или</span></div>` : ''}
    <form class="acc-form" novalidate>
      <input id="accEmail" type="email" placeholder="Почта" autocomplete="email" inputmode="email" required>
      <p id="accErr" class="acc-err" hidden></p>
      <button class="savebtn" type="submit">Продолжить</button>
    </form>
    ${config.googleClientId ? '<div class="acc-or"><span>или</span></div><div id="accGoogle" class="acc-google"></div>' : ''}
    <p class="itext small">Нет аккаунта? Просто введи почту, и мы его создадим.</p>
    ${config.durable ? '' : '<p class="itext small acc-warn">⚠️ Сервер пока хранит аккаунты временно: после обновления игры они могут пропасть.</p>'}`;
  paintAvatars(box);
  const err = errFn(box);
  box.querySelector('.bid-back')?.addEventListener('click', () => { switching = false; step = 'card'; render(); });
  box.querySelectorAll('.bid-saved [data-id]').forEach((b) => (b.onclick = async () => {
    const a = savedList().find((x) => x.id === +b.dataset.id);
    b.disabled = true;
    try {
      if (saveTimer) pushProgress();
      const prev = token; token = a.token;
      let me;
      try { me = (await api('GET', '/api/me')).user; } catch (e) { token = prev; throw e; }
      switching = false;
      signedIn({ token: a.token, user: me }, true);
    } catch (e) {
      if (e.status === 401) { forget(a.id); render(); errFn()('Этот вход устарел, введи почту ещё раз'); }
      else err(e.message);
      b.disabled = false;
    }
  }));
  const inp = $('accEmail');
  inp.value = email;
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    err('');
    const go = box.querySelector('.savebtn'); go.disabled = true;
    try {
      email = inp.value.trim().toLowerCase();
      check = await api('POST', '/api/check', { email });
      if (check.mail) { await api('POST', '/api/code', { email }); step = 'code'; }
      else if (check.google && !check.password) throw new Error('Этот аккаунт входит через Google. Нажми кнопку Google');
      else step = 'pass';
      render();
    } catch (ex) { err(ex.message); go.disabled = false; }
  };
  setTimeout(() => inp.focus({ preventScroll: true }), 50);
  if (config.googleClientId) renderGoogle(err);
}

function renderCode(box) {
  box.innerHTML = `${LOGO}<button class="pf-back bid-back">‹ Другая почта</button>
    <p class="itext bid-lead">Мы отправили код на <b>${esc(email)}</b></p>
    <form class="acc-form" novalidate>
      <input id="accCode" class="bid-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••">
      <p id="accErr" class="acc-err" hidden></p>
      <button class="savebtn" type="submit">${check?.exists ? 'Войти' : 'Создать аккаунт'}</button>
    </form>
    <div class="bid-links"><button class="bid-link bid-again">Отправить код ещё раз</button>${check?.password ? '<button class="bid-link bid-pass">Войти с паролем</button>' : ''}</div>
    <p class="itext small">Письмо может попасть в «Спам». Код работает 10 минут.</p>`;
  const err = errFn(box);
  box.querySelector('.bid-back').onclick = () => { step = 'email'; render(); };
  box.querySelector('.bid-pass')?.addEventListener('click', () => { step = 'pass'; render(); });
  box.querySelector('.bid-again').onclick = async (e) => {
    e.target.disabled = true;
    try { await api('POST', '/api/code', { email, again: true }); err('Отправили новый код'); $('accErr').classList.add('ok'); }
    catch (ex) { err(ex.message); }
    setTimeout(() => { e.target.disabled = false; }, 30e3);
  };
  const inp = $('accCode');
  const go = async () => {
    err('');
    const btn = box.querySelector('.savebtn'); btn.disabled = true;
    try {
      const p = readProgress();
      signedIn(await api('POST', '/api/code/login', { email, code: inp.value, name: p.name2, progress: switching ? {} : p }), switching);
      switching = false;
    } catch (ex) { err(ex.message); btn.disabled = false; }
  };
  box.querySelector('form').onsubmit = (e) => { e.preventDefault(); go(); };
  inp.oninput = () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 6); if (inp.value.length === 6) go(); };
  setTimeout(() => inp.focus({ preventScroll: true }), 50);
}

function renderPass(box) {
  const reg = !check?.exists;
  tab = reg ? 'register' : 'login';
  box.innerHTML = `${LOGO}<button class="pf-back bid-back">‹ Другая почта</button>
    <p class="itext bid-lead">${reg ? 'Новый аккаунт для' : 'Вход в'} <b>${esc(email)}</b></p>
    <form class="acc-form" novalidate>
      <input id="accPass" type="password" placeholder="${reg ? 'Придумай пароль (от 6 символов)' : 'Пароль'}" autocomplete="${reg ? 'new-password' : 'current-password'}">
      <p id="accErr" class="acc-err" hidden></p>
      <button class="savebtn" type="submit">${reg ? 'Создать аккаунт' : 'Войти'}</button>
    </form>
    ${check?.mail ? '<div class="bid-links"><button class="bid-link bid-code2">Войти по коду с почты</button></div>' : ''}`;
  const err = errFn(box);
  box.querySelector('.bid-back').onclick = () => { step = 'email'; render(); };
  box.querySelector('.bid-code2')?.addEventListener('click', async () => {
    try { await api('POST', '/api/code', { email }); step = 'code'; render(); } catch (ex) { err(ex.message); }
  });
  box.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    err('');
    const btn = box.querySelector('.savebtn'); btn.disabled = true;
    try {
      const p = readProgress();
      const res = await api('POST', reg ? '/api/register' : '/api/login', { email, password: $('accPass').value, name: p.name2, progress: switching ? {} : p });
      signedIn(res, switching);
      switching = false;
    } catch (ex) { err(ex.message); btn.disabled = false; }
  };
  setTimeout(() => $('accPass').focus({ preventScroll: true }), 50);
}

function errFn() {
  return (m) => { const el = $('accErr'); if (!el) return; el.classList.remove('ok'); el.textContent = m; el.hidden = !m; };
}

// кнопка Google (Google Identity Services)
let gsi = null;
function loadGsi() {
  if (!gsi) gsi = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => {
      window.google.accounts.id.initialize({ client_id: config.googleClientId, callback: (r) => googleCallback?.(r), ux_mode: 'popup' });
      ok(window.google);
    };
    s.onerror = () => { gsi = null; no(new Error('Не загрузилась кнопка Google')); };
    document.head.append(s);
  });
  return gsi;
}
let googleCallback = null;
async function renderGoogle(err) {
  googleCallback = async (r) => {
    try {
      const p = readProgress();
      signedIn(await api('POST', '/api/google', { credential: r.credential, name: p.name2, progress: switching ? {} : p }), switching);
      switching = false;
    } catch (ex) { err(ex.message); }
  };
  try {
    const g = await loadGsi();
    const el = $('accGoogle');
    if (!el) return;
    g.accounts.id.renderButton(el, { theme: 'filled_blue', size: 'large', shape: 'pill', text: tab === 'register' ? 'signup_with' : 'signin_with', locale: 'ru', width: Math.min(300, el.clientWidth || 300) });
  } catch (ex) { err(ex.message); }
}

// запуск: узнаём, есть ли сервер с аккаунтами, и проверяем сохранённый вход
export async function setupAccount({ changed }) {
  onChange = changed;
  const panel = document.createElement('div');
  panel.id = 'accountPanel'; panel.className = 'sheet'; panel.hidden = true;
  panel.innerHTML = `<div class="sheetbox small"><div class="sheethead"><h2 class="bid-logo"><span class="bid-mark">Д</span><b>Друзья</b><i>ID</i></h2><button class="x" aria-label="Закрыть">✕</button></div><div id="accountBody"></div></div>`;
  $('lobby').append(panel);
  const close = () => { panel.hidden = true; };
  panel.querySelector('.x').onclick = close;
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) close(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') close(); });

  // значок рядом с профилем
  const badge = document.createElement('button');
  badge.id = 'accBadge'; badge.className = 'accbadge'; badge.hidden = true;
  badge.innerHTML = '<span class="acc-in">Войти</span><span class="acc-ok">ID</span>';
  badge.onclick = () => account.open();
  const left = document.createElement('div');
  left.className = 'tleft';
  const prof = $('profile');
  prof.replaceWith(left);
  left.append(prof, badge);

  try { config = await api('GET', '/api/config'); } catch { config = null; render(); return; }
  if (token) {
    try { signedIn({ token, user: (await api('GET', '/api/me')).user }); }
    catch (e) { if (e.status === 401) signedOut(); }
  }
  render();
}
