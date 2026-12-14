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
function signedIn(res) {
  setToken(res.token);
  user = res.user;
  if (hasProgress(user.progress)) writeProgress(user.progress);
  else { const p = readProgress(); if (!p.name2 && user.name && user.name !== 'Игрок') p.name2 = user.name; writeProgress(p); ready = true; pushProgress(); }
  ready = true;
  onChange();
  render();
}
function signedOut() {
  setToken(null);
  user = null;
  ready = false;
  render();
}

export const account = {
  get user() { return user; },
  get available() { return !!config; },
  open() { render(); $('accountPanel').hidden = false; },
};

// ---------- окно аккаунта ----------
let tab = 'register';
function render() {
  const box = $('accountBody');
  if (!box) return;
  const btn = $('accBadge');
  if (btn) { btn.hidden = !config; btn.classList.toggle('on', !!user); btn.title = user ? 'Аккаунт: ' + (user.email || 'Google') : 'Войти в аккаунт'; }
  if (user) {
    box.innerHTML = `
      <p class="itext">Ты вошёл как <b>${esc(user.name || 'Игрок')}</b></p>
      <p class="acc-mail">${user.google ? '🟢 Google · ' : '✉️ '}${esc(user.email || '')}</p>
      <p class="itext small">Монеты, кубки и гаджеты сохраняются в аккаунте. Зайди с этой почтой на другом телефоне или компьютере, и всё будет там.</p>
      <button id="accLogout" class="acc-out">Выйти из аккаунта</button>`;
    $('accLogout').onclick = () => {
      if (saveTimer) pushProgress();
      signedOut();
      writeProgress({}); // на этом устройстве начинаем заново, всё осталось в аккаунте
      onChange();
    };
    return;
  }
  const reg = tab === 'register';
  box.innerHTML = `
    <div class="acc-tabs"><button data-tab="register" class="${reg ? 'on' : ''}">Регистрация</button><button data-tab="login" class="${reg ? '' : 'on'}">Вход</button></div>
    <p class="itext small acc-why">${reg ? 'Создай аккаунт, чтобы монеты и кубки не потерялись и были на любом устройстве.' : 'Войди, чтобы вернуть свои монеты и кубки.'}</p>
    <form id="accForm" class="acc-form" novalidate>
      <input id="accEmail" type="email" placeholder="Почта" autocomplete="email" inputmode="email" required>
      <input id="accPass" type="password" placeholder="${reg ? 'Придумай пароль (от 6 символов)' : 'Пароль'}" autocomplete="${reg ? 'new-password' : 'current-password'}" required>
      <p id="accErr" class="acc-err" hidden></p>
      <button id="accGo" class="savebtn" type="submit">${reg ? 'Создать аккаунт' : 'Войти'}</button>
    </form>
    ${config.googleClientId ? '<div class="acc-or"><span>или</span></div><div id="accGoogle" class="acc-google"></div>' : ''}
    ${config.durable ? '' : '<p class="itext small acc-warn">⚠️ Сервер пока хранит аккаунты временно: после обновления игры они могут пропасть.</p>'}`;
  box.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
  const err = (m) => { $('accErr').textContent = m; $('accErr').hidden = !m; };
  $('accForm').onsubmit = async (e) => {
    e.preventDefault();
    err('');
    const go = $('accGo'); go.disabled = true;
    try {
      const p = readProgress();
      const res = await api('POST', reg ? '/api/register' : '/api/login', {
        email: $('accEmail').value, password: $('accPass').value, name: p.name2, progress: p,
      });
      signedIn(res);
    } catch (ex) { err(ex.message); go.disabled = false; }
  };
  if (config.googleClientId) renderGoogle(err);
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
      signedIn(await api('POST', '/api/google', { credential: r.credential, name: p.name2, progress: p }));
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
  panel.innerHTML = `<div class="sheetbox small"><div class="sheethead"><h2>Аккаунт</h2><button class="x" aria-label="Закрыть">✕</button></div><div id="accountBody"></div></div>`;
  $('lobby').append(panel);
  const close = () => { panel.hidden = true; };
  panel.querySelector('.x').onclick = close;
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) close(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') close(); });

  // значок рядом с профилем
  const badge = document.createElement('button');
  badge.id = 'accBadge'; badge.className = 'accbadge'; badge.hidden = true;
  badge.innerHTML = '<span class="acc-in">Войти</span><span class="acc-ok">☁️</span>';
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
