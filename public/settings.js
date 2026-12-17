// Настройки игрока: звук, графика, сенсорные стики. Хранятся в localStorage (bd_settings).
const KEY = 'bd_settings';
const PHONE = matchMedia('(pointer: coarse)').matches;
// догадка об устройстве: сенсорный экран шире 600 px по короткой стороне — планшет
export const GUESS = !PHONE ? 'pc' : Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone';
const DEF = { sound: true, volume: 70, quality: PHONE ? 'mid' : 'high', stickSize: 100, stickAlpha: 55, controls: 'auto' };

function load() {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEF }; }
}
export const settings = load();
const subs = [];
// fn(settings) вызывается сразу и после каждого изменения
export function onSettings(fn) { subs.push(fn); fn(settings); }
function set(k, v) {
  settings[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
  subs.forEach((fn) => fn(settings));
}

const CONTROLS = [['auto', 'Авто'], ['pc', 'Компьютер'], ['tablet', 'Планшет'], ['phone', 'Телефон']];

// ---------- «С какого ты устройства?» при первом входе ----------
const ICONS = {
  phone: '<svg viewBox="0 0 64 64"><rect x="20" y="6" width="24" height="52" rx="6" fill="#7ee8ff" stroke="#1c1838" stroke-width="4"/><rect x="24" y="13" width="16" height="34" rx="2" fill="#2f8fff"/><circle cx="32" cy="52" r="2.6" fill="#1c1838"/></svg>',
  tablet: '<svg viewBox="0 0 64 64"><rect x="8" y="10" width="48" height="44" rx="6" fill="#b48cff" stroke="#1c1838" stroke-width="4"/><rect x="13" y="15" width="38" height="31" rx="2" fill="#7a4ee8"/><circle cx="32" cy="50" r="2.4" fill="#1c1838"/></svg>',
  pc: '<svg viewBox="0 0 64 64"><rect x="10" y="12" width="44" height="30" rx="4" fill="#ffd23f" stroke="#1c1838" stroke-width="4"/><rect x="15" y="17" width="34" height="20" rx="2" fill="#ff9d2e"/><path d="M4 46h56l-5 8H9z" fill="#ffd23f" stroke="#1c1838" stroke-width="4" stroke-linejoin="round"/></svg>',
};
const DEVICES = [['phone', 'Телефон', 'Меню под маленький экран'], ['tablet', 'Планшет', 'Крупное меню и кнопки'], ['pc', 'Компьютер', 'Клавиши и мышь']];

// вид игры под устройство: класс на <body> (dev-phone, dev-tablet, dev-pc).
// Телефон боком — компактное меню, стоя — просьба повернуть; планшет — всё крупнее.
let rotateEl = null;
function applyDevice() {
  const dev = settings.controls === 'auto' ? GUESS : settings.controls;
  for (const d of ['phone', 'tablet', 'pc']) document.body.classList.toggle('dev-' + d, dev === d);
  if (dev === 'phone' && !rotateEl) {
    rotateEl = document.createElement('div');
    rotateEl.id = 'rotateHint';
    rotateEl.innerHTML = `<div class="rh-ico">${ICONS.phone}<span>↻</span></div><b>Поверни телефон боком</b><small>Так видно всю арену</small>`;
    document.body.append(rotateEl);
  }
}
subs.push(applyDevice);
applyDevice();
export function askDevice(onDone) {
  document.body.classList.add('picking');
  const d = document.createElement('div');
  d.id = 'devicePick';
  d.innerHTML = `<div class="dp-box"><h2>С какого ты устройства?</h2>
    <div class="dp-row">${DEVICES.map(([v, t, n]) => `<button data-d="${v}" class="${v === GUESS ? 'guess' : ''}">${ICONS[v]}<b>${t}</b><small>${n}</small>${v === GUESS ? '<i>похоже, это</i>' : ''}</button>`).join('')}</div>
    <p>Поменять можно в настройках ⚙️</p></div>`;
  document.body.append(d);
  d.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => {
    set('controls', b.dataset.d); set('deviceAsked', true);
    d.remove(); document.body.classList.remove('picking'); onDone?.(b.dataset.d);
  }));
}
const QUALITY = [['low', 'Низкое'], ['mid', 'Среднее'], ['high', 'Высокое']];

