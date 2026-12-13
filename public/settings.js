// Настройки игрока: звук, графика, сенсорные стики. Хранятся в localStorage (bd_settings).
const KEY = 'bd_settings';
const PHONE = matchMedia('(pointer: coarse)').matches;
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

const CONTROLS = [['auto', 'Авто'], ['pc', 'Компьютер'], ['phone', 'Телефон']];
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
    <div class="st-row"><span>Управление</span><div id="stC" class="st-seg">${CONTROLS.map(([v, t]) => `<button data-c="${v}">${t}</button>`).join('')}</div></div>
    <p class="st-note">Авто — само поймёт: на телефоне стики, на компьютере клавиши и мышь.</p>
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

  return {
    open({ canRename = true } = {}) { render(); q('#stName').hidden = !canRename; p.hidden = false; },
    close,
    get isOpen() { return !p.hidden; },
  };
}
