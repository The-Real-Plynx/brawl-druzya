// Процедурная модель бойца в мультяшном стиле: большая голова, короткое тело, бластер.
// Если у бойца указан model: 'models/xxx.glb', грузится готовая модель (например, из Blender).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { toon, withOutline, footballTexture } from './toon.js';

const S = (r, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);
const C = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 14);

function part(geo, color, x, y, z, parent, outline = 0.035) {
  const m = new THREE.Mesh(geo, toon(color));
  m.position.set(x, y, z);
  withOutline(m, outline);
  parent.add(m);
  return m;
}

// Текстура футболки: развёртка по кругу, перед в центре (u = 0.5), спина по краям.
function shirtTexture(sh) {
  const W = 512, H = 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const hex = (c) => '#' + c.toString(16).padStart(6, '0');
  g.fillStyle = hex(sh.base); g.fillRect(0, 0, W, H);
  if (sh.pattern === 'chevron') { // зигзаги снизу
    const [c1, c2] = sh.patternColors.map(hex);
    for (let row = 0; row < 3; row++) {
      g.fillStyle = row % 2 ? c2 : c1;
      const y = H * 0.5 + row * 12; // видимая часть торса примерно между 0.3H и 0.7H
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= W; x += 32) g.lineTo(x, y + (x / 32) % 2 * 16 - 8);
      g.lineTo(W, H); g.lineTo(0, H); g.fill();
    }
  }
  if (sh.raglan) { // тонкие косые швы от ворота к подмышкам, спереди и сзади
    g.strokeStyle = hex(sh.raglan); g.lineWidth = 7; g.lineCap = 'round';
    for (const cx of [W * 0.5, 0, W]) for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(cx + s * 34, H * 0.16); g.quadraticCurveTo(cx + s * 70, H * 0.26, cx + s * 112, H * 0.46); g.stroke();
    }
  }
  if (sh.collar) { g.fillStyle = hex(sh.collar); g.fillRect(0, 0, W, 14); }
  if (sh.number) {
    g.font = '900 64px Rubik, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 6; g.strokeStyle = '#ffffff'; g.fillStyle = hex(sh.numberColor ?? 0x1b1530);
    const y = H * 0.37;
    const draw = (x, size) => { g.font = `900 ${size}px Rubik, Arial, sans-serif`; g.save(); g.translate(x, y); g.scale(1.2, 1.15); g.strokeText(sh.number, 0, 0); g.fillText(sh.number, 0, 0); g.restore(); };
    draw(W * 0.5 - 62, 34);      // на груди слева
    draw(0, 60); draw(W, 60);    // большая цифра на спине
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tousledHair(head, color) {
  const mat = toon(color);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.365, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), mat);
  cap.position.set(0, 0.02, -0.02); cap.rotation.x = -0.55;
  withOutline(cap, 0.03); head.add(cap);
  // пряди: вытянутые капли, торчат вверх и вперёд
  const tuft = new THREE.ConeGeometry(0.1, 0.24, 8);
  const spots = [[0, 0.34, 0.12, -0.6, 0], [-0.14, 0.32, 0.1, -0.5, 0.5], [0.14, 0.32, 0.1, -0.5, -0.5], [-0.06, 0.38, -0.08, 0.2, 0.3],
    [0.1, 0.37, -0.1, 0.3, -0.3], [-0.24, 0.2, 0.12, -0.6, 0.9], [0.24, 0.2, 0.12, -0.6, -0.9], [0, 0.3, -0.25, 0.8, 0]];
  for (const [x, y, z, rx, rz] of spots) {
    const m = new THREE.Mesh(tuft, mat);
    m.position.set(x, y, z); m.rotation.set(rx, 0, rz);
    withOutline(m, 0.025); head.add(m);
  }
  // чёлка
  for (let i = -2; i <= 2; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), mat);
    m.scale.set(1, 0.7, 0.8);
    m.position.set(i * 0.075, 0.2 - Math.abs(i) * 0.02, 0.27 - Math.abs(i) * 0.03);
    head.add(m);
  }
}

// Короткая стрижка: плотная шапочка волос и маленькая чёлка торчком спереди.
function shortHair(head, color) {
  const mat = toon(color);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.356, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.46), mat);
  cap.position.set(0, 0.03, -0.03); cap.rotation.x = -0.6; cap.scale.set(1.02, 1, 1.02);
  withOutline(cap, 0.028); head.add(cap);
  // виски
  for (const sx of [-1, 1]) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mat);
    s.scale.set(0.45, 1, 1); s.position.set(sx * 0.3, 0.1, -0.08); head.add(s);
  }
  // чёлка: короткий ёжик, чуть приподнят
  for (let i = -3; i <= 3; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mat);
    m.scale.set(1, 0.6, 0.9);
    m.position.set(i * 0.055, 0.29 - Math.abs(i) * 0.012, 0.19 - Math.abs(i) * 0.02);
    m.rotation.x = -0.9; withOutline(m, 0.015); head.add(m);
  }
}

