// Меню «☰» справа сверху в лобби: выезжающий список пунктов.
const HELP = `
  <div class="htabs"><button data-t="pc">💻 Компьютер</button><button data-t="phone">📱 Телефон</button><button data-t="faq">❓ Вопросы</button></div>
  <div data-p="pc"><p>WASD или стрелки — ходить<br>Мышь — целиться<br>ЛКМ или пробел — атака<br>Q — гаджет<br>Ё — режим разраба<br>Esc — закрыть окно</p></div>
  <div data-p="phone"><p>Левая половина экрана — стик ходьбы<br>Правая половина — стик прицела: потяни и отпусти, чтобы выстрелить<br>Просто тапни справа — выстрел в ближайшего врага<br>Кнопка над правым стиком — гаджет</p>
    <p>Стики слишком маленькие или мешают? Настройки → Стики на телефоне.</p></div>
  <div data-p="faq"><p><b>Игра тормозит?</b><br>Настройки → Графика → Низкое.</p>
    <p><b>Нет звука?</b><br>Настройки → Звук: ВКЛ. Звук включается после первого нажатия в игре.</p>
    <p><b>На компьютере появились стики?</b><br>Настройки → Управление → Компьютер.</p>
    <p><b>Как получить монеты?</b><br>Выбивай соперников в бою: +10 монет за каждого.</p>
    <p><b>Нашёл ошибку или есть идея?</b><br>Напиши создателю игры — Ивану.</p></div>`;

export function setupMenu(items) {
  const bar = document.querySelector('#lobby .topbar');
  const res = bar.querySelector('.res');
  const right = document.createElement('div');
  right.className = 'tright';
  res.replaceWith(right);
  const btn = document.createElement('button');
  btn.id = 'menuBtn'; btn.className = 'menubtn'; btn.setAttribute('aria-label', 'Меню');
  btn.innerHTML = '<i></i><i></i><i></i>';
  right.append(res, btn);

  const m = document.createElement('div');
  m.id = 'sideMenu'; m.hidden = true;
  m.innerHTML = `<div class="sm-list">${items.map((it, i) =>
    `<button class="sm-item" data-i="${i}"><span class="sm-ico">${it.icon}</span><span>${it.title}</span></button>`).join('')}</div>`;
  document.body.append(m);

  const help = document.createElement('div');
  help.id = 'helpPanel'; help.className = 'sheet'; help.hidden = true;
  help.innerHTML = `<div class="sheetbox small"><div class="sheethead"><h2>Помощь</h2><button class="x" aria-label="Закрыть">✕</button></div><div class="helptext">${HELP}</div></div>`;
  document.body.append(help);
  const closeHelp = () => { help.hidden = true; };
  help.querySelector('.x').onclick = closeHelp;
  const tab = (t) => {
    help.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    help.querySelectorAll('[data-p]').forEach((d) => { d.hidden = d.dataset.p !== t; });
  };
  help.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => tab(b.dataset.t); });
  const openHelp = () => { tab(document.body.classList.contains('touchmode') ? 'phone' : 'pc'); help.hidden = false; };
  help.addEventListener('pointerdown', (e) => { if (e.target === help) closeHelp(); });

  const close = () => { m.hidden = true; btn.classList.remove('on'); };
  btn.onclick = () => { const o = m.hidden; m.hidden = !o; btn.classList.toggle('on', o); };
  m.addEventListener('pointerdown', (e) => { if (e.target === m) close(); });
  m.querySelectorAll('.sm-item').forEach((b) => {
    b.onclick = () => { close(); const it = items[+b.dataset.i]; it.help ? openHelp() : it.run(); };
  });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') { close(); closeHelp(); } });
  return { close, openHelp };
}
