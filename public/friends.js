// Друзья: добавить по тегу, заявки, кто в сети, позвать в бой.
// Сервер помнит, кто в сети, по опросу /api/friends (раз в 5 с в меню, раз в 15 с в бою).
// Приглашение: друг видит окошко «Зовёт в бой» → «Играть» — оба попадают в «Схватку онлайн».
import { account, authed } from './account.js';
import { badgeHtml, avatarHtml } from './profile.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let state = { friends: [], incoming: [], outgoing: [], invites: [] };
let panel, body, tile, toast, play;
let waiting = null; // { id, name, t } — кого позвали и ждём ответа
let removing = null; // id друга, которого собираемся удалить (второе нажатие)
let msg = '';
const inLobby = () => !$('lobby').hidden;

export function setupFriends({ onPlay }) {
  play = onPlay;
  tile = $('btnFriends');
  tile.disabled = false;
  tile.querySelector('small')?.remove();
  tile.insertAdjacentHTML('beforeend', '<b class="tbadge" hidden></b>');
  tile.onclick = open;

  panel = document.createElement('div');
  panel.id = 'friendsPanel'; panel.className = 'sheet'; panel.hidden = true;
  panel.innerHTML = `<div class="sheetbox small fr-box"><div class="sheethead"><h2>Друзья</h2><button class="x" aria-label="Закрыть">✕</button></div><div class="fr-body"></div></div>`;
  $('lobby').append(panel);
  body = panel.querySelector('.fr-body');
  panel.querySelector('.x').onclick = close;
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) close(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') close(); });

  toast = document.createElement('div');
  toast.id = 'inviteToast'; toast.hidden = true;
  document.body.append(toast);

  document.querySelectorAll('.invite').forEach((b) => b.addEventListener('click', () => setTimeout(renderInvite, 0)));
  poll();
  return { open };
}

function open() { msg = ''; removing = null; tab = state.incoming.length ? 'requests' : tab; panel.hidden = false; render(); poll(); }
function close() { panel.hidden = true; }

// ---------- опрос сервера ----------
let timer = null;
async function poll() {
  clearTimeout(timer);
  const lobby = inLobby();
  if (account.user) {
    try {
      const s = await authed('GET', '/api/friends' + (lobby ? '' : '?s=battle'));
      state = s;
      handleAnswers(s.answers || []);
      if (!panel.hidden) render();
      renderInvite();
      showInvite();
    } catch {}
  } else state = { friends: [], incoming: [], outgoing: [], invites: [] };
  updateBadge();
  if (!panel.hidden && !account.user) render();
  timer = setTimeout(poll, lobby ? 5000 : 15000);
}

function updateBadge() {
  const n = state.incoming.length + (inLobby() ? state.invites.length : 0);
  const b = tile.querySelector('.tbadge');
  b.hidden = !n; b.textContent = n;
}

// ответы на наши приглашения
function handleAnswers(list) {
  for (const a of list) {
    if (!waiting || a.id !== waiting.id) continue;
    waiting = null;
    if (a.accept) { msg = `${a.name} принял приглашение! Летим в бой`; close(); hideToast(); play(); }
    else msg = `${a.name} сейчас не может играть`;
  }
  if (waiting && Date.now() - waiting.t > 60e3) { msg = `${waiting.name} не ответил`; waiting = null; }
}

// ---------- окошко «Тебя зовут в бой» ----------
let shownInvite = null;
function showInvite() {
  const inv = inLobby() ? state.invites[0] : null;
  if (!inv) { hideToast(); return; }
  if (shownInvite === inv.id && !toast.hidden) return;
  shownInvite = inv.id;
  toast.innerHTML = `<div class="it-who">${avatarHtml(inv.avatar, inv.name, 'sm')}<span><b>${esc(inv.name)}</b>${badgeHtml(inv.role)}<br>зовёт тебя в бой!</span></div>
    <div class="it-btns"><button class="it-yes">Играть</button><button class="it-no">Не сейчас</button></div>`;
  toast.hidden = false;
  const answer = async (accept) => {
    hideToast();
    state.invites = state.invites.filter((i) => i.id !== inv.id);
    updateBadge();
    try { await authed('POST', '/api/invite/answer', { from: inv.id, accept }); } catch {}
    if (accept) { close(); play(); }
  };
  toast.querySelector('.it-yes').onclick = () => answer(true);
  toast.querySelector('.it-no').onclick = () => answer(false);
}
function hideToast() { toast.hidden = true; shownInvite = null; }