function buildDummy(def) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const straw = 0xe2bd7d, wood = 0x8a5a35;
  part(new THREE.CylinderGeometry(0.42, 0.48, 0.12, 20), 0x6d6a78, 0, 0.06, 0, root, 0.03);
  part(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), wood, 0, 0.38, 0, body, 0.02);
  const sack = part(S(0.36, 24, 18), straw, 0, 0.78, 0, body, 0.04); sack.scale.set(1, 1.1, 0.8);
  // мишень на груди
  [[0.24, 0xe8423f], [0.17, 0xffffff], [0.1, 0xe8423f], [0.04, 0xffffff]].forEach(([r, col], k) => {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.02, 24), toon(col));
    d.rotation.x = Math.PI / 2; d.position.set(0, 0.8, 0.29 + k * 0.006); body.add(d);
  });
  const arm = part(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 8), wood, 0, 0.92, 0, body, 0.02); arm.rotation.z = Math.PI / 2;
  for (const sx of [-1, 1]) part(S(0.08), straw, sx * 0.48, 0.92, 0, body, 0.02);
  const head = new THREE.Group(); head.position.set(0, 1.26, 0); body.add(head);
  part(S(0.22, 20, 16), straw, 0, 0, 0, head, 0.035);
  for (const sx of [-1, 1]) for (const r of [0.7, -0.7]) { // глаза-крестики
    const x = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.02), toon(0x3a2418));
    x.position.set(sx * 0.08, 0.03, 0.2); x.rotation.z = r; head.add(x);
  }
  const stitch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.018, 0.02), toon(0x3a2418)); stitch.position.set(0, -0.08, 0.2); head.add(stitch);
  let t = 0, hit = 0;
  return {
    root, muzzleOffset: new THREE.Vector3(),
    update(dt, moving) { t += dt; hit = Math.max(0, hit - dt); body.rotation.z = Math.sin(t * 18) * hit * 0.6 + (moving ? Math.sin(t * 8) * 0.05 : 0); },
    recoil() {}, tick() {},
    hurt() { hit = 0.35; },
  };
}

