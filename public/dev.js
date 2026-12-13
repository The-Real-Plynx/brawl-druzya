// Режим разработчика: панель с читами. Открывается кнопкой «Разраб» в меню, кнопкой 🛠 в бою или клавишей Ё (`).
// Монеты работают везде. Кнопки боя (боты, конец матча, сквозь стены) — только в бою с ботами или в пещере.
const $ = (id) => document.getElementById(id);

export function setupDev(api) {
  const panel = document.createElement('div');
  panel.id = 'devPanel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="dev-head"><b>Режим разраба</b><button class="dev-x" aria-label="Закрыть">✕</button></div>
    <div class="dev-sec">
      <h4>Монеты</h4>
      <div class="dev-row"><input id="devCoins" type="number" step="1" value="1000" aria-label="Сколько монет"><button id="devCoinsAdd">Добавить</button></div>
      <div class="dev-row quick"><button data-c="100">+100</button><button data-c="1000">+1000</button><button data-c="100000">+100000</button></div>
    </div>
    <div class="dev-sec" id="devGame">
      <h4>В бою</h4>
      <p class="dev-note" id="devNote"></p>
      <button id="devAddBot">🎯 Добавить бота</button>
      <div id="devBotOpts" class="dev-sub" hidden>
        <div class="dev-row"><span class="dev-lbl">ХП</span><input id="devBotHp" type="number" min="1" step="100" value="5000" aria-label="Здоровье манекена"></div>
        <label class="dev-tog"><input type="checkbox" id="devBotGod"> ♾ Неубиваемый</label>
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
  $('devCoinsAdd').onclick = (e) => addCoins(Number($('devCoins').value), e.currentTarget);
  $('devCoins').addEventListener('keydown', (e) => { if (e.key === 'Enter') addCoins(Number(e.target.value), $('devCoinsAdd')); });
  panel.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => addCoins(Number(b.dataset.c), b)));

  // «Добавить бота»: снизу появляется выбор — куда нажму или где стою; бот без интеллекта, просто стоит
  $('devAddBot').onclick = () => { $('devBotOpts').hidden = !$('devBotOpts').hidden; };
  $('devBotGod').onchange = (e) => { $('devBotHp').disabled = e.target.checked; };
  const botOpts = (where) => ({ where, god: $('devBotGod').checked, hp: Math.max(1, Math.round(Number($('devBotHp').value) || 5000)) });
  $('devBotMe').onclick = (e) => { if (api.addBot(botOpts('me'))) flash(e.currentTarget); };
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