export function setupSettings({ onRename, onHelp } = {}) {
  const p = document.createElement('div');
  p.id = 'settingsPanel';
  p.className = 'sheet';
  p.hidden = true;
  p.innerHTML = `
  <div class="sheetbox small">
    <div class="sheethead"><h2>Настройки</h2><button class="x" data-x aria-label="Закрыть">✕</button></div>
    <div class="st-row"><span>Звук</span><button id="stSound" class="st-toggle"></button></div>
    <label class="st-row"><span>Громкость</span><input id="stVol" type="range" min="0" max="100" step="5"><b id="stVolV"></b></label>
    <div class="st-row"><span>Графика</span><div id="stQ" class="st-seg">${QUALITY.map(([v, t]) => `<button data-q="${v}">${t}</button>`).join('')}</div></div>
    <p class="st-note">Низкое — без теней, если игра тормозит.</p>
    <div class="st-row"><span>Устройство</span><div id="stC" class="st-seg">${CONTROLS.map(([v, t]) => `<button data-c="${v}">${t}</button>`).join('')}</div></div>
    <p class="st-note">Авто — само поймёт: на телефоне и планшете стики, на компьютере клавиши и мышь.</p>
    <h3 class="st-h">Стики на телефоне</h3>
    <label class="st-row"><span>Размер</span><input id="stSize" type="range" min="70" max="150" step="10"><b id="stSizeV"></b></label>
    <label class="st-row"><span>Видимость</span><input id="stAlpha" type="range" min="20" max="100" step="5"><b id="stAlphaV"></b></label>
    <button id="stHelp" class="st-help">❓ Помощь и поддержка</button>
    <button id="stName" class="st-name">Изменить имя</button>
    <button id="stReset" class="st-reset">Сбросить настройки</button>
  </div>`;
  document.body.append(p);
  const q = (s) => p.querySelector(s);

  const render = () => {
    q('#stSound').textContent = settings.sound ? 'ВКЛ' : 'ВЫКЛ';
    q('#stSound').classList.toggle('off', !settings.sound);
    q('#stVol').value = settings.volume; q('#stVolV').textContent = settings.volume + '%';
    q('#stVol').disabled = !settings.sound;
    p.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === settings.quality));
    p.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === settings.controls));
    q('#stSize').value = settings.stickSize; q('#stSizeV').textContent = settings.stickSize + '%';
    q('#stAlpha').value = settings.stickAlpha; q('#stAlphaV').textContent = settings.stickAlpha + '%';
  };
  q('#stSound').onclick = () => { set('sound', !settings.sound); render(); };
  q('#stVol').oninput = (e) => { set('volume', +e.target.value); render(); };
  q('#stSize').oninput = (e) => { set('stickSize', +e.target.value); render(); };
  q('#stAlpha').oninput = (e) => { set('stickAlpha', +e.target.value); render(); };
  p.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { set('quality', b.dataset.q); render(); }; });
  p.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { set('controls', b.dataset.c); render(); }; });
  q('#stHelp').onclick = () => onHelp?.();
  q('#stReset').onclick = () => { for (const k in DEF) set(k, DEF[k]); render(); };
  q('#stName').onclick = () => { close(); onRename?.(); };
  const close = () => { p.hidden = true; };
  q('[data-x]').onclick = close;
  p.addEventListener('pointerdown', (e) => { if (e.target === p) close(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && !p.hidden) close(); });

  if (!settings.deviceAsked) askDevice(render);
  return {
    open({ canRename = true } = {}) { render(); q('#stName').hidden = !canRename; p.hidden = false; },
    close,
    get isOpen() { return !p.hidden; },
  };
}