// Роботы: стоят на месте. Варианты: boxer, boss, sniper, mouse.
function buildRobot(def) {
  const c = def.colors, v = def.look.variant;
  const root = new THREE.Group(), body = new THREE.Group();
  body.scale.setScalar(def.look.scale || 1);
  root.add(body);
  const metal = c.skin, dark = c.hair, main = c.body, glow = c.accent;
  const eyeMat = toon(glow, { emissive: glow, emissiveIntensity: 0.8 });
  const head = new THREE.Group();
  let gun = null, kick = 0, t = 0, hit = 0;
  if (v === 'mouse') {
    // круглое тельце на колёсике, большие уши, хвост
    part(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 14), dark, 0, 0.12, 0.1, body, 0.02).rotation.z = Math.PI / 2;
    const b = part(S(0.36, 22, 16), main, 0, 0.42, 0, body, 0.04); b.scale.set(1, 0.85, 1.25);
    head.position.set(0, 0.62, 0.3); body.add(head);
    part(S(0.24), main, 0, 0, 0, head, 0.03);
    part(S(0.06), glow, 0, -0.04, 0.24, head, 0.015);
    for (const sx of [-1, 1]) {
      const ear = part(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 20), metal, sx * 0.2, 0.2, -0.05, head, 0.02); ear.rotation.x = Math.PI / 2;
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.045, 20), toon(glow)); inner.rotation.x = Math.PI / 2; inner.position.set(sx * 0.2, 0.2, -0.04); head.add(inner);
      const e = new THREE.Mesh(S(0.045), eyeMat); e.position.set(sx * 0.09, 0.07, 0.2); head.add(e);
    }
    const tail = part(new THREE.TorusGeometry(0.22, 0.03, 8, 20, Math.PI * 1.3), dark, 0, 0.45, -0.45, body, 0.015); tail.rotation.y = Math.PI / 2;
  } else {
    // ноги-опоры и платформа
    part(new THREE.CylinderGeometry(0.4, 0.46, 0.12, 20), dark, 0, 0.06, 0, body, 0.03);
    for (const sx of [-1, 1]) part(new THREE.BoxGeometry(0.16, 0.3, 0.2), metal, sx * 0.15, 0.27, 0, body, 0.025);
    const torso = part(new THREE.BoxGeometry(0.62, 0.5, 0.42), main, 0, 0.66, 0, body, 0.04);
    // экран-панель на груди
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.02), eyeMat); panel.position.set(0, 0.7, 0.22); body.add(panel);
    for (const k of [-1, 0, 1]) { const bolt = new THREE.Mesh(S(0.025, 8, 6), toon(dark)); bolt.position.set(k * 0.1, 0.52, 0.22); body.add(bolt); }
    head.position.set(0, 1.08, 0); body.add(head);
    part(new THREE.BoxGeometry(0.46, 0.34, 0.38), metal, 0, 0, 0, head, 0.035);
    // визор
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.02), toon(0x1b1530)); visor.position.set(0, 0.02, 0.2); head.add(visor);
    if (v === 'sniper') { // один глаз-прицел
      const e = part(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 16), dark, 0.08, 0.02, 0.24, head, 0.02); e.rotation.x = Math.PI / 2;
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), eyeMat); lens.rotation.x = Math.PI / 2; lens.position.set(0.08, 0.02, 0.31); head.add(lens);
    } else for (const sx of [-1, 1]) { const e = new THREE.Mesh(S(0.045), eyeMat); e.position.set(sx * 0.1, 0.02, 0.215); head.add(e); }
    // антенна
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6), dark, 0, 0.27, 0, head, 0.01);
    part(S(0.05), glow, 0, 0.39, 0, head, 0.015).material = eyeMat;
    if (v === 'boss') { // рога-шипы и наплечники
      for (const sx of [-1, 1]) { const h = part(new THREE.ConeGeometry(0.07, 0.24, 8), glow, sx * 0.2, 0.26, 0, head, 0.015); h.rotation.z = -sx * 0.4; }
      for (const sx of [-1, 1]) part(S(0.17), dark, sx * 0.4, 0.86, 0, body, 0.03);
    }
    // руки
    for (const sx of [-1, 1]) {
      const arm = part(C(0.08, 0.26), metal, sx * 0.42, 0.62, 0.05, body, 0.025); arm.rotation.x = -0.4;
      if (v === 'boxer') part(S(0.17), glow === 0xffd23f ? 0xe8423f : glow, sx * 0.42, 0.55, 0.3, body, 0.03).material = toon(0xe8423f);
      else part(S(0.09), dark, sx * 0.42, 0.5, 0.2, body, 0.02);
    }
    if (v === 'sniper') { // длинная винтовка
      gun = new THREE.Group(); gun.position.set(0.3, 0.68, 0.3); body.add(gun);
      part(new THREE.BoxGeometry(0.1, 0.12, 0.4), dark, 0, 0, 0, gun, 0.02);
      const barrel = part(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 10), dark, 0, 0.02, 0.5, gun, 0.015); barrel.rotation.x = Math.PI / 2;
      const scope = part(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 10), main, 0, 0.11, 0.1, gun, 0.015); scope.rotation.x = Math.PI / 2;
    }
  }
  const s = def.look.scale || 1;
  return {
    root, muzzleOffset: new THREE.Vector3(0.3 * s, 0.7 * s, 1.1 * s),
    update(dt) {
      t += dt; hit = Math.max(0, hit - dt);
      body.rotation.z = Math.sin(t * 22) * hit * 0.4;
      head.rotation.y = v === 'sniper' ? 0 : Math.sin(t * 0.8) * 0.25;
      body.position.y = v === 'mouse' ? Math.abs(Math.sin(t * 3)) * 0.03 : 0;
    },
    recoil() { kick = 0.2; },
    tick(dt) { kick = Math.max(0, kick - dt); if (gun) gun.position.z = 0.3 - kick * 0.6; },
    hurt() { hit = 0.3; },
  };
}