// ---------- окно «Друзья»: вкладки Друзья / Запросы / Найти ----------
let tab = 'list';
let found = null; // { player, rel } — найденный по тегу игрок
const row = (f, st, btns) => `<div class="pf-row fr-row" data-id="${f.id}">${avatarHtml(f.avatar, f.name, 'sm')}
  <span class="pf-rn"><span class="fr-nm">${esc(f.name)}${badgeHtml(f.role)}</span><span class="fr-st">${st}</span></span>${btns}</div>`;
const status = (f) => (f.battle ? '<i class="dot bat"></i>в бою' : f.online ? '<i class="dot on"></i>в сети' : '<i class="dot"></i>не в сети');
const callBtn = (f) => {
  if (!f.online || f.battle) return '';
  const wait = waiting?.id === f.id;
  return `<button class="fr-btn call" data-call="${f.id}" ${wait ? 'disabled' : ''}>${wait ? 'Ждём…' : 'Позвать'}</button>`;
};

function render() {
  if (!account.user) {
    body.innerHTML = `<p class="itext">Чтобы добавлять друзей, войди в Друзья ID.</p>
      <button class="savebtn fr-login">Войти</button>`;
    body.querySelector('.fr-login').onclick = () => { close(); account.open(); };
    return;
  }
  const nReq = state.incoming.length;
  const tabs = [['list', `Друзья · ${state.friends.length}`], ['requests', `Запросы${nReq ? ` <b class="fr-n">${nReq}</b>` : ''}`], ['find', 'Найти']];
  body.innerHTML = `<div class="fr-tabs">${tabs.map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    ${msg ? `<p class="fr-msg">${esc(msg)}</p>` : ''}<div class="fr-pane"></div>`;
  body.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; msg = ''; removing = null; render(); }));
  const pane = body.querySelector('.fr-pane');
  if (tab === 'requests') renderRequests(pane);
  else if (tab === 'find') renderFind(pane);
  else renderList(pane);
  bindCalls(body);
}

function renderList(pane) {
  const list = state.friends.map((f) => {
    const del = `<button class="fr-btn del ${removing === f.id ? 'sure' : ''}" data-del="${f.id}" title="Убрать из друзей">${removing === f.id ? 'Убрать?' : '✕'}</button>`;
    return row(f, `${status(f)} · ${esc(f.tag)}`, callBtn(f) + del);
  }).join('');
  pane.innerHTML = `<div class="fr-list">${list || '<p class="itext small">Пока никого. Открой вкладку «Найти», введи тег друга и добавь его.</p>'}</div>
    <p class="itext small">«Позвать» есть у друзей, которые сейчас в меню игры. Звать можно и плюсиками «Пригласить» в меню.</p>`;
  pane.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    const id = +b.dataset.del;
    if (removing !== id) { removing = id; render(); return; }
    removing = null;
    act('/api/friends/remove', { id });
  }));
}

function renderRequests(pane) {
  const inc = state.incoming.map((f) => row(f, esc(f.tag),
    `<button class="fr-btn yes" data-yes="${f.id}">Принять</button><button class="fr-btn del" data-no="${f.id}" title="Отклонить">✕</button>`)).join('');
  const out = state.outgoing.map((f) => row(f, 'ждём ответа · ' + esc(f.tag),
    `<button class="fr-btn del" data-cancel="${f.id}" title="Отменить заявку">✕</button>`)).join('');
  pane.innerHTML = `<p class="pf-lbl">Хотят с тобой дружить</p>
    <div class="fr-list">${inc || '<p class="itext small">Новых запросов нет</p>'}</div>
    ${out ? `<p class="pf-lbl">Ты отправил</p><div class="fr-list">${out}</div>` : ''}`;
  pane.querySelectorAll('[data-yes]').forEach((b) => (b.onclick = () => act('/api/friends/answer', { id: +b.dataset.yes, accept: true })));
  pane.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => act('/api/friends/answer', { id: +b.dataset.no, accept: false })));
  pane.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = () => act('/api/friends/remove', { id: +b.dataset.cancel })));
}

