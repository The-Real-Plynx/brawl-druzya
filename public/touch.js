// Сенсорное управление для телефона и планшета.
// Левая половина экрана — стик ходьбы, правая — стик прицела.
// Потянул правый стик и отпустил — выстрел туда. Просто тапнул справа — выстрел в ближайшего врага.
let R = 60, DEAD = 14; // радиус стика и мёртвая зона, px
// размер стиков из настроек: k = 1 — обычный
export function setStickSize(k) { R = 60 * k; DEAD = 14 * k; document.documentElement.style.setProperty('--sk', k); }
let mode = 'auto', applyMode = null;
export function setControlMode(m) { mode = m; applyMode?.(m); }
export function setStickAlpha(a) { document.documentElement.style.setProperty('--sa', a); }

export function setupTouch(canvas, { onFire, onStart, container = document.body } = {}) {
  const st = {
    used: false,              // хоть раз трогали экран в бою
    mx: 0, mz: 0,             // ходьба, -1..1
    aiming: false, ax: 0, az: 0, amag: 0, // прицел правым стиком
  };
  const ui = document.createElement('div');
  ui.id = 'touchUi';
  ui.hidden = true;
  ui.innerHTML = '<div class="tstick tl"><i></i></div><div class="tstick tr"><i></i></div>';
  container.append(ui);
  // на телефоне стики видны сразу, на компьютере — только после касания
  const show = (on) => { st.used = on; ui.hidden = !on; document.body.classList.toggle('touchmode', on); };
  if (matchMedia('(pointer: coarse)').matches) show(true);
  // режим управления из настроек: auto | pc | phone
  applyMode = (m) => {
    mode = m;
    if (m === 'phone') show(true);
    else if (m === 'pc') show(false);
    else show(matchMedia('(pointer: coarse)').matches);
  };
  applyMode(mode);
  const [lEl, rEl] = ui.querySelectorAll('.tstick');
  const home = (el) => { el.style.left = ''; el.style.top = ''; el.classList.remove('on'); el.firstChild.style.transform = ''; };

  const sticks = { L: null, R: null }; // { id, ox, oy, el, moved }
  const place = (s, x, y) => {
    s.el.style.left = s.ox + 'px'; s.el.style.top = s.oy + 'px';
    let dx = x - s.ox, dy = y - s.oy;
    const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    dx *= k; dy *= k;
    s.el.firstChild.style.transform = `translate(${dx}px, ${dy}px)`;
    return { dx, dy, d };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || mode === 'pc') return;
    e.preventDefault();
    if (!st.used) show(true);
    onStart?.();
    const side = e.clientX < innerWidth / 2 ? 'L' : 'R';
    if (sticks[side]) return;
    const s = sticks[side] = { id: e.pointerId, ox: e.clientX, oy: e.clientY, el: side === 'L' ? lEl : rEl, moved: false };
    s.el.classList.add('on');
    place(s, e.clientX, e.clientY);
    canvas.setPointerCapture?.(e.pointerId);
  }, { passive: false });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') return;
    for (const side of ['L', 'R']) {
      const s = sticks[side];
      if (!s || s.id !== e.pointerId) continue;
      const { dx, dy, d } = place(s, e.clientX, e.clientY);
      if (side === 'L') {
        if (d > DEAD) { st.mx = dx / R; st.mz = dy / R; } else { st.mx = st.mz = 0; }
      } else if (d > DEAD) {
        s.moved = true;
        st.aiming = true; st.ax = dx; st.az = dy; st.amag = Math.min(1, Math.hypot(dx, dy) / R);
      } else st.aiming = false;
    }
  });

  const up = (e) => {
    if (e.pointerType !== 'touch') return;
    for (const side of ['L', 'R']) {
      const s = sticks[side];
      if (!s || s.id !== e.pointerId) continue;
      sticks[side] = null;
      home(s.el);
      if (side === 'L') { st.mx = st.mz = 0; continue; }
      const cancel = e.type === 'pointercancel';
      if (!cancel) onFire?.(st.aiming ? { x: st.ax, z: st.az, mag: st.amag } : null); // null = автоприцел
      st.aiming = false;
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  st.reset = () => { sticks.L = sticks.R = null; home(lEl); home(rEl); st.mx = st.mz = 0; st.aiming = false; };
  return st;
}