export function buildProcedural(def) {
  const c = def.colors, look = def.look || {};
  if (look.kind === 'dummy') return buildDummy(def);
  if (look.kind === 'robot') return buildRobot(def);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const H = look.height ?? 1; // рост: 1 — обычный, меньше — ниже
  body.scale.setScalar(H);

  const legGeo = C(0.11, 0.16).translate(0, -0.08, 0);
  const legColor = look.pants ?? (look.shorts ? c.skin : 0x2b2b4a);
  const legL = part(legGeo, legColor, -0.13, 0.32, 0, body);
  const legR = part(legGeo, legColor, 0.13, 0.32, 0, body);
  if (look.socks) for (const leg of [legL, legR]) part(new THREE.CylinderGeometry(0.115, 0.115, 0.16, 12), look.socks, 0, -0.17, 0, leg, 0.02);
  if (look.pantsLogo) { // маленький значок на левой штанине
    const logo = new THREE.Mesh(new THREE.CircleGeometry(0.03, 12), toon(look.pantsLogo));
    logo.position.set(-0.05, -0.02, 0.105); logo.rotation.y = -0.4; legL.add(logo);
  }
  const shoeColor = look.shoes ?? 0xffffff;
  const shoeL = part(S(0.13), shoeColor, 0, -0.2, 0.04, legL, 0.03); shoeL.scale.set(1, 0.6, 1.3);
  const shoeR = part(S(0.13), shoeColor, 0, -0.2, 0.04, legR, 0.03); shoeR.scale.set(1, 0.6, 1.3);

  const torsoGeo = C(0.27, 0.18);
  let torso;
  if (look.shirt) {
    torso = new THREE.Mesh(torsoGeo, new THREE.MeshToonMaterial({ map: shirtTexture(look.shirt), gradientMap: toon(0).gradientMap }));
    torso.position.set(0, 0.6, 0); torso.rotation.y = Math.PI;
    withOutline(torso, 0.035); body.add(torso);
  } else torso = part(torsoGeo, c.body, 0, 0.6, 0, body);
  torso.scale.set(1, 1, 0.85);
  if (look.shorts) {
    const sh = part(new THREE.CylinderGeometry(0.27, 0.3, 0.16, 18), look.shorts, 0, 0.38, 0, body, 0.025);
    sh.scale.z = 0.85;
  } else part(new THREE.CylinderGeometry(0.265, 0.27, 0.07, 18), look.pants ?? c.accent, 0, 0.47, 0, body, 0.02);
  if (look.sleeves) for (const sx of [-1, 1]) {
    const sl = part(S(0.13), look.sleeves, sx * 0.29, 0.75, 0, body, 0.025);
    sl.scale.set(1, 0.9, 1);
  }
  if (look.medal) { // медаль на ленте
    for (const sx of [-1, 1]) {
      const rib = part(new THREE.BoxGeometry(0.045, 0.3, 0.02), look.medal.ribbon, sx * 0.08, 0.7, 0.235, body, 0.01);
      rib.rotation.z = sx * -0.35; rib.rotation.x = -0.25;
    }
    const disc = part(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 20), look.medal.color, 0, 0.53, 0.25, body, 0.02);
    disc.rotation.x = Math.PI / 2 - 0.15;
    disc.material = toon(look.medal.color, { emissive: look.medal.color, emissiveIntensity: 0.25 });
  }

  const head = new THREE.Group();
  head.position.set(0, 1.05, 0);
  body.add(head);
  part(S(0.34, 28, 20), c.skin, 0, 0, 0, head, 0.045);
  if (look.hair === 'tousled') tousledHair(head, c.hair);
  else if (look.hair === 'short') shortHair(head, c.hair);
  else {
    const hair = part(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), c.hair, 0, 0.03, -0.03, head, 0.03);
    hair.rotation.x = -0.25;
  }
  for (const sx of [-1, 1]) {
    const eye = part(S(0.085), 0xffffff, sx * 0.12, 0.02, 0.29, head, 0.02);
    eye.scale.set(0.9, 1.25, 0.6);
    const pupil = new THREE.Mesh(S(0.045), toon(look.eyes ?? 0x1b1530));
    pupil.position.set(0, 0, 0.06);
    eye.add(pupil);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 6, 12, Math.PI), toon(0x7a2a2a));
  mouth.position.set(0, -0.13, 0.31); mouth.rotation.z = Math.PI;
  head.add(mouth);

  const armColor = look.sleevesLong ?? c.skin; // длинные рукава: рука цвета кофты + ладонь
  const armL = part(C(0.08, 0.16), armColor, -0.33, 0.66, 0, body);
  armL.rotation.z = -0.35;
  if (look.sleevesLong) part(S(0.075), c.skin, 0, -0.17, 0, armL, 0.02);
  const armR = new THREE.Group();
  armR.position.set(0.3, 0.68, 0.08);
  body.add(armR);
  part(C(0.08, 0.16), armColor, 0, 0, 0.08, armR).rotation.x = Math.PI / 2;
  if (look.sleevesLong && look.weapon !== 'fist') part(S(0.075), c.skin, 0, 0, 0.25, armR, 0.02);
  const gun = new THREE.Group();
  gun.position.set(0, 0, 0.3);
  armR.add(gun);
  let fist = null;
  if (look.weapon === 'fist') { // без оружия: большой кулак, который улетает при ударе и отрастает обратно
    fist = new THREE.Group(); fist.position.set(0, 0, -0.06); gun.add(fist);
    part(S(0.11), c.skin, 0, 0, 0, fist, 0.025).scale.set(1, 0.85, 1.1);
    for (const sx of [-0.05, -0.017, 0.017, 0.05]) part(S(0.032, 8, 6), c.skin, sx, 0.04, 0.09, fist, 0.01);
  } else if (look.weapon === 'ball') { // мяч в руке вместо бластера
    const ball = new THREE.Mesh(S(0.15), new THREE.MeshToonMaterial({ map: footballTexture(), gradientMap: toon(0).gradientMap }));
    ball.position.set(0, 0.02, -0.05); withOutline(ball, 0.03); gun.add(ball);
  } else {
    part(new THREE.BoxGeometry(0.18, 0.2, 0.32), c.accent, 0, 0, 0, gun, 0.03);
    const barrel = part(new THREE.CylinderGeometry(0.06, 0.08, 0.26, 12), 0x444466, 0, 0.02, 0.24, gun, 0.025);
    barrel.rotation.x = Math.PI / 2;
  }

  let t = 0, kick = 0;
  return {
    root,
    muzzleOffset: new THREE.Vector3(0.3 * H, 0.7 * H, 0.75),
    update(dt, moving) {
      t += dt * (moving ? 12 : 3);
      const sw = moving ? Math.sin(t) * 0.7 : 0;
      legL.rotation.x = sw; legR.rotation.x = kick > 0 ? -Math.sin((1 - kick / 0.3) * Math.PI) * 1.3 : -sw;
      armL.rotation.x = -sw * 0.6;
      body.position.y = moving ? Math.abs(Math.sin(t)) * 0.06 : Math.sin(t) * 0.015;
      head.rotation.z = moving ? Math.sin(t) * 0.05 : 0;
    },
    recoil() { if (look.weapon === 'ball') kick = 0.3; else if (fist) { fist.scale.setScalar(0.01); gun.position.z = 0.45; } else gun.position.z = 0.18; },
    tick(dt) { kick = Math.max(0, kick - dt); if (fist) fist.scale.setScalar(Math.min(1, fist.scale.x + dt * 2.5)); gun.position.z += (0.3 - gun.position.z) * Math.min(1, dt * 15); },
  };
}

