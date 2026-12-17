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

  poll();
  return { open };
}

function open() { msg = ''; removing = null; panel.hidden = false; render(); poll(); }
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

// ---------- окно «Друзья» ----------
function render() {
  if (!account.user) {
    body.innerHTML = `<p class="itext">Чтобы добавлять друзей, войди в Друзья ID.</p>
      <button class="savebtn fr-login">Войти</button>`;
    body.querySelector('.fr-login').onclick = () => { close(); account.open(); };
    return;
  }
  const me = account.user;
  const row = (f, right) => `<div class="pf-row fr-row" data-id="${f.id}">${avatarHtml(f.avatar, f.name, 'sm')}
    <span class="pf-rn"><span class="fr-nm">${esc(f.name)}${badgeHtml(f.role)}</span><span class="fr-st">${right.st}</span></span>${right.btns}</div>`;
  const friends = state.friends.map((f) => {
    const wait = waiting?.id === f.id;
    const st = f.battle ? '<i class="dot bat"></i>в бою' : f.online ? '<i class="dot on"></i>в сети' : '<i class="dot"></i>не в сети';
    const call = f.online && !f.battle
      ? `<button class="fr-btn call" data-call="${f.id}" ${wait ? 'disabled' : ''}>${wait ? 'Ждём…' : 'Позвать'}</button>` : '';
    const del = `<button class="fr-btn del ${removing === f.id ? 'sure' : ''}" data-del="${f.id}" title="Убрать из друзей">${removing === f.id ? 'Убрать?' : '✕'}</button>`;
    return row(f, { st: `${st} · ${esc(f.tag)}`, btns: call + del });
  }).join('');
  const incoming = state.incoming.map((f) => row(f, { st: esc(f.tag),
    btns: `<button class="fr-btn yes" data-yes="${f.id}">Принять</button><button class="fr-btn del" data-no="${f.id}">✕</button>` })).join('');
  const outgoing = state.outgoing.map((f) => row(f, { st: 'ждём ответа · ' + esc(f.tag),
    btns: `<button class="fr-btn del" data-cancel="${f.id}" title="Отменить заявку">✕</button>` })).join('');

  body.innerHTML = `
    <div class="fr-me">Твой тег: <b>${esc(me.tag || '')}</b><button class="fr-copy" title="Скопировать">⧉</button><span class="fr-hint">скажи его другу</span></div>
    <form class="fr-add" novalidate><input class="fr-tag" placeholder="Тег друга" autocomplete="off" autocapitalize="characters"><button class="fr-btn yes" type="submit">Добавить</button></form>
    ${msg ? `<p class="fr-msg">${esc(msg)}</p>` : ''}
    ${incoming ? `<p class="pf-lbl">Хотят дружить</p><div class="fr-list">${incoming}</div>` : ''}
    <p class="pf-lbl">Друзья · ${state.friends.length}</p>
    <div class="fr-list">${friends || '<p class="itext small">Пока никого. Добавь друга по его тегу, он увидит заявку у себя в «Друзьях».</p>'}</div>
    ${outgoing ? `<p class="pf-lbl">Отправленные заявки</p><div class="fr-list">${outgoing}</div>` : ''}
    <p class="itext small">«Позвать» есть у друзей, которые сейчас в меню игры. Когда друг согласится, вы оба попадёте в «Схватку онлайн».</p>`;

  const inp = body.querySelector('.fr-tag');
  inp.value = render.typed || '';
  inp.oninput = () => { render.typed = inp.value; };
  body.querySelector('.fr-copy').onclick = (e) => { navigator.clipboard?.writeText(me.tag).then(() => { e.target.textContent = '✓'; }).catch(() => {}); };
  body.querySelector('.fr-add').onsubmit = (e) => {
    e.preventDefault();
    if (!inp.value.trim()) return;
    act('/api/friends/add', { tag: inp.value }, () => { render.typed = ''; });
  };
  body.querySelectorAll('[data-yes]').forEach((b) => (b.onclick = () => act('/api/friends/answer', { id: +b.dataset.yes, accept: true })));
  body.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => act('/api/friends/answer', { id: +b.dataset.no, accept: false })));
  body.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = () => act('/api/friends/remove', { id: +b.dataset.cancel })));
  body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    const id = +b.dataset.del;
    if (removing !== id) { removing = id; render(); return; }
    removing = null;
    act('/api/friends/remove', { id });
  }));
  body.querySelectorAll('[data-call]').forEach((b) => (b.onclick = async () => {
    const f = state.friends.find((x) => x.id === +b.dataset.call);
    try {
      await authed('POST', '/api/invite', { id: f.id });
      waiting = { id: f.id, name: f.name, t: Date.now() };
      msg = `Позвали ${f.name}. Ждём ответа…`;
    } catch (ex) { msg = ex.message; }
    render();
  }));
}

async function act(url, data, done) {
  try {
    const s = await authed('POST', url, data);
    state = { ...state, ...s };
    msg = s.msg || '';
    done?.();
  } catch (ex) { msg = ex.message; }
  render();
  updateBadge();
}
