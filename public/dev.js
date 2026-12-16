// Режим разработчика: панель с читами. Открывается кнопкой «Разраб» в меню, кнопкой 🛠 в бою или клавишей Ё (`).
// Монеты и свои режимы — в меню. Кнопки боя (боты, конец матча, сквозь стены) — только в бою с ботами или в пещере.
const $ = (id) => document.getElementById(id);

// ---------- свои режимы и карты ----------
// Иван создаёт режим со своим названием и добавляет в него карты из редактора (.json: name, theme, rows).
// Режим появляется в меню выбора режима; бой идёт с ботами на случайной карте режима. Всё хранится в браузере.
const MAP_CHARS = new Set('.#~*Sxkc bBnm'.replace(' ', ''));
const load = (k, d) => { try { const v = localStorage.getItem('bd_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('bd_' + k, JSON.stringify(v)); return true; } catch { return false; } };
export function devModes() {
  let list = load('devmodes', null);
  if (!list) { // карты, загруженные раньше без режимов, складываем в режим «Мои карты»
    const old = load('devmaps', []);
    list = old.length ? [{ id: 'c' + Date.now().toString(36), name: 'Мои карты', maps: old }] : [];
    save('devmodes', list);
  }
  return list;
}
export const findDevMode = (id) => devModes().find((m) => m.id === id) || null;
// карта для боя: случайная из режима
export function pickDevMap(id) { const ms = findDevMode(id)?.maps || []; return ms.length ? ms[Math.floor(Math.random() * ms.length)] : null; }
// ---------- правила режима ----------
// Иван пишет словами, как работает режим; Claude переводит текст в эти настройки. Чего здесь нет — Claude перечисляет в «не умею».
export const RULES = {
  bots: { def: 4, min: 0, max: 15, int: true, about: 'сколько ботов-соперников с интеллектом' },
  myHp: { def: 1, min: 0.1, max: 20, about: 'множитель здоровья игрока' },
  botHp: { def: 1, min: 0.1, max: 20, about: 'множитель здоровья ботов' },
  myDamage: { def: 1, min: 0.1, max: 20, about: 'множитель урона игрока' },
  botDamage: { def: 1, min: 0, max: 20, about: 'множитель урона ботов (0 — боты не наносят урон)' },
  speed: { def: 1, min: 0.3, max: 3, about: 'множитель скорости бега всех бойцов' },
  reload: { def: 1, min: 0.2, max: 10, about: 'во сколько раз быстрее перезаряжаются атаки (2 — вдвое быстрее)' },
  regen: { def: true, bool: true, about: 'лечатся ли бойцы вне боя' },
  gadgets: { def: true, bool: true, about: 'можно ли брать гаджеты' },
  respawn: { def: true, bool: true, about: 'возвращаются ли выбитые в бой (false — выбывание, побеждает последний живой)' },
  killsToWin: { def: 0, min: 0, max: 200, int: true, about: 'сколько выбиваний нужно для победы (0 — без лимита)' },
  timeLimit: { def: 0, min: 0, max: 3600, int: true, about: 'длительность матча в секундах (0 — без лимита), в конце побеждает тот, у кого больше выбиваний' },
};
export function normalizeRules(r = {}) {
  const out = {};
  for (const [k, d] of Object.entries(RULES)) {
    let v = r?.[k];
    if (d.bool) v = typeof v === 'boolean' ? v : d.def;
    else { v = Number(v ?? d.def); if (!Number.isFinite(v)) v = d.def; v = Math.min(d.max, Math.max(d.min, d.int ? Math.round(v) : v)); }
    out[k] = v;
  }
  return out;
}
// короткий список того, что отличается от обычной схватки
export function rulesLines(r) {
  const n = normalizeRules(r), L = [], x = (v) => '×' + (+v.toFixed(2));
  if (n.bots !== 4) L.push(n.bots ? `Ботов: ${n.bots}` : 'Без ботов');
  if (n.myHp !== 1) L.push(`Твоё ХП ${x(n.myHp)}`);
  if (n.botHp !== 1) L.push(`ХП ботов ${x(n.botHp)}`);
  if (n.myDamage !== 1) L.push(`Твой урон ${x(n.myDamage)}`);
  if (n.botDamage !== 1) L.push(n.botDamage ? `Урон ботов ${x(n.botDamage)}` : 'Боты не наносят урон');
  if (n.speed !== 1) L.push(`Скорость ${x(n.speed)}`);
  if (n.reload !== 1) L.push(`Перезарядка быстрее ${x(n.reload)}`);
  if (!n.regen) L.push('Без лечения');
  if (!n.gadgets) L.push('Без гаджетов');
  if (!n.respawn) L.push('Выбывание: побеждает последний');
  if (n.killsToWin) L.push(`До ${n.killsToWin} выбиваний`);
  if (n.timeLimit) L.push(`Время: ${n.timeLimit >= 60 ? Math.floor(n.timeLimit / 60) + ' мин' + (n.timeLimit % 60 ? ' ' + (n.timeLimit % 60) + ' с' : '') : n.timeLimit + ' с'}`);
  return L.length ? L : ['Как обычная схватка с ботами'];
}
const RULES_PROMPT = (text) => `Ты помогаешь мальчику Ивану придумывать режимы для его браузерной игры «Бравл друзья» (арена с видом сверху, все против всех, бойцы стреляют, есть боты).
Он описал словами, как должен работать новый режим. Переведи описание в настройки. Используй ТОЛЬКО эти настройки:
${Object.entries(RULES).map(([k, d]) => `- ${k}: ${d.about}; по умолчанию ${d.def}${d.bool ? '' : `, от ${d.min} до ${d.max}`}`).join('\n')}
Что не упомянуто — оставь по умолчанию. Если чего-то из описания нельзя сделать этими настройками, не выдумывай, а запиши это в unsupported коротко по-русски.
Ответь только JSON без пояснений: {"rules": {...только изменённые настройки...}, "summary": "одно короткое предложение по-русски, как ты понял режим", "unsupported": ["..."]}
Описание режима от Ивана:
«${text}»`;
export async function askClaudeRules(text) {
  const sample = await window.claude?.use?.('sample');
  if (!sample) throw { code: 'not_granted' };
  const v = await sample.json(RULES_PROMPT(text), { modelTier: 'default' });
  return { rules: normalizeRules(v?.rules), summary: String(v?.summary || '').slice(0, 300), unsupported: (Array.isArray(v?.unsupported) ? v.unsupported : []).map(String).slice(0, 10) };
}

// проверка файла: возвращает карту или текст ошибки
function parseMap(text, fileName) {
  let d;
  try { d = JSON.parse(text); } catch { return 'Это не файл карты: не получилось прочитать JSON.'; }
  const rows = Array.isArray(d) ? d : d?.rows;
  if (!Array.isArray(rows) || !rows.length || !rows.every((r) => typeof r === 'string')) return 'В файле нет клеток карты (rows).';
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
  if (w < 5 || h < 5 || w > 150 || h > 150) return `Размер ${w}×${h}: нужно от 5 до 150 клеток.`;
  // неизвестные символы превращаем в траву, короткие строки добиваем стеной
  const fixed = rows.map((r) => [...r.padEnd(w, '#')].map((c) => (MAP_CHARS.has(c) ? c : '.')).join(''));
  if (!fixed.some((r) => r.includes('S'))) return 'На карте нет точки появления (S). Поставь спавн в редакторе.';
  const name = String(d.name || fileName.replace(/\.json$/i, '') || 'Моя карта').slice(0, 30);
  return { id: 'm' + Date.now().toString(36), name, theme: d.theme === 'cave' ? 'cave' : 'meadow', rows: fixed, w, h };
}

export function setupDev(api) {
  const panel = document.createElement('div');
  panel.id = 'devPanel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="dev-head"><b>Режим разраба</b><button class="dev-x" aria-label="Закрыть">✕</button></div>
    <div class="dev-sec">
      <h4>Статус разработчика</h4>
      <label class="dev-row"><input id="devStatus" type="checkbox"> Я разработчик: открыты закрытые гаджеты</label>
    </div>
    <div class="dev-sec">
      <h4>Монеты</h4>
      <div class="dev-row"><input id="devCoins" type="number" step="1" value="1000" aria-label="Сколько монет"><button id="devCoinsAdd">Добавить</button></div>
      <div class="dev-row quick"><button data-c="100">+100</button><button data-c="1000">+1000</button><button data-c="100000">+100000</button></div>
    </div>
    <div class="dev-sec" id="devMapsSec">
      <h4>Свои режимы</h4>
      <p class="dev-note" id="devMapNote" hidden>Режимы и карты меняются в меню, до боя.</p>
      <div class="dev-row"><select id="devMode" aria-label="Режим"></select><button id="devModeNew" class="plus" aria-label="Создать режим">＋</button></div>
      <div id="devNewBox" class="dev-sub" hidden>
        <input id="devModeName" maxlength="24" placeholder="Название режима" autocomplete="off">
        <button id="devModeCreate">Создать режим</button>
      </div>
      <div id="devModeBox">
        <div id="devMapList" class="dev-maps"></div>
        <div class="dev-row"><button id="devMapLoad">📂 Добавить карту</button><button id="devModeDel" aria-label="Удалить режим" title="Удалить режим">🗑</button></div>
        <label class="dev-lbl2" for="devRulesText">Как работает режим (напиши своими словами)</label>
        <textarea id="devRulesText" rows="3" maxlength="1500" placeholder="Например: у всех в 2 раза больше ХП, 6 ботов, кто первый выбьет 10 — победил"></textarea>
        <button id="devRulesGo">✨ Claude, сделай</button>
        <div id="devRulesOut" class="dev-rules"></div>
      </div>
      <input id="devMapFile" type="file" accept=".json,application/json" hidden>
      <p class="dev-msg" id="devMapMsg"></p>
    </div>
    <div class="dev-sec" id="devGame">
      <h4>В бою</h4>
      <p class="dev-note" id="devNote"></p>
      <button id="devAddBot">🎯 Добавить бота</button>
      <div id="devBotOpts" class="dev-sub" hidden>
        <div class="dev-row"><span class="dev-lbl">ХП</span><input id="devBotHp" type="number" min="1" step="100" value="5000" aria-label="Здоровье манекена"></div>
        <label class="dev-tog"><input type="checkbox" id="devBotGod"> ♾ Неубиваемый</label>
        <div class="dev-row"><span class="dev-lbl3">Ходит</span><select id="devBotMove" aria-label="Как ходит манекен">
          <option value="">Стоит на месте</option><option value="loop">По точкам по кругу (1→2→3→4→1)</option>
          <option value="pingpong">По точкам туда и обратно (1→4→1)</option><option value="random">По точкам случайно</option></select></div>
        <div class="dev-row"><span class="dev-lbl3">Скорость</span><input id="devBotSpeed" type="number" step="0.5" value="3" aria-label="Скорость манекена" title="Любое число. Минус — идёт по точкам в обратном порядке, 0 — стоит"></div>
        <div class="dev-row"><button id="devBotClick">🖱 Куда нажму</button><button id="devBotMe">📍 Где стою</button></div>
      </div>
      <button id="devDelBots">🗑 Удалить всех ботов</button>
      <label class="dev-tog"><input type="checkbox" id="devNoclip"> 👻 Сквозь стены</label>
      <button id="devEnd" class="danger">🏁 Конец матча</button>
    </div>
    <p class="dev-hint">Клавиша Ё — открыть или закрыть</p>`;
  document.body.append(panel);

  const flash = (b) => { b.classList.remove('ok'); void b.offsetWidth; b.classList.add('ok'); };
  const addCoins = (n, b) => { if (!Number.isFinite(n) || n === 0) return; api.addCoins(Math.trunc(n)); flash(b); };
  $('devStatus').checked = load('devstatus', false);
  $('devStatus').onchange = (e) => { save('devstatus', e.target.checked); api.onModesChange?.(); }; // меню перерисует гаджеты
  $('devCoinsAdd').onclick = (e) => addCoins(Number($('devCoins').value), e.currentTarget);
  $('devCoins').addEventListener('keydown', (e) => { if (e.key === 'Enter') addCoins(Number(e.target.value), $('devCoinsAdd')); });
  panel.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => addCoins(Number(b.dataset.c), b)));

  // свои режимы: ＋ создать, выбрать, добавить карты из файла, удалить
  const mapMsg = (t, bad) => { $('devMapMsg').textContent = t; $('devMapMsg').classList.toggle('bad', !!bad); };
  const escH = (t) => String(t).replace(/[<&"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '"': '&quot;' })[c]);
  let cur = null; // режим, открытый в панели
  const setModes = (list) => { const ok = save('devmodes', list); api.onModesChange?.(); return ok; };
  function fillModes() {
    const list = devModes();
    if (!list.some((m) => m.id === cur)) cur = list[0]?.id || null;
    $('devMode').innerHTML = list.length ? list.map((m) => `<option value="${m.id}">${escH(m.name)}</option>`).join('') : '<option value="">Режимов пока нет — нажми ＋</option>';
    $('devMode').value = cur || '';
    const m = list.find((x) => x.id === cur);
    $('devModeBox').hidden = !m;
    const busy = api.inGame();
    $('devMapList').innerHTML = !m ? '' : m.maps.length
      ? m.maps.map((k) => `<div class="dev-map"><span>🗺 ${escH(k.name)} <small>${k.w}×${k.h}</small></span><button data-del="${k.id}" aria-label="Убрать карту" ${busy ? 'disabled' : ''}>✕</button></div>`).join('')
      : '<p class="dev-empty">Карт пока нет. Добавь файл из редактора карт.</p>';
    $('devMapList').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      const list2 = devModes(), md = list2.find((x) => x.id === cur);
      const k = md.maps.find((x) => x.id === b.dataset.del);
      md.maps = md.maps.filter((x) => x.id !== b.dataset.del);
      setModes(list2); fillModes(); mapMsg(`Карта «${k.name}» убрана из режима.`);
    }));
    for (const id of ['devMode', 'devModeNew', 'devMapLoad', 'devModeDel', 'devModeCreate', 'devRulesText', 'devRulesGo']) $(id).disabled = busy || (id === 'devRulesGo' && thinking);
    if (m && document.activeElement !== $('devRulesText')) $('devRulesText').value = m.text || '';
    showRules(m);
    $('devMapNote').hidden = !busy;
    if (busy) $('devNewBox').hidden = true;
  }
  // правила: текст Ивана → Claude → настройки режима
  let thinking = false;
  function showRules(m) {
    const out = $('devRulesOut');
    out.innerHTML = '';
    if (!m) return;
    if (thinking) { out.innerHTML = '<p class="dev-empty">Claude думает…</p>'; return; }
    if (!m.rules) return;
    const box = document.createElement('div');
    if (m.summary) { const p = document.createElement('p'); p.className = 'dev-sum'; p.textContent = '🤖 ' + m.summary; box.append(p); }
    const ul = document.createElement('ul');
    for (const t of rulesLines(m.rules)) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
    box.append(ul);
    if (m.unsupported?.length) {
      const p = document.createElement('p'); p.className = 'dev-uns';
      p.textContent = 'Этого игра пока не умеет: ' + m.unsupported.join('; ') + '. Напиши об этом Claude в проекте, и он добавит.';
      box.append(p);
    }
    out.append(box);
  }
  $('devRulesGo').onclick = async () => {
    const text = $('devRulesText').value.trim();
    if (!cur) return;
    if (!text) { mapMsg('Напиши, как работает режим.', true); return; }
    const id = cur;
    thinking = true; mapMsg(''); fillModes();
    try {
      const r = await askClaudeRules(text);
      const list = devModes(), md = list.find((x) => x.id === id);
      if (md) { Object.assign(md, { text, rules: r.rules, summary: r.summary, unsupported: r.unsupported }); setModes(list); }
      thinking = false; fillModes();
      mapMsg('Готово! Правила сохранены в режиме.');
    } catch (e) {
      thinking = false; fillModes();
      const list = devModes(), md = list.find((x) => x.id === id);
      if (md) { md.text = text; setModes(list); }
      mapMsg(e?.code === 'not_granted' ? 'Здесь игра не может спросить Claude. Это работает в игре на claude.ai, если разрешить.'
        : e?.code === 'rate_limited' ? 'Claude сейчас занят, попробуй через минуту.' : 'Не получилось спросить Claude, попробуй ещё раз.', true);
    }
  };
  $('devRulesText').addEventListener('change', () => {
    const list = devModes(), md = list.find((x) => x.id === cur);
    if (md) { md.text = $('devRulesText').value.trim(); setModes(list); }
  });

  $('devMode').onchange = (e) => { cur = e.target.value || null; mapMsg(''); fillModes(); };
  $('devModeNew').onclick = () => { $('devNewBox').hidden = !$('devNewBox').hidden; if (!$('devNewBox').hidden) $('devModeName').focus(); };
  const createMode = () => {
    const name = $('devModeName').value.trim().slice(0, 24);
    if (!name) { mapMsg('Напиши название режима.', true); return; }
    const m = { id: 'c' + Date.now().toString(36), name, maps: [] };
    setModes([...devModes(), m]);
    cur = m.id; $('devModeName').value = ''; $('devNewBox').hidden = true;
    fillModes(); mapMsg(`Режим «${name}» создан. Теперь добавь в него карты.`);
  };
  $('devModeCreate').onclick = createMode;
  $('devModeName').addEventListener('keydown', (e) => { if (e.key === 'Enter') createMode(); });
  $('devModeDel').onclick = (e) => {
    const m = findDevMode(cur); if (!m) return;
    const b = e.currentTarget;
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Точно?'; setTimeout(() => { b.classList.remove('confirm'); b.textContent = '🗑'; }, 2500); return; }
    b.classList.remove('confirm'); b.textContent = '🗑';
    setModes(devModes().filter((x) => x.id !== cur)); cur = null;
    fillModes(); mapMsg(`Режим «${m.name}» удалён.`);
  };
  $('devMapLoad').onclick = () => $('devMapFile').click();
  $('devMapFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f || !cur) return;
    const k = parseMap(await f.text(), f.name);
    if (typeof k === 'string') { mapMsg(k, true); return; }
    const list = devModes(), md = list.find((x) => x.id === cur);
    md.maps = [...md.maps.filter((x) => x.name !== k.name), k]; // карта с тем же именем заменяется
    if (!setModes(list)) { mapMsg('Не хватило места в браузере. Убери старые карты.', true); return; }
    fillModes();
    mapMsg(`Карта «${k.name}» добавлена в режим «${md.name}». Выбери режим в меню и жми «Играть».`);
  };

  // «Добавить бота»: снизу появляется выбор — куда нажму или где стою; бот без интеллекта, просто стоит
  $('devAddBot').onclick = () => { $('devBotOpts').hidden = !$('devBotOpts').hidden; };
  $('devBotGod').onchange = (e) => { $('devBotHp').disabled = e.target.checked; };
  const botOpts = (where) => ({ where, god: $('devBotGod').checked, hp: Math.max(1, Math.round(Number($('devBotHp').value) || 5000)), route: $('devBotMove').value || null, speed: Number.isFinite(Number($('devBotSpeed').value)) ? Number($('devBotSpeed').value) : 3 }); // любое число; минус — обратный порядок точек
  $('devBotMe').onclick = (e) => { const o = botOpts('me'); if (api.addBot(o)) { flash(e.currentTarget); if (o.route) close(); } }; // с маршрутом панель закрываем: дальше клики по арене
  $('devBotClick').onclick = () => { if (api.addBot(botOpts('click'))) close(); };
  $('devDelBots').onclick = (e) => { if (api.removeBots()) flash(e.currentTarget); };
  $('devNoclip').onchange = (e) => api.setNoclip(e.target.checked);
  $('devEnd').onclick = () => { api.endMatch(); close(); };
  panel.querySelector('.dev-x').onclick = () => close();

  // игровые кнопки: в меню и в онлайне выключены
  function refresh() {
    const inGame = api.inGame(), local = api.local();
    const ok = inGame && local;
    for (const id of ['devAddBot', 'devDelBots', 'devNoclip', 'devEnd', 'devBotMe', 'devBotClick']) $(id).disabled = !ok;
    if (!ok) $('devBotOpts').hidden = true;
    $('devGame').classList.toggle('off', !ok);
    $('devNote').textContent = !inGame ? 'Работает только в бою.' : !local ? 'В онлайне выключено, чтобы было честно с друзьями.' : '';
    $('devNote').hidden = ok;
    $('devNoclip').checked = ok && api.getNoclip();
    fillModes(); // режимы и карты меняются только в меню
  }
  function open() { refresh(); panel.hidden = false; }
  function close() { panel.hidden = true; }
  function toggle() { panel.hidden ? open() : close(); }

  addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.repeat || e.target.tagName === 'INPUT') return;
    e.preventDefault();
    toggle();
  });
  // клики по панели не должны стрелять в игре
  panel.addEventListener('mousedown', (e) => e.stopPropagation());

  return { open, close, toggle, refresh };
}