const loader = new GLTFLoader();
const glbCache = new Map();
export async function buildFighter(def) {
  if (!def.model) return buildProcedural(def);
  try {
    if (!glbCache.has(def.model)) glbCache.set(def.model, loader.loadAsync(def.model));
    const gltf = await glbCache.get(def.model);
    const root = new THREE.Group();
    const model = SkeletonUtils.clone(gltf.scene);
    // приводим к росту ~1.4 клетки
    const box = new THREE.Box3().setFromObject(model);
    const h = box.max.y - box.min.y || 1;
    model.scale.setScalar(1.4 / h);
    model.position.y = -box.min.y * (1.4 / h);
    model.traverse((o) => { if (o.isMesh) { o.castShadow = true; withOutline(o, 0.03); } });
    root.add(model);
    const mixer = gltf.animations.length ? new THREE.AnimationMixer(model) : null;
    const clip = (n) => gltf.animations.find((a) => a.name.toLowerCase().includes(n));
    const run = mixer && (clip('run') || clip('walk')), idle = mixer && clip('idle');
    const runA = run && mixer.clipAction(run), idleA = idle && mixer.clipAction(idle);
    idleA?.play();
    let t = 0;
    return {
      root, muzzleOffset: new THREE.Vector3(0.2, 0.7, 0.6),
      update(dt, moving) {
        t += dt;
        if (mixer) {
          if (runA) { runA.enabled = true; runA.setEffectiveWeight(moving ? 1 : 0); if (!runA.isRunning()) runA.play(); }
          idleA?.setEffectiveWeight(moving ? 0 : 1);
          mixer.update(dt);
        } else model.position.y = (moving ? Math.abs(Math.sin(t * 12)) * 0.06 : 0) - box.min.y * (1.4 / h);
      },
      recoil() {}, tick() {},
    };
  } catch (e) {
    console.warn('Не удалось загрузить модель', def.model, e);
    return buildProcedural(def);
  }
}