function renderFind(pane) {
  const me = account.user;
  pane.innerHTML = `<form class="fr-add" novalidate><input class="fr-tag" placeholder="Тег игрока" autocomplete="off" autocapitalize="characters"><button class="fr-btn yes" type="submit">Найти</button></form>
    <div class="fr-found"></div>
    <div class="fr-me">Твой тег: <b>${esc(me.tag || '')}</b><button class="fr-copy" title="Скопировать">⧉</button><span class="fr-hint">скажи его другу</span></div>`;
  const inp = pane.querySelector('.fr-tag');
  inp.value = renderFind.typed || '';
  inp.oninput = () => { renderFind.typed = inp.value; };
  pane.querySelector('.fr-copy').onclick = (e) => { navigator.clipboard?.writeText(me.tag).then(() => { e.target.textContent = '✓'; }).catch(() => {}); };
  pane.querySelector('.fr-add').onsubmit = async (e) => {
    e.preventDefault();
    if (!inp.value.trim()) return;
    msg = '';
    try { found = await authed('GET', '/api/friends/find?tag=' + encodeURIComponent(inp.value.trim())); }
    catch (ex) { found = null; msg = ex.message; }
    render();
  };
  // профиль найденного игрока
  const box = pane.querySelector('.fr-found');
  if (!found) { setTimeout(() => inp.focus({ preventScroll: true }), 50); return; }
  const p = found.player;
  const fr = state.friends.find((f) => f.id === p.id);
  const rel = fr ? 'friend' : state.outgoing.some((f) => f.id === p.id) ? 'sent' : state.incoming.some((f) => f.id === p.id) ? 'incoming' : found.rel === 'self' ? 'self' : null;
  const btn = {
    self: '<p class="itext small">Это ты 🙂</p>',
    friend: `<p class="fr-ok">Вы уже друзья</p>${fr ? callBtn(fr) : ''}`,
    sent: '<p class="fr-ok">Запрос отправлен, ждём ответа</p>',
    incoming: `<button class="pf-act ok fr-big" data-yes="${p.id}">Принять запрос в друзья</button>`,
  }[rel] || `<button class="pf-act ok fr-big" data-add>➕ Добавить в друзья</button>`;
  box.innerHTML = `<div class="fr-card">${avatarHtml(p.avatar, p.name)}<div><div class="pf-nm">${esc(p.name)}${badgeHtml(p.role)}</div><div class="pf-role">${esc(p.tag)}</div></div></div>
    <div class="fr-cardbtns">${btn}</div>`;
  box.querySelector('[data-add]')?.addEventListener('click', () => act('/api/friends/add', { tag: p.tag }));
  box.querySelector('[data-yes]')?.addEventListener('click', () => act('/api/friends/answer', { id: p.id, accept: true }));
}

function bindCalls(root) {
  root.querySelectorAll('[data-call]').forEach((b) => (b.onclick = async () => {
    const f = state.friends.find((x) => x.id === +b.dataset.call);
    if (!f) return;
    try {
      await authed('POST', '/api/invite', { id: f.id });
      waiting = { id: f.id, name: f.name, t: Date.now() };
      msg = `Позвали ${f.name}. Ждём ответа…`;
    } catch (ex) { msg = ex.message; }
    render(); renderInvite();
  }));
}

// ---------- плюсики «Пригласить» в меню: друзья в сети + ссылка ----------
function renderInvite() {
  const box = $('inviteFriends');
  if (!box || $('invitePanel').hidden) return;
  if (!account.user) {
    box.innerHTML = '<p class="itext">Войди в Друзья ID, и здесь появятся твои друзья, чтобы звать их в бой.</p>';
    return;
  }
  const on = state.friends.filter((f) => f.online);
  box.innerHTML = `<p class="itext">${on.length ? 'Друзья в сети:' : 'Сейчас никого из друзей нет в сети.'}</p>
    ${on.length ? `<div class="fr-list">${on.map((f) => row(f, status(f), callBtn(f))).join('')}</div>` : ''}
    ${msg && waiting ? `<p class="fr-msg">${esc(msg)}</p>` : ''}
    <button class="fr-link">👥 Все друзья и запросы</button>`;
  box.querySelector('.fr-link').onclick = () => { $('invitePanel').hidden = true; tab = 'list'; open(); };
  bindCalls(box);
}

async function act(url, data, done) {
  try {
    const s = await authed('POST', url, data);
    state = { ...state, ...s };
    msg = s.msg || '';
    done?.();
  } catch (ex) { msg = ex.message; }
  render();
  renderInvite();
  updateBadge();
}
