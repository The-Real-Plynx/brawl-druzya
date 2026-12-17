import * as THREE from 'three';
import { FIGHTERS, DEFAULT_FIGHTER } from '@shared/fighters.js';
import { MAP_W, MAP_H, MAP_THEME, tileAt, moveCircle, isBush, setMap, registerMap, markers, boxKey, setBoxBroken, spawnPoints, MAPS } from '@shared/map.js';
import { addDummies, runDummies, addRobots } from '@shared/training.js';
import { PLAYABLE } from '@shared/fighters.js';
import { createGame, TICK, BREAKABLE } from '@shared/game.js';
import { runBots, botName } from '@shared/bots.js';
import { toon, withOutline, OUTLINE, footballTexture } from './toon.js';
import { buildFighter } from './fighterModel.js';
import * as sfx from './sound.js';
import { setupLobby, profile } from './lobby.js';
import { setupDev, findDevMode, pickDevMap, normalizeRules } from './dev.js';
import { setupTouch, setStickSize, setStickAlpha, setControlMode } from './touch.js';
import { setupSettings, onSettings } from './settings.js';
import { setupMenu } from './menu.js';
import { setupAccount, account, authToken } from './account.js';
import { setupProfile, badgeHtml } from './profile.js';
import { setupFriends } from './friends.js';

const $ = (id) => document.getElementById(id);
let chosen = DEFAULT_FIGHTER;
const OFFLINE_ONLY = !!window.BRAVL_OFFLINE_ONLY;

// ---------- сцена ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x6cc6ff);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
const CAM_OFF = new THREE.Vector3(0, 17, 10);

const hemi = new THREE.HemisphereLight(0xffffff, 0x88aa66, 1.4);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 60 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 55 : 38;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const lobby = setupLobby(renderer, { offlineOnly: OFFLINE_ONLY, onPlay: (o) => beginMatch(o) });
$('exit').onclick = () => location.reload();
$('resultsMenu').onclick = () => location.reload();
// «Играть снова»: перезагружаем страницу и сразу запускаем тот же режим
$('resultsAgain').onclick = () => { try { sessionStorage.setItem('bd_again', '1'); } catch {} location.reload(); };
try { if (sessionStorage.getItem('bd_again')) { sessionStorage.removeItem('bd_again'); setTimeout(() => $('playBig').click(), 300); } } catch {}

// ---------- арена ----------
const THEMES = {
  meadow: { sky: 0x6cc6ff, hemi: [0xffffff, 0x88aa66, 1.4], sun: 2.2, outer: 0xe9b96e, floor: [0x7fd65a, 0x8fe066],
    wall: [0xd98a4a, 0xf6b26b], edge: [0x7a5cc4, 0x9d82e8], bush: [0x2fae4a, 0x3fc95a], water: [0x3ec5ff, 0x1d6fb8] },
  cave: { sky: 0x1e1828, hemi: [0xcfc2ff, 0x3a2c44, 1.15], sun: 1.6, outer: 0x2e2438, floor: [0x8c7663, 0x9a8470],
    wall: [0x6d6078, 0x8d80a0], edge: [0x4f4560, 0x6c6182], bush: [0x3f8f6a, 0x52a67c], water: [0x46d1e6, 0x1e5a78] },
};
function buildArena() {
  const T = THEMES[MAP_THEME] || THEMES.meadow;
  scene.background = new THREE.Color(T.sky);
  hemi.color.set(T.hemi[0]); hemi.groundColor.set(T.hemi[1]); hemi.intensity = T.hemi[2];
  sun.intensity = T.sun;
  sun.position.set(MAP_W / 2 - 8, 20, MAP_H / 2 + 6);
  sun.target.position.set(MAP_W / 2, 0, MAP_H / 2);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  // подложка вокруг арены
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), toon(T.outer));
  outer.rotation.x = -Math.PI / 2; outer.position.set(MAP_W / 2, -0.6, MAP_H / 2); outer.receiveShadow = true;
  scene.add(outer);

  const tiles = [], walls = [], bushes = [], water = [], crystals = [], flasks = [];
  for (let j = 0; j < MAP_H; j++) for (let i = 0; i < MAP_W; i++) {
    const t = tileAt(i, j);
    if (t === 'c') { crystals.push([i, j]); tiles.push([i, j]); }
    else if (t === 'o') { flasks.push([i, j]); tiles.push([i, j]); }
    else if (t === '#') walls.push([i, j]); else if (t === '~') water.push([i, j]); else tiles.push([i, j]);
    if (t === '*') bushes.push([i, j]);
  }
  // трава в шахматку
  const floor = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.2, 1), toon(0xffffff), tiles.length);
  tiles.forEach(([i, j], k) => {
    floor.setMatrixAt(k, m4.makeTranslation(i + 0.5, -0.1, j + 0.5));
    floor.setColorAt(k, col.set((i + j) % 2 ? T.floor[0] : T.floor[1]));
  });
  floor.receiveShadow = true;
  scene.add(floor);
  // вода
  const wat = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 1), toon(T.water[0], { transparent: true, opacity: 0.9 }), water.length);
  water.forEach(([i, j], k) => wat.setMatrixAt(k, m4.makeTranslation(i + 0.5, -0.15, j + 0.5)));
  scene.add(wat);
  const bed = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 1), toon(T.water[1]), water.length);
  water.forEach(([i, j], k) => bed.setMatrixAt(k, m4.makeTranslation(i + 0.5, -0.35, j + 0.5)));
  scene.add(bed);
  // стены: ящики с крышкой
  const wallGeo = new THREE.BoxGeometry(0.98, 0.95, 0.98);
  const wb = new THREE.InstancedMesh(wallGeo, toon(0xffffff), walls.length);
  const wo = new THREE.InstancedMesh(new THREE.BoxGeometry(1.06, 1.03, 1.06), OUTLINE, walls.length);
  const capGeo = new THREE.BoxGeometry(1.02, 0.16, 1.02);
  const wc = new THREE.InstancedMesh(capGeo, toon(0xffffff), walls.length);
  wallInst.clear(); barrelObj.clear(); wallsDown.clear(); wallInst.meshes = [wb, wo, wc];
  walls.forEach(([i, j], k) => {
    const edge = i === 0 || j === 0 || i === MAP_W - 1 || j === MAP_H - 1;
    const cave = MAP_THEME === 'cave';
    const h = (edge && j > 0 ? 0.45 : 1) * (cave && !(edge && j > 0) ? 1 + ((i * 7 + j * 13) % 4) * 0.12 : 1); // ближняя кромка ниже, чтобы не закрывала бойцов
    wb.setMatrixAt(k, m4.makeScale(1, h, 1).setPosition(i + 0.5, 0.475 * h, j + 0.5));
    wo.setMatrixAt(k, m4.makeScale(1, h, 1).setPosition(i + 0.5, 0.48 * h, j + 0.5));
    wc.setMatrixAt(k, m4.makeTranslation(i + 0.5, 0.95 * h + 0.05, j + 0.5));
    wallInst.set(boxKey(i, j), { k, mats: [wb, wo, wc].map((m) => { const x = new THREE.Matrix4(); m.getMatrixAt(k, x); return x; }), on: true });
    wb.setColorAt(k, col.set(edge ? T.edge[0] : T.wall[0]));
    wc.setColorAt(k, col.set(edge ? T.edge[1] : T.wall[1]));
  });
  for (const m of [wb, wc]) { m.castShadow = true; m.receiveShadow = true; }
  scene.add(wb, wo, wc);
  // бочки: фиолетовые бочки с зелёной жижей сверху, держат как стена
  if (flasks.length) {
    const bodyMat = toon(0x7a3cc0), hoopMat = toon(0x3a2a5c), goo = toon(0x39e07a, { emissive: 0x1fbf5a, emissiveIntensity: 0.7 });
    const pts = []; for (let n = 0; n <= 10; n++) { const t = n / 10; pts.push(new THREE.Vector2(0.34 + Math.sin(t * Math.PI) * 0.08, t * 0.9)); }
    const bodyGeo = new THREE.LatheGeometry(pts, 20), hoopGeo = new THREE.TorusGeometry(0.4, 0.035, 6, 24), gooGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.06, 20);
    for (const [i, j] of flasks) {
      const g = new THREE.Group();
      const body = withOutline(new THREE.Mesh(bodyGeo, bodyMat), 0.04); body.castShadow = true; g.add(body);
      for (const y of [0.2, 0.7]) { const h = new THREE.Mesh(hoopGeo, hoopMat); h.rotation.x = Math.PI / 2; h.position.y = y; g.add(h); }
      const top = new THREE.Mesh(gooGeo, goo); top.position.y = 0.88; g.add(top);
      g.position.set(i + 0.5, 0, j + 0.5);
      g.rotation.y = ((i * 7 + j * 13) % 10) / 10 * Math.PI;
      scene.add(g);
      barrelObj.set(boxKey(i, j), g);
    }
  }
  // кусты
  const per = 4, bgeo = new THREE.IcosahedronGeometry(0.38, 1);
  const bm = new THREE.InstancedMesh(bgeo, toon(0xffffff).clone(), bushes.length * per); // своя копия: прозрачность только у кустов
  const bo = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.42, 1), OUTLINE, bushes.length * per);
  let k = 0;
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  bushes.forEach(([i, j]) => {
    for (let n = 0; n < per; n++) {
      const a = (n / per) * Math.PI * 2 + (i * 7 + j * 3);
      p.set(i + 0.5 + Math.cos(a) * 0.22, 0.45 + (n % 2) * 0.18, j + 0.5 + Math.sin(a) * 0.22);
      s.setScalar(0.95 + ((i * 13 + j * 7 + n) % 5) * 0.06);
      m4.compose(p, q, s);
      bm.setMatrixAt(k, m4); bo.setMatrixAt(k, m4);
      bm.setColorAt(k, col.set(n % 2 ? T.bush[0] : T.bush[1]));
      k++;
    }
  });
  bm.castShadow = true;
  scene.add(bm, bo);
  if (MAP_THEME === 'cave') { decorateCave(crystals, rnd0()); return { bushMat: bm.material, bushOutline: bo }; }
  // деревья вокруг арены
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 1.2, 8), crownGeo = new THREE.IcosahedronGeometry(1, 1);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 70; n++) {
    const x = rnd() * 60 - 17.5, z = rnd() * 60 - 17.5;
    if (x > -1.5 && x < MAP_W + 1.5 && z > -1.5 && z < MAP_H + 1.5) continue;
    const tree = new THREE.Group();
    const tr = withOutline(new THREE.Mesh(trunkGeo, toon(0x8a5a35)), 0.05); tr.position.y = 0.6;
    const cr = withOutline(new THREE.Mesh(crownGeo, toon(n % 3 ? 0x34b553 : 0x52c96b)), 0.06); cr.position.y = 1.7;
    const sc = 0.8 + rnd() * 0.6;
    tree.add(tr, cr); tree.scale.setScalar(sc); tree.position.set(x, -0.6, z);
    scene.add(tree);
  }
  return { bushMat: bm.material, bushOutline: bo };
}
let arena = null;

// ---------- ящики, черепки и банки ----------
const boxMeshes = new Map(); // ключ клетки -> { g, i, j, ch, hp, max, shake, label }
function buildBoxes() {
  buildSkulls();
  const cave = MAP_THEME === 'cave';
  const wood = toon(cave ? 0x9a7b5c : 0xc98a4b), plank = toon(cave ? 0x7a5c42 : 0xa86a34), band = toon(0x5d6b80);
  const jarGlass = toon(0x7fffd4, { emissive: 0x2fe0a0, emissiveIntensity: 0.7 });
  for (const m of markers('x')) {
    const i = Math.floor(m.x), j = Math.floor(m.z);
    const g = new THREE.Group();
    const body = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.88, 0.92), wood), 0.04);
    body.position.y = 0.44; body.castShadow = true; body.receiveShadow = true; g.add(body);
    for (const y of [0.18, 0.7]) { // металлические обручи
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 0.96), band); b.position.y = y; g.add(b);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // угловые стойки
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), plank); post.position.set(sx * 0.44, 0.45, sz * 0.44); g.add(post);
    }
    // светящаяся банка на крышке: видно, что внутри
    const jar = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 14), jarGlass), 0.03);
    jar.position.y = 1.01; g.add(jar);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 14), band); lid.position.y = 1.17; g.add(lid);
    g.position.set(i + 0.5, 0, j + 0.5);
    scene.add(g);
    boxMeshes.set(boxKey(i, j), { g, i, j, ch: 'x', hp: BREAKABLE.x.hp, max: BREAKABLE.x.hp, shake: 0, label: null });
  }
}
// Черепки: горка мультяшных черепов на каменной плите. Ломаются пулями, банки в них нет.
function buildSkulls() {
  const cave = MAP_THEME === 'cave';
  const bone = toon(0xf3ead2), boneDark = toon(0xd9cba6), hole = toon(0x2a2140);
  const stone = toon(cave ? 0x5b5470 : 0x7d7a8c);
  const craniumGeo = new THREE.SphereGeometry(0.3, 18, 14), jawGeo = new THREE.BoxGeometry(0.34, 0.14, 0.26);
  const eyeGeo = new THREE.SphereGeometry(0.1, 12, 10), noseGeo = new THREE.ConeGeometry(0.045, 0.09, 3), toothGeo = new THREE.BoxGeometry(0.05, 0.06, 0.03);
  function skull(scale, x, y, z, rotY, tilt) {
    const s = new THREE.Group();
    const c = withOutline(new THREE.Mesh(craniumGeo, bone), 0.03); c.scale.set(1, 0.92, 1); c.castShadow = true; s.add(c);
    const jaw = withOutline(new THREE.Mesh(jawGeo, boneDark), 0.025); jaw.position.set(0, -0.24, 0.08); s.add(jaw);
    for (const sx of [-1, 1]) { // глазницы
      const e = new THREE.Mesh(eyeGeo, hole); e.scale.set(1, 1.15, 0.6); e.position.set(sx * 0.12, -0.01, 0.255); s.add(e);
    }
    const nose = new THREE.Mesh(noseGeo, hole); nose.rotation.x = Math.PI; nose.position.set(0, -0.12, 0.29); s.add(nose);
    for (let n = -1.5; n <= 1.5; n++) { const t = new THREE.Mesh(toothGeo, bone); t.position.set(n * 0.065, -0.2, 0.215); s.add(t); }
    s.scale.setScalar(scale); s.position.set(x, y, z); s.rotation.set(tilt, rotY, 0);
    return s;
  }
  for (const m of markers('k')) {
    const i = Math.floor(m.x), j = Math.floor(m.z);
    const g = new THREE.Group();
    const base = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.22, 8), stone), 0.04);
    base.position.y = 0.11; base.receiveShadow = true; g.add(base);
    const r = ((i * 7 + j * 13) % 10) / 10; // у каждой горки свой поворот
    g.add(skull(0.85, -0.2, 0.42, -0.14, 0.5, -0.25), skull(0.85, 0.22, 0.42, -0.1, -0.45, -0.25), skull(0.8, 0.02, 0.42, 0.22, Math.PI * 0.1, -0.3));
    g.add(skull(1.15, 0, 0.86, 0.02, 0, -0.45)); // лицом чуть вверх, к камере // большой сверху
    g.rotation.y = (r - 0.5) * 0.6;
    g.position.set(i + 0.5, 0, j + 0.5);
    scene.add(g);
    boxMeshes.set(boxKey(i, j), { g, i, j, ch: 'k', hp: BREAKABLE.k.hp, max: BREAKABLE.k.hp, shake: 0, label: null });
  }
}
const cubeMeshes = new Map(); // id банки -> меш
const cubeGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.3, 14);
function makeCube() {
  const g = new THREE.Group();
  const jar = withOutline(new THREE.Mesh(cubeGeo, toon(0x7fffd4, { emissive: 0x2fe0a0, emissiveIntensity: 0.8 })), 0.03);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 14), toon(0x5d6b80)); lid.position.y = 0.18;
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.4, 20), new THREE.MeshBasicMaterial({ color: 0x2fe0a0, transparent: true, opacity: 0.35, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.45;
  g.add(jar, lid, glow);
  g.scale.setScalar(1.4);
  scene.add(g);
  return g;
}
// проломленные кулаком Доминика стены и бочки (bw — ключи клеток)
const wallInst = new Map(), barrelObj = new Map(), wallsDown = new Set();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
function syncWalls(m) {
  const now = new Set(m.bw || []);
  for (const k of new Set([...now, ...wallsDown])) {
    const down = now.has(k);
    if (down === wallsDown.has(k)) continue;
    if (down) wallsDown.add(k); else wallsDown.delete(k);
    setBoxBroken(k, down);
    const w = wallInst.get(k);
    if (w) { wallInst.meshes.forEach((mesh, n) => { mesh.setMatrixAt(w.k, down ? ZERO : w.mats[n]); mesh.instanceMatrix.needsUpdate = true; }); }
    const b = barrelObj.get(k); if (b) b.visible = !down;
  }
}
function syncBoxes(m) {
  syncWalls(m);
  const hpOf = new Map(m.bx || []);
  for (const [k, b] of boxMeshes) {
    const hp = hpOf.get(k) ?? b.max;
    b.hp = hp;
    setBoxBroken(k, hp <= 0); // в онлайне так клиент узнаёт, что ящика больше нет и сквозь клетку можно идти
    b.g.visible = hp > 0;
  }
  const seen = new Set();
  for (const [id, x, z] of m.cu || []) {
    seen.add(id);
    if (!cubeMeshes.has(id)) { const c = makeCube(); c.position.set(x, 0.55, z); c.userData.x = x; c.userData.z = z; cubeMeshes.set(id, c); }
  }
  for (const [id, c] of cubeMeshes) if (!seen.has(id)) { scene.remove(c); cubeMeshes.delete(id); }
}
function updateBoxesAndCubes(now, dt) {
  for (const b of boxMeshes.values()) {
    if (b.shake > 0) { b.shake = Math.max(0, b.shake - dt); const k = b.shake * 0.5; b.g.position.x = b.i + 0.5 + Math.sin(now / 20) * k * 0.3; b.g.rotation.z = Math.sin(now / 25) * k * 0.4; }
    else { b.g.position.x = b.i + 0.5; b.g.rotation.z = 0; }
    // полоска здоровья над побитым ящиком
    const show = b.hp > 0 && b.hp < b.max;
    if (show && !b.label) { b.label = document.createElement('div'); b.label.className = 'tag boxtag'; b.label.innerHTML = '<div class="bar"><i></i><span class="hpn"></span></div>'; labels.append(b.label); }
    if (b.label) {
      const [sx, sy, front] = toScreen(b.i + 0.5, 1.4, b.j + 0.5);
      b.label.style.display = show && front ? '' : 'none';
      if (show) {
        b.label.style.left = sx + 'px'; b.label.style.top = sy + 'px';
        b.label.querySelector('i').style.width = (100 * b.hp) / b.max + '%';
        b.label.querySelector('.hpn').textContent = b.hp.toLocaleString('ru-RU');
      }
    }
  }
  for (const c of cubeMeshes.values()) { c.rotation.y = now / 500; c.position.y = 0.55 + Math.sin(now / 300 + c.userData.x) * 0.08; }
}
function boxAtXZ(x, z) { return boxMeshes.get(boxKey(Math.floor(x), Math.floor(z))); }
function rnd0() { let seed = 11; return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

// Пещера: кристаллы, сталагмиты вокруг, метки дальности у манекенов.
function decorateCave(crystals, rnd) {
  const cg = new THREE.ConeGeometry(0.18, 0.9, 6);
  const cm = toon(0xb57bff, { emissive: 0x7a3cff, emissiveIntensity: 0.6 });
  for (const [i, j] of crystals) {
    const g = new THREE.Group();
    for (let n = 0; n < 4; n++) {
      const c = withOutline(new THREE.Mesh(cg, cm), 0.04);
      const s = 0.7 + rnd() * 0.6;
      c.scale.set(s, s * (0.8 + rnd() * 0.6), s);
      c.position.set((rnd() - 0.5) * 0.5, 0.4 * s, (rnd() - 0.5) * 0.5);
      c.rotation.set((rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6);
      g.add(c);
    }
    g.position.set(i + 0.5, 0, j + 0.5);
    const light = new THREE.PointLight(0xa06bff, 6, 5, 1.6); light.position.y = 0.9; g.add(light);
    scene.add(g);
  }
  const sg = new THREE.ConeGeometry(0.6, 2.4, 7);
  for (let n = 0; n < 90; n++) {
    const x = rnd() * 64 - 20, z = rnd() * 56 - 20;
    if (x > -1.2 && x < MAP_W + 1.2 && z > -1.2 && z < MAP_H + 1.2) continue;
    const st = withOutline(new THREE.Mesh(sg, toon(n % 3 ? 0x5a4d68 : 0x6e6080)), 0.06);
    const s = 0.6 + rnd() * 1.1; st.scale.set(s, s * (0.7 + rnd()), s); st.position.set(x, -0.6 + 1.2 * st.scale.y, z);
    scene.add(st);
  }
  // метки дальности: сколько клеток от точки старта
  const start = markers('P')[0];
  if (!start) return;
  for (const d of markers('D')) {
    const dist = Math.round(Math.hypot(d.x - start.x, d.z - start.z));
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgba(27,21,48,.7)'; g.beginPath(); g.roundRect(4, 4, 120, 56, 18); g.fill();
    g.font = '900 38px Rubik, Arial, sans-serif'; g.fillStyle = '#ffd23f'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(dist + ' кл', 64, 34);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    plate.rotation.x = -Math.PI / 2; plate.position.set(d.x, 0.02, d.z + 1.1);
    scene.add(plate);
  }
}

// ---------- прицел ----------
const aimFan = new THREE.Mesh(new THREE.CircleGeometry(1, 24, 0, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
aimFan.renderOrder = 5;
aimFan.rotation.x = Math.PI / 2;
aimFan.position.y = 0.03;
const aimPivot = new THREE.Group();
aimPivot.add(aimFan);
scene.add(aimPivot);
aimPivot.visible = false;
function setAimShape(def) {
  const a = def.attack, spread = THREE.MathUtils.degToRad(a.spreadDeg + 6);
  aimFan.geometry.dispose();
  aimFan.geometry = new THREE.CircleGeometry(a.range, 24, Math.PI / 2 - spread / 2, spread);
}
// куда упадёт «Свеча»: центр и край
function makeLobMark(rc, re, color, op) {
  const g = new THREE.Group();
  const edge = new THREE.Mesh(new THREE.RingGeometry(re - 0.08, re, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false }));
  const fill = new THREE.Mesh(new THREE.CircleGeometry(re, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op * 0.25, depthWrite: false }));
  const core = new THREE.Mesh(new THREE.CircleGeometry(rc, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op * 0.55, depthWrite: false }));
  for (const m of [edge, fill, core]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 4; g.add(m); }
  fill.position.y = 0.01; core.position.y = 0.015; edge.position.y = 0.02;
  g.position.y = 0.03;
  return g;
}
let lobPreview = null, lobArc = null;
// белая дуга от бойца до точки падения «Свечи» (как полёт мяча, но сверху)
function updateLobArc(x0, z0, x1, z1, H, op) {
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const k = i / 24;
    pts.push(new THREE.Vector3(x0 + (x1 - x0) * k, 0.7 + 4 * H * k * (1 - k) * 0.9 - 0.6 * k, z0 + (z1 - z0) * k));
  }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.05, 5, false);
  if (!lobArc) {
    lobArc = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
    lobArc.renderOrder = 6;
    scene.add(lobArc);
  } else { lobArc.geometry.dispose(); lobArc.geometry = geo; }
  lobArc.material.opacity = op;
  lobArc.visible = true;
}
const meRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), new THREE.MeshBasicMaterial({ color: 0x5be36b, transparent: true, opacity: 0.85, depthWrite: false }));
meRing.rotation.x = -Math.PI / 2; meRing.position.y = 0.02;
scene.add(meRing);

// ---------- игроки ----------
const labels = $('labels');
const ents = new Map(); // id -> сущность
let myId = null, myLife = 0, me = { x: 0, z: 0, aim: 0 };

function makeEnt(st) {
  const def = FIGHTERS[st.f] || FIGHTERS[DEFAULT_FIGHTER];
  const e = { id: st.id, def, group: new THREE.Group(), model: null, x: st.x, z: st.z, aim: st.a, lastX: st.x, lastZ: st.z, st };
  scene.add(e.group);
  buildFighter(def).then((m) => { e.model = m; m.root.scale.setScalar(1.2); e.group.add(m.root); });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.25, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.015;
  e.group.add(shadow);
  e.tag = document.createElement('div');
  e.tag.className = 'tag' + (st.id === myId ? ' me' : '');
  e.tag.innerHTML = `<div class="pw" hidden></div><div class="nmrow"><span class="nm"></span><span class="rb"></span></div><div class="cb" hidden></div><div class="bar"><i></i><span class="hpn"></span></div>`;
  labels.append(e.tag);
  return e;
}
function removeEnt(id) {
  const e = ents.get(id);
  if (!e) return;
  scene.remove(e.group); e.tag.remove(); ents.delete(id);
}

// ---------- снаряды и эффекты ----------
const projs = new Map();
const projGeo = new THREE.SphereGeometry(1, 12, 8);
function addProj(ev) {
  let m;
  if (ev.v === 'ball') {
    m = new THREE.Mesh(projGeo, new THREE.MeshToonMaterial({ map: footballTexture(), gradientMap: toon(0).gradientMap }));
    m.scale.setScalar(ev.r * 1.3 * (1 + (ev.pw ?? 0) * 1.6)); // заряженный удар — мяч крупнее
    withOutline(m, 0.12);
  } else if (ev.v === 'fist') { // летящий кулак Доминика: чем сильнее заряд, тем больше и ярче
    const sd = ents.get(ev.o)?.def, k = ev.ck ?? 0;
    m = new THREE.Group();
    const fist = new THREE.Mesh(projGeo, toon(sd?.colors?.skin ?? 0xf6d2b8));
    fist.scale.set(1, 0.85, 1.1); withOutline(fist, 0.12); m.add(fist);
    for (const sx of [-0.45, -0.15, 0.15, 0.45]) { // костяшки
      const kn = new THREE.Mesh(projGeo, toon(sd?.colors?.skin ?? 0xf6d2b8)); kn.scale.setScalar(0.3); kn.position.set(sx, 0.35, 0.8); m.add(kn);
    }
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.7, 14), toon(sd?.look?.sleevesLong ?? 0x1c1c22));
    cuff.rotation.x = Math.PI / 2; cuff.position.z = -0.9; withOutline(cuff, 0.1); m.add(cuff);
    if (k > 0.3) fist.children[0].material = toon(0xffb020, { emissive: 0xffb020, emissiveIntensity: 0.3 + k * 0.6, side: THREE.BackSide });
    m.scale.setScalar(ev.r * (1.1 + k * 0.7));
  } else {
    m = new THREE.Mesh(projGeo, toon(ev.c ?? 0xffe14d, { emissive: ev.c ?? 0xffe14d, emissiveIntensity: 0.5 }));
    m.scale.setScalar(0.17);
    withOutline(m, 0.5);
  }
  m.position.set(ev.x, 0.7, ev.z);
  scene.add(m);
  if (ev.h) m.children[0].material = toon(ev.c ?? 0x7fd8ff, { emissive: ev.c ?? 0x7fd8ff, emissiveIntensity: 0.4, side: THREE.BackSide }); // светящаяся обводка у «Крученого»
  projs.set(ev.id, { m, x: ev.x, z: ev.z, dx: ev.dx, dz: ev.dz, s: ev.s, mx: ev.mx, ac: ev.ac, left: ev.l, spin: ev.v === 'ball', home: !!ev.h, c: ev.c, face: ev.v === 'fist', ck: ev.ck ?? 0 });
  const shooter = ents.get(ev.o);
  shooter?.model?.recoil();
}

// Круги заряда Доминика под врагами (видит только сам Доминик): текущий круг заполняется поверх
// предыдущего полного, у каждого круга свой случайный цвет; заполнился — «тук», и начинается следующий.
const chargeRings = new Map();
const RING_COLORS = [0xff4d5e, 0xffd23f, 0x5be36b, 0x3fa9f5, 0xb06bff, 0xff8fb0, 0x7fd8ff, 0xffb020, 0xffffff];
function ringColor(id, n) {
  if (n < 0) return 0x1b1530;
  const h = (k) => ((id * 7919 + k * 104729) >>> 0) % RING_COLORS.length;
  let c = h(n);
  if (n > 0 && c === h(n - 1)) c = (c + 1) % RING_COLORS.length; // соседние круги разного цвета
  return RING_COLORS[c];
}
function ringMesh(color, op) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.88, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 6;
  return m;
}
function updateChargeRings(mine, dt) {
  const list = mine?.st?.al && mine.st.cg ? mine.st.cg : [];
  const seen = new Set();
  for (const [id, v] of list) {
    const e = ents.get(id);
    if (!e || !e.group.visible) continue;
    seen.add(id);
    let r = chargeRings.get(id);
    if (!r) {
      r = { g: new THREE.Group(), bg: ringMesh(0x1b1530, 0.45), fill: ringMesh(0xffffff, 0.95), lvl: -1, frac: -1, pop: 0, shown: v };
      r.g.add(r.bg, r.fill); scene.add(r.g); chargeRings.set(id, r);
    }
    r.shown += (v - r.shown) * Math.min(1, dt * 12); // плавно между снимками
    const lvl = Math.floor(r.shown), frac = r.shown - lvl;
    if (lvl !== r.lvl) {
      if (lvl > r.lvl && r.lvl >= 0) { r.pop = 1; sfx.tick?.(); } // круг заполнился — «тук»
      r.lvl = lvl;
      r.bg.material.color.setHex(ringColor(id, lvl - 1)); r.bg.material.opacity = lvl > 0 ? 0.95 : 0.45;
      r.fill.material.color.setHex(ringColor(id, lvl));
    }
    if (Math.abs(frac - r.frac) > 0.004) {
      r.frac = frac; r.fill.geometry.dispose();
      r.fill.geometry = new THREE.RingGeometry(0.6, 0.88, 40, 1, Math.PI / 2, -Math.PI * 2 * Math.max(0.001, frac));
    }
    r.pop = Math.max(0, r.pop - dt * 5);
    r.g.scale.setScalar(1 + r.pop * 0.3);
    r.g.position.set(e.x, 0.05, e.z);
  }
  for (const [id, r] of chargeRings) if (!seen.has(id)) { scene.remove(r.g); r.bg.geometry.dispose(); r.fill.geometry.dispose(); chargeRings.delete(id); }
}

function endProj(ev) {
  const p = projs.get(ev.id);
  if (p) { scene.remove(p.m); projs.delete(ev.id); }
  burst(ev.x, ev.z, ev.w === 2 ? 0xffffff : 0xffe14d, ev.w === 0 ? 3 : 7);
}
// «Свеча»: мяч летит по дуге, на земле видно место падения
const lobs = new Map();
function addLob(ev) {
  const m = new THREE.Mesh(projGeo, new THREE.MeshToonMaterial({ map: footballTexture(), gradientMap: toon(0).gradientMap }));
  m.scale.setScalar(0.32);
  withOutline(m, 0.12);
  scene.add(m);
  const mark = makeLobMark(ev.rc, ev.re, ev.o === myId ? 0xffd23f : 0xff4d5e, 0.7);
  mark.position.set(ev.x, 0.03, ev.z);
  scene.add(mark);
  const sh = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.3, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.04;
  scene.add(sh);
  lobs.set(ev.id, { m, mark, sh, ev, t: 0 });
  ents.get(ev.o)?.model?.recoil();
}
function endLob(ev) {
  const l = lobs.get(ev.id);
  if (l) { scene.remove(l.m, l.mark, l.sh); lobs.delete(ev.id); }
  burst(ev.x, ev.z, 0xffffff, 14);
  burst(ev.x, ev.z, 0xffd23f, 8);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(ev.x, 0.06, ev.z);
  scene.add(ring);
  shocks.push({ m: ring, life: 0.35, r: ev.re });
  if (Math.hypot(ev.x - me.x, ev.z - me.z) < 14) sfx.thud();
}
const shocks = [];
const parts = [];
const partGeo = new THREE.SphereGeometry(0.07, 6, 4);
function burst(x, z, color, n) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(partGeo, toon(color));
    m.position.set(x, 0.7, z);
    scene.add(m);
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 3;
    parts.push({ m, vx: Math.cos(a) * s, vy: 2 + Math.random() * 3, vz: Math.sin(a) * s, life: 0.4 });
  }
}
function makeChargeMark(color = 0x7fd8ff, def = null) {
  const g = new THREE.Group();
  const ball = new THREE.Mesh(projGeo, def?.look?.weapon === 'fist' ? toon(def.colors.skin) // у Доминика над головой кулак, а не мяч
    : new THREE.MeshToonMaterial({ map: footballTexture(), gradientMap: toon(0).gradientMap }));
  ball.scale.setScalar(0.3);
  withOutline(ball, 0.1);
  const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.045, 6, 24, Math.PI * 1.5), toon(color, { emissive: color, emissiveIntensity: 0.7 }));
  swirl.rotation.x = -Math.PI / 2;
  const swirlHolder = new THREE.Group(); swirlHolder.add(swirl);
  g.add(ball, swirlHolder);
  return g;
}
function spark(x, z, color) {
  const m = new THREE.Mesh(partGeo, toon(color, { emissive: color, emissiveIntensity: 0.8 }));
  m.scale.setScalar(1.6);
  m.position.set(x + (Math.random() - 0.5) * 0.2, 0.7 + (Math.random() - 0.5) * 0.2, z + (Math.random() - 0.5) * 0.2);
  scene.add(m);
  parts.push({ m, vx: 0, vy: 0.5, vz: 0, life: 0.4 });
}
const v3 = new THREE.Vector3();
function toScreen(x, y, z) {
  v3.set(x, y, z).project(camera);
  return [(v3.x * 0.5 + 0.5) * innerWidth, (-v3.y * 0.5 + 0.5) * innerHeight, v3.z < 1];
}
function popText(x, z, text) {
  const [sx, sy] = toScreen(x, 1.6, z);
  const d = document.createElement('div');
  d.className = 'pop'; d.textContent = text;
  d.style.left = sx + 'px'; d.style.top = sy + 'px';
  labels.append(d);
  setTimeout(() => d.remove(), 800);
}
function feed(html) {
  const d = document.createElement('div');
  d.innerHTML = html;
  $('feed').prepend(d);
  setTimeout(() => d.remove(), 4000);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- ввод ----------
const keys = new Set();
let mouseDown = false, mouseX = innerWidth / 2, mouseY = innerHeight / 2, usedMouse = false;
// гаджет (один, купленный в меню): Q заряжает следующую обычную атаку
let gadgetQueue = null, lobAiming = false, gadgetReady = [];
const gadgetBtns = [];
function gadgetDefs() { return FIGHTERS[chosen]?.gadgets || []; }
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);
  if (e.code !== 'KeyQ' || e.repeat || !start.done || myGadget == null) return;
  const i = myGadget, g = gadgetDefs()[i];
  gadgetQueue = i; // оба гаджета заряжают следующую обычную атаку
});
addEventListener('keyup', (e) => keys.delete(e.code));
function setupGadgets(def) {
  const box = $('gadgets');
  box.innerHTML = '';
  gadgetBtns.length = 0;
  (def.gadgets || []).forEach((g, i) => {
    if (i !== myGadget) return;
    const b = document.createElement('button');
    b.className = 'gadget';
    b.title = g.desc;
    b.innerHTML = `<span class="gi">${g.icon || '★'}</span><span class="gn">${esc(g.name)}</span><span class="gk">Q</span><span class="gcd"></span>`;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); gadgetQueue = i; });
    box.append(b);
    gadgetBtns[i] = b;
  });
  box.hidden = myGadget == null;
}
// кнопка ульты: пока только кнопка, сама ульта ещё не сделана (E на клавиатуре)
const ultBtn = document.createElement('button');
ultBtn.id = 'ult';
ultBtn.setAttribute('aria-label', 'Ульта');
ultBtn.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2l4.6 10.4L36 9.6l-5.4 10.4L38 28l-11.6.6L20 38l-6.4-9.4L2 28l7.4-8L4 9.6l11.4 2.8z"/></svg><span class="un">УЛЬТА</span><span class="gk">E</span>';
$('hud').append(ultBtn);
function pressUlt() { ultBtn.classList.remove('hit'); void ultBtn.offsetWidth; ultBtn.classList.add('hit'); /* TODO: ульта */ }
ultBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); pressUlt(); });
addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && start.done && e.target.tagName !== 'INPUT') pressUlt(); });
addEventListener('blur', () => { keys.clear(); mouseDown = false; });
let tapShot = false; // быстрый клик не теряется, даже если кадр долгий
canvas.addEventListener('mousedown', (e) => { if (e.button === 0) { mouseDown = true; tapShot = true; } sfx.unlock(); });
addEventListener('mouseup', (e) => { if (e.button === 0) mouseDown = false; });
addEventListener('mousemove', (e) => { if (e.target.closest?.('#gadgets, #ult')) return; mouseX = e.clientX; mouseY = e.clientY; usedMouse = true; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// ---------- сенсорное управление (телефон) ----------
let aimLock = 0; // после выстрела со стика ходьба недолго не крутит прицел
function aimRange() {
  const mine = myId && ents.get(myId);
  const lg = mine?.st.ch === 2 && myGadget != null && gadgetDefs()[myGadget];
  return lg ? lg.range : (FIGHTERS[chosen]?.attack?.range ?? 8);
}
const touch = setupTouch(canvas, {
  container: $('hud'),
  onStart: () => { usedMouse = false; sfx.unlock(); },
  onFire: (dir) => {
    if (!start.done || matchOver || placing || routing) return;
    if (dir) { me.aim = Math.atan2(dir.x, dir.z); me.aimDist = dir.mag * aimRange(); }
    else { // тап без прицеливания: стреляем в ближайшего видимого врага
      let best = null, bd = aimRange() * 1.3;
      for (const e of ents.values()) {
        if (e.id === myId || !e.st?.al || !e.group.visible) continue;
        const d = Math.hypot(e.x - me.x, e.z - me.z);
        if (d < bd) { bd = d; best = e; }
      }
      if (best) { me.aim = Math.atan2(best.x - me.x, best.z - me.z); me.aimDist = bd; }
      else me.aimDist = null;
    }
    tapShot = true; aimLock = 0.25;
  },
});
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.7), hit = new THREE.Vector3();

// ---------- сеть ----------
let ws, snaps = [], latest = null, gameMode = 'bots';
let driftT = 0; // сколько секунд мы заметно расходимся с сервером
let localGame = null, localTimer = null, matchOver = false, noclip = false; // для режима разраба
let rules = null, matchStart = 0; // правила своего режима (см. RULES в dev.js) или null
// Матч прямо в браузере: та же логика, что на сервере, плюс боты.
function localSocket(onmsg, mode) {
  const game = createGame();
  localGame = game;
  // правила своего режима: свойства бойцов (hpX, dmgX, speedX, reloadX, noRegen, respawnTime) понимает shared/game.js
  const R = rules, common = R ? { speedX: R.speed, reloadX: R.reload, noRegen: !R.regen, ...(R.respawn ? {} : { respawnTime: 1e9 }) } : {};
  const me = game.connect((s) => onmsg({ data: s }), { extra: R ? { ...common, hpX: R.myHp, dmgX: R.myDamage } : {} });
  if (mode === 'training') {
    addDummies(game);
    localTimer = setInterval(() => { if (frozen && latest) return; game.tick((ps, dt) => { runBots(ps, dt); runDummies(ps, dt); }); }, TICK * 1000); // боты могут появиться из режима разраба; frozen — заставка перед боем
    return { readyState: 1, send: (s) => me.message(JSON.parse(s)) };
  }
  const ids = PLAYABLE.filter((id) => !FIGHTERS[id].placeholder); // боты только из настоящих бойцов
  const sp = ko ? teamSpawns() : null, seat = [0, 0]; // «Нокаут»: у каждой команды свои места появления
  const sit = (p, team) => { p.team = team; p.fixed = sp[team][seat[team]++] || null; };
  if (ko) sit(me.player, 0);
  for (let i = 0; i < (R ? R.bots : 4); i++) {
    const f = ids[i % ids.length], n = R && !R.gadgets ? 0 : (FIGHTERS[f].gadgets || []).filter((g) => !g.locked).length; // закрытые гаджеты (в конце списка) боты не берут
    const b = game.connect(null, { bot: true, extra: R ? { ...common, hpX: R.botHp, dmgX: R.botDamage } : {} });
    if (ko) sit(b.player, i < KNOCKOUT.team - 1 ? 0 : 1); // первые двое — твои союзники
    b.message({ t: 'join', name: botName(i), fighter: f, gadget: n ? Math.floor(Math.random() * n) : undefined });
  }
  addRobots(game); // роботы, если они нарисованы на карте
  localTimer = setInterval(() => { if (frozen && latest) return; game.tick((ps, dt) => { runBots(ps, dt); runDummies(ps, dt); }); }, TICK * 1000);
  return { readyState: 1, send: (s) => me.message(JSON.parse(s)) };
}

let myGadget = null; // индекс взятого в бой гаджета или null
const SHOWDOWN = { bots: 9, respawn: false }; // правила «Столкновения»
// «Нокаут»: 3 на 3, выбитый ждёт следующего раунда, до двух побед в раундах
const KNOCKOUT = { bots: 5, respawn: false, team: 3, wins: 2 };
let ko = null; // { score: [наши, их], round, busy } пока идёт «Нокаут»
// места появления делим на две стороны карты (по той оси, где стороны дальше друг от друга)
function teamSpawns() {
  const pts = spawnPoints(), half = Math.ceil(pts.length / 2);
  let best = null;
  for (const ax of ['z', 'x']) {
    const s = [...pts].sort((a, b) => b[ax] - a[ax]); // наша сторона — ближе к камере (снизу) или справа
    const m = (arr) => arr.reduce((t, p) => t + p[ax], 0) / (arr.length || 1);
    const gap = m(s.slice(0, half)) - m(s.slice(half));
    if (!best || gap > best.gap + 0.5) best = { gap, t: [s.slice(0, half), s.slice(half)] };
  }
  return best.t;
}
function start({ name, fighter, mode, gadget }) {
  if (start.done) return; start.done = true;
  chosen = fighter;
  const own = findDevMode(mode); // свой режим из режима разраба
  const showdown = mode === 'showdown'; // «Столкновение»: выбывание на Карте Ивана
  const knockout = mode === 'knockout';
  ko = knockout ? { score: [0, 0], round: 1, busy: false } : null;
  rules = own ? normalizeRules(own.rules) : showdown ? normalizeRules(SHOWDOWN) : knockout ? normalizeRules(KNOCKOUT) : null;
  myGadget = FIGHTERS[fighter].gadgets?.[gadget] && rules?.gadgets !== false ? gadget : null;
  sfx.unlock();
  $('lobby').hidden = true;
  $('hud').hidden = false;
  setAimShape(FIGHTERS[chosen]);
  setupGadgets(FIGHTERS[chosen]);
  gameMode = mode;
  // свой режим из режима разраба: бой с ботами на случайной карте режима
  const devMap = own ? pickDevMap(mode) : null;
  if (own || showdown || knockout) { mode = 'bots'; gameMode = mode; matchStart = performance.now(); }
  if (devMap) registerMap('dev', devMap.rows, devMap.theme);
  const koMaps = ['knockout', 'knockout2'].filter((k) => MAPS[k]); // карты Ивана для «Нокаута», каждый бой — случайная
  let koPick = null; try { koPick = JSON.parse(localStorage.getItem('bd_komap')); } catch {} // карта, выбранная в меню режимов
  const koMap = !knockout || !koMaps.length ? null : koMaps.includes(koPick) ? koPick : koMaps[Math.floor(Math.random() * koMaps.length)];
  mapTitle = mode === 'training' ? 'Тренировочная пещера' : devMap ? devMap.name : showdown ? 'Карта Ивана' : koMap ? MAPS[koMap].title || 'Карта Ивана' : 'Арена';
  setMap(mode === 'training' ? 'cave' : devMap ? 'dev' : showdown ? 'ivan60' : koMap || 'arena');
  if (knockout) koHud();
  arena = buildArena();
  arena.bushMat.transparent = true;
  buildBoxes();
  if (mode === 'training') { $('score').hidden = true; $('banner').hidden = false; }
  if (mode === 'bots' || mode === 'training') {
    ws = localSocket((ev) => onMsg(JSON.parse(ev.data)), mode);
    ws.send(JSON.stringify({ t: 'join', name, fighter: chosen, gadget: myGadget, rl: profile.role }));
    return;
  }
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, fighter: chosen, gadget: myGadget, token: authToken() }));
  ws.onmessage = (ev) => onMsg(JSON.parse(ev.data));
  ws.onclose = () => { $('conn').hidden = false; setTimeout(() => location.reload(), 3000); };
}

function onMsg(m) {
  if (m.t === 'welcome') { myId = m.id; return; }
  if (m.t !== 's') return;
  latest = m;
  if (rules && localGame && !matchOver) checkRules(m);
  // «Выйти» только когда ты один: с ботами и в пещере всегда, онлайн — если других игроков нет
  $('exit').hidden = matchOver || (gameMode === 'online' && m.p.length > 1);
  snaps.push({ rt: performance.now(), p: new Map(m.p.map((p) => [p.id, p])) });
  if (snaps.length > 30) snaps.shift();
  const seen = new Set();
  for (const p of m.p) {
    seen.add(p.id);
    if (!ents.has(p.id)) ents.set(p.id, makeEnt(p));
    const e = ents.get(p.id);
    e.st = p;
    if (p.id === myId && p.l !== myLife) { myLife = p.l; me.x = p.x; me.z = p.z; } // новое появление
  }
  for (const id of [...ents.keys()]) if (!seen.has(id)) removeEnt(id);
  syncBoxes(m);
  const nameOf = (id) => esc(ents.get(id)?.st.n ?? '???');
  for (const ev of m.e) {
    if (ev.e === 'proj') { addProj(ev); if (ev.o === myId) (ev.h ? sfx.gadget : sfx.shoot)(); }
    else if (ev.e === 'lob') { addLob(ev); if (ev.o === myId) sfx.gadget(); }
    else if (ev.e === 'charge') { const c = ents.get(ev.id); if (c) burst(c.x, c.z, 0x7fd8ff, 10); if (ev.id === myId) sfx.gadget(); }
    else if (ev.e === 'land') endLob(ev);
    else if (ev.e === 'bh') { const b = boxAtXZ(ev.x, ev.z); if (b) b.shake = 0.25; popText(ev.x, ev.z, ev.d); }
    else if (ev.e === 'bb' && ev.k === 'k') { burst(ev.x, ev.z, 0xf3ead2, 18); burst(ev.x, ev.z, 0x7d7a8c, 8); if (Math.hypot(ev.x - me.x, ev.z - me.z) < 12) sfx.kill(); }
    else if (ev.e === 'wb') { burst(ev.x, ev.z, ev.k === 'o' ? 0x7a3cc0 : 0xd98a4a, 22); burst(ev.x, ev.z, 0xffb020, 10); if (Math.hypot(ev.x - me.x, ev.z - me.z) < 12) sfx.thud(); } // кулак проломил стену
    else if (ev.e === 'bb') { burst(ev.x, ev.z, 0xc98a4b, 16); burst(ev.x, ev.z, 0x2fe0a0, 8); if (Math.hypot(ev.x - me.x, ev.z - me.z) < 12) sfx.kill(); }
    else if (ev.e === 'cg') { burst(ev.x, ev.z, 0x2fe0a0, 12); if (ev.id === myId) sfx.gadget(); }
    else if (ev.e === 'hit') {
      ents.get(ev.t)?.model?.hurt?.();
      popText(ev.x, ev.z, ev.d);
      if (ev.t === myId) sfx.hurt(); else sfx.hit();
    }
    else if (ev.e === 'bnc') { // мяч отскочил от стены
      const p = projs.get(ev.id);
      if (p) Object.assign(p, ev.k ? { x: ev.x, z: ev.z, dx: ev.dx, dz: ev.dz, s: ev.s, hop: 0 } // «Крученый» отскочил и летит дальше к цели
        : { x: ev.x, z: ev.z, dx: ev.dx, dz: ev.dz, s: ev.s, mx: ev.s, ac: 0, left: ev.l, home: false, hop: 0, hopK: ev.p ?? 1 });
      burst(ev.x, ev.z, 0xffe14d, 5);
      if (Math.hypot(ev.x - me.x, ev.z - me.z) < 12) sfx.hit();
    }
    else if (ev.e === 'ph') {
      endProj(ev);
      if (ev.w === 2) {
        ents.get(ev.t)?.model?.hurt?.();
        popText(ev.x, ev.z, ev.d);
        if (ev.t === myId) sfx.hurt(); else sfx.hit();
      }
    } else if (ev.e === 'kill') {
      feed(`${ev.k ? nameOf(ev.k) : ''} 💥 ${nameOf(ev.v)}`);
      const v = ents.get(ev.v);
      if (v) burst(v.x, v.z, 0xff4d5e, 18);
      if (ev.k === myId) { sfx.kill(); if (ev.v !== myId && gameMode !== 'training' && !ents.get(ev.v)?.def.hidden) profile.reward(chosen); } if (ev.v === myId) { sfx.die(); lastKiller = ev.k; }
    }
  }
  for (const [id, x, z, dx, dz, s] of m.h || []) {
    const p = projs.get(id);
    if (p) Object.assign(p, { x, z, dx, dz, s });
  }
  updateHud(m);
}

function updateHud(m) {
  const sorted = m.p.filter((p) => !FIGHTERS[p.f]?.hidden).sort((a, b) => b.k - a.k || a.d - b.d);
  $('score').innerHTML = sorted.map((p) => `<div class="${p.id === myId ? 'me' : ''}"><span>${esc(p.n)}</span><span>${p.k} / ${p.d}</span></div>`).join('')
    + '<div style="opacity:.6;font-size:11px;margin-top:4px"><span>игрок</span><span>выбил / выбит</span></div>';
  const mine = m.p.find((p) => p.id === myId);
  if (!mine) return;
  const bars = $('ammo').children;
  for (let i = 0; i < bars.length; i++) {
    const f = Math.max(0, Math.min(1, mine.am - i));
    bars[i].style.setProperty('--f', f * 100 + '%');
    bars[i].classList.toggle('full', f >= 1);
  }
  const gs = FIGHTERS[mine.f]?.gadgets || [];
  gs.forEach((g, i) => {
    const b = gadgetBtns[i]; if (!b) return;
    const cd = mine.ch ? 0 : mine.g || 0;
    b.classList.toggle('charged', !!mine.ch);
    b.classList.toggle('ready', cd <= 0 && mine.al);
    b.style.setProperty('--cd', (cd / g.cooldown) * 100 + '%');
    b.querySelector('.gcd').textContent = cd > 0 ? Math.ceil(cd) : '';
  });
  gadgetReady = gs.map(() => !mine.g);
  $('dead').hidden = mine.al || !!outPlace || matchOver;
  $('respawn').textContent = mine.al ? '' : ko ? 'Вернёшься в следующем раунде' : `Возвращение через ${Math.ceil(mine.rt)}…`;
}

// интерполяция чужих бойцов: показываем их чуть в прошлом (100 мс, в онлайне 150)
function sample(id, renderT) {
  for (let i = snaps.length - 1; i > 0; i--) {
    const a = snaps[i - 1], b = snaps[i];
    if (a.rt <= renderT && b.rt >= renderT) {
      const pa = a.p.get(id), pb = b.p.get(id);
      if (!pa || !pb) return pb || pa;
      if (pa.l !== pb.l) return pb;
      const k = (renderT - a.rt) / (b.rt - a.rt || 1);
      let da = pb.a - pa.a; da = Math.atan2(Math.sin(da), Math.cos(da));
      return { x: pa.x + (pb.x - pa.x) * k, z: pa.z + (pb.z - pa.z) * k, a: pa.a + da * k };
    }
  }
  return snaps.at(-1)?.p.get(id);
}

// ---------- режим разраба ----------
const isAiBot = (p) => p.bot && !p.dummy; // боты с интеллектом; роботы и манекены карты не трогаем
let placing = null; // ждём клика, куда поставить манекен
function placeDummy(x, z, hp, god, route, speed = 3) {
  const pos = { x, z };
  const c = localGame.connect(null, { bot: true, extra: { fixed: pos, dummy: true, devDummy: true, maxHp: god ? undefined : hp, god, respawnTime: 3, speedX: speed / FIGHTERS.dummy.speed } }); // speedX — скорость из панели разраба
  c.message({ t: 'join', name: god ? 'Манекен ∞' : 'Манекен', fighter: 'dummy' });
  feed(god ? '🛠 Поставлен неубиваемый манекен' : `🛠 Поставлен манекен, ХП ${hp.toLocaleString('ru-RU')}`);
  if (route) startRoute(c.player, route); // дальше клики ставят точки маршрута
}
function cancelPlace() { placing = null; $('placeHint').hidden = true; }
// клик по арене в режиме «куда нажму»: ставим манекен и не стреляем
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
canvas.addEventListener('mousedown', (e) => {
  if (!placing && !routing) return;
  e.stopImmediatePropagation();
  if (e.button !== 0) { if (routing) endRoute(true); else cancelPlace(); return; }
  ray.setFromCamera({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 }, camera);
  if (!ray.ray.intersectPlane(groundPlane, hit)) return;
  const x = hit.x, z = hit.z, t = tileAt(Math.floor(x), Math.floor(z));
  if (x < 0.5 || z < 0.5 || x > MAP_W - 0.5 || z > MAP_H - 0.5 || t === '#' || t === '~') { feed('🛠 Сюда нельзя: стена или вода'); return; }
  if (routing) { addRoutePoint(x, z); return; }
  const pl = placing;
  if (!e.shiftKey || pl.route) cancelPlace(); // с Shift можно ставить несколько подряд (без маршрута)
  placeDummy(x, z, pl.hp, pl.god, pl.route, pl.speed);
}, true);
// ---------- маршрут манекена: точки кликами, бот ходит по ним ----------
let routing = null; // { player, mode, pts: [{x,z}], marks: [{m, el}] }
const routeHint = document.createElement('div');
routeHint.className = 'placehint routehint';
routeHint.hidden = true;
routeHint.innerHTML = '<span></span><button class="rh-ok">Готово</button><button class="rh-x">Без маршрута</button>';
$('hud').append(routeHint);
const ROUTE_MODE = { loop: 'по кругу', pingpong: 'туда и обратно', random: 'случайно' };
function routeText() { routeHint.querySelector('span').textContent = `Точки маршрута (${ROUTE_MODE[routing.mode]}): нажимай на арену. Поставлено: ${routing.pts.length} · Enter — готово · Esc — без маршрута`; }
function startRoute(player, mode) {
  routing = { player, mode, pts: [], marks: [] };
  routeHint.hidden = false;
  routeText();
}
function addRoutePoint(x, z) {
  routing.pts.push({ x, z });
  const m = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.42, 24), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.04, z); m.renderOrder = 6;
  scene.add(m);
  const el = document.createElement('div');
  el.className = 'routenum';
  el.textContent = routing.pts.length;
  labels.append(el);
  routing.marks.push({ m, el, x, z });
  routeText();
}
function endRoute(apply) {
  if (!routing) return;
  const r = routing;
  routing = null;
  routeHint.hidden = true;
  for (const k of r.marks) { scene.remove(k.m); k.el.remove(); }
  if (apply && r.pts.length) {
    r.player.route = { pts: r.pts, mode: r.mode, i: 0, dir: 1 }; // ходьбу считает runDummies в shared/training.js
    feed(`🛠 Манекен ходит по ${r.pts.length} точкам, ${ROUTE_MODE[r.mode]}`);
  } else feed('🛠 Манекен стоит на месте');
}
routeHint.querySelector('.rh-ok').onclick = () => endRoute(true);
routeHint.querySelector('.rh-x').onclick = () => endRoute(false);
addEventListener('keydown', (e) => {
  if (!routing) return;
  if (e.code === 'Enter') endRoute(true);
  else if (e.code === 'Escape') endRoute(false);
});
function updateRouteMarks() {
  if (!routing) return;
  for (const k of routing.marks) {
    const [sx, sy, front] = toScreen(k.x, 0.2, k.z);
    k.el.style.display = front ? '' : 'none';
    k.el.style.left = sx + 'px'; k.el.style.top = sy + 'px';
  }
}


addEventListener('keydown', (e) => { if (e.code === 'Escape' && placing) cancelPlace(); });
const dev = setupDev({
  inGame: () => !!start.done && !matchOver,
  local: () => !!localGame,
  addCoins(n) { profile.addCoins(n); lobby.refresh(); },
  onModesChange: () => lobby.refresh(),
  // манекен без интеллекта: hp — сколько здоровья, god — неубиваемый, where — 'me' (где стою) или 'click' (куда нажму)
  addBot({ hp, god, where, route, speed }) {
    if (!localGame || matchOver) return false;
    endRoute(true);
    if (where === 'click') { placing = { hp, god, route, speed }; $('placeHint').hidden = false; return true; }
    const p = localGame.players.get(myId);
    if (!p || !p.alive) return false;
    placeDummy(me.x, me.z, hp, god, route, speed);
    return true;
  },
  cancelPlace,
  removeBots() {
    if (!localGame || matchOver) return false;
    const ids = [...localGame.players.values()].filter((p) => isAiBot(p) || p.devDummy).map((p) => p.id);
    ids.forEach((id) => localGame.remove(id));
    feed(ids.length ? `🛠 Удалено ботов: ${ids.length}` : '🛠 Ботов нет');
    return true;
  },
  setNoclip(v) {
    if (!localGame) return;
    noclip = !!v;
    const p = localGame.players.get(myId);
    if (p) p.noclip = noclip;
    feed(noclip ? '🛠 Сквозь стены: вкл' : '🛠 Сквозь стены: выкл');
  },
  getNoclip: () => noclip,
  endMatch,
});
$('devBtn').onclick = () => dev.toggle();
$('devGameBtn').onclick = () => dev.toggle();

// ---------- настройки ----------
const settingsUi = setupSettings({ onRename: () => $('profile').click(), onHelp: () => menu.openHelp() });
const menu = setupMenu([
  { icon: '⚙️', title: 'Настройки', run: () => settingsUi.open() },
  { icon: '👥', title: 'Бойцы', run: () => $('btnFighters').click() },
  { icon: '✏️', title: 'Профиль', run: () => $('profile').click() },
  ...(OFFLINE_ONLY ? [] : [{ icon: '🆔', title: 'Друзья ID', run: () => account.open() }]),
  { icon: '➕', title: 'Позвать друга', run: () => document.querySelector('.invite').click() },
  { icon: '🛠', title: 'Режим разраба', run: () => dev.toggle() },
  { icon: '❓', title: 'Помощь и поддержка', help: true },
]);
$('setGameBtn').onclick = () => settingsUi.open({ canRename: false });
const profileUi = setupProfile({ lobby, profile });
if (!OFFLINE_ONLY) setupAccount({ changed: () => { lobby.refresh(); profileUi.refresh(); } });
// друзья: приглашение принято — оба идут в «Схватку онлайн»
if (!OFFLINE_ONLY) setupFriends({ onPlay: () => { if (start.done) return; profile.mode = 'online'; lobby.refresh(); $('playBig').click(); } });
let curQuality = null;
onSettings((s) => {
  sfx.setVolume(s.sound ? s.volume / 100 : 0);
  setStickSize(s.stickSize / 100);
  setStickAlpha(s.stickAlpha / 100);
  setControlMode(s.controls);
  if (s.quality !== curQuality) {
    curQuality = s.quality;
    const pr = { low: 1, mid: Math.min(devicePixelRatio, 1.5), high: Math.min(devicePixelRatio, 2) }[s.quality] || 1;
    renderer.setPixelRatio(pr);
    sun.castShadow = s.quality !== 'low';
    const ms = s.quality === 'high' ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    resize();
  }
});

// конец матча: останавливаем бой и показываем итоги
// правила своего режима: лимит выбиваний, время, выбывание
function checkRules(m) {
  if (ko) return checkKnockout(m);
  const ps = m.p.filter((p) => !FIGHTERS[p.f]?.hidden), mine = ps.find((p) => p.id === myId);
  if (!mine) return;
  if (rules.killsToWin && ps.some((p) => p.k >= rules.killsToWin)) return endMatch();
  if (rules.timeLimit) {
    const left = Math.max(0, rules.timeLimit - (performance.now() - matchStart) / 1000);
    $('timer').hidden = false;
    $('timer').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    if (left <= 0) return endMatch();
  }
  if (!rules.respawn && ps.length > 1) {
    const aliveN = ps.filter((p) => p.al).length;
    for (const p of ps) if (!p.al && !outAt.has(p.id)) outAt.set(p.id, performance.now()); // порядок выбывания для мест
    // тебя выбили: экран темнеет, твоё место и «Выйти»; бой можно досмотреть
    if (!mine.al && !outPlace) { outPlace = aliveN + 1; showOut(); }
    if (outPlace && aliveN <= 1) return endMatch({ win: false, place: outPlace, aliveFirst: true });
    if (mine.al && aliveN === 1) return endMatch({ win: true, place: 1, aliveFirst: true });
  }
}

// ---------- «Нокаут»: раунды ----------
let koEl = null;
function koHud() {
  koEl ||= Object.assign(document.createElement('div'), { id: 'koScore' });
  document.body.append(koEl);
  koEl.hidden = false;
  koDraw();
}
function koDraw() {
  if (!koEl || !ko) return;
  const dots = (n) => [0, 1].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
  koEl.innerHTML = `<span class="ko-us">${dots(ko.score[0])}</span><span class="ko-r">РАУНД ${ko.round}</span><span class="ko-them">${dots(ko.score[1])}</span>`;
}
function checkKnockout(m) {
  if (ko.busy || frozen) return;
  const ps = m.p.filter((p) => p.tm != null);
  const alive = [0, 1].map((t) => ps.filter((p) => p.tm === t && p.al).length);
  if (alive[0] && alive[1]) return;
  ko.busy = true;
  const w = !alive[0] && !alive[1] ? -1 : alive[0] ? 0 : 1; // -1 — ничья, очко никому
  if (w >= 0) ko.score[w]++;
  koDraw();
  pre.className = 'pm-round ' + (w === 0 ? 'win' : w === 1 ? 'lose' : 'draw');
  pre.innerHTML = `<div class="pm-rt">${w === 0 ? 'РАУНД ВЫИГРАН!' : w === 1 ? 'РАУНД ПРОИГРАН' : 'НИЧЬЯ'}</div><div class="pm-rs">${ko.score[0]} : ${ko.score[1]}</div>`;
  pre.hidden = false;
  if (w === 0) sfx.kill?.();
  setTimeout(async () => {
    if (matchOver || !ko) { pre.hidden = true; return; }
    if (ko.score[0] >= KNOCKOUT.wins || ko.score[1] >= KNOCKOUT.wins) { pre.hidden = true; return endMatch({ win: ko.score[0] >= KNOCKOUT.wins }); }
    // следующий раунд: все возвращаются на свои места, отсчёт 3-2-1
    ko.round++;
    koDraw();
    frozen = true;
    localGame.newRound();
    pre.className = 'pm-count3';
    for (const t of ['РАУНД ' + ko.round, '3', '2', '1', 'БОЙ!']) {
      pre.innerHTML = `<div class="pm-num${t.length > 4 ? ' pm-long' : ''}">${t}</div>`;
      await preWait(t === 'БОЙ!' ? 600 : t.length > 4 ? 1100 : 750);
      if (matchOver) break;
    }
    frozen = false;
    pre.hidden = true;
    ko.busy = false;
  }, 2600);
}
// выбит в «Нокауте»: камера смотрит за живым союзником
function koFocus() {
  const list = [...ents.values()].filter((x) => x.st.al && !x.def.hidden && x.id !== myId);
  return list.find((x) => x.st.tm === 0) || list[0] || null;
}

// ---------- выбывание: смотрим бой дальше ----------
let outPlace = 0, spectId = null, lastKiller = null, resultsOn = false;
const outAt = new Map(); // id -> когда выбыл
function showOut() {
  spectId = lastKiller;
  $('outPlace').textContent = `#${outPlace}`;
  $('out').hidden = false;
  $('dead').hidden = true;
  document.body.classList.add('is-out'); // прячем кнопки боя
  mouseDown = false;
}
// за кем смотрим: тот, кто тебя выбил, а если его выбили — любой живой
function spectFocus() {
  let e = spectId != null && ents.get(spectId);
  if (!e || !e.st.al) {
    e = [...ents.values()].find((x) => x.st.al && !x.def.hidden && x.id !== myId);
    spectId = e?.id ?? null;
  }
  $('outWatch').textContent = e ? `Смотришь за: ${e.st.n}` : '';
  return e || null;
}
// «Выйти» после выбывания: сразу экран итогов с твоим местом
$('outExit').onclick = () => endMatch({ win: false, place: outPlace, aliveFirst: true });

function endMatch(opt = {}) {
  if (!localGame || matchOver) return;
  matchOver = true;
  clearInterval(localTimer);
  mouseDown = false; keys.clear(); touch.reset();
  aimPivot.visible = false;
  const list = (latest?.p || []).filter((p) => !FIGHTERS[p.f]?.hidden).sort((a, b) => (opt.aliveFirst ? b.al - a.al || (outAt.get(b.id) ?? 0) - (outAt.get(a.id) ?? 0) : 0) || b.k - a.k || a.d - b.d);
  if (ko) list.sort((a, b) => (a.tm ?? 9) - (b.tm ?? 9) || b.k - a.k); // «Нокаут»: сначала твоя команда
  const place = opt.place || list.findIndex((p) => p.id === myId) + 1;
  // экран победы или поражения
  const win = opt.win ?? place === 1;
  $('results').classList.toggle('win', win);
  $('results').classList.toggle('lose', !win);
  $('resultsTitle').textContent = ko ? `СЧЁТ: ${ko.score[0]} : ${ko.score[1]}` : place ? `МЕСТО: ${place}` : 'МАТЧ ОКОНЧЕН';
  if (koEl) koEl.hidden = true;
  $('resultsPlace').textContent = win ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ';
  // что заработал за бой: +1 кубок и +10 монет за каждого выбитого (в пещере не считается)
  const myK = list.find((p) => p.id === myId)?.k || 0;
  $('resultsGain').innerHTML = gameMode === 'training' ? '' : `<span class="g-tr">🏆 +${myK}</span><span class="g-co">🪙 +${myK * 10}</span>`;
  $('out').hidden = true;
  if (win) sfx.kill?.();
  document.body.classList.add('is-out'); // кнопки боя больше не нужны
  $('timer').hidden = true;
  $('resultsList').innerHTML = list.map((p, i) => `<div class="${p.id === myId ? 'me' : ''}${ko ? (p.tm === 0 ? ' ally' : ' foe') : ''}"><span>${ko ? (p.tm === 0 ? '🔵 ' : '🔴 ') : i + 1 + '. '}${esc(p.n)}</span><span>${p.k} / ${p.d}</span></div>`).join('')
    + '<div class="rh"><span>игрок</span><span>выбил / выбит</span></div>';
  cancelPlace();
  $('results').hidden = false;
  resultsOn = true; // дальше рисуем подиум с бойцом вместо арены
  document.body.classList.add('res-on');
  lobby.refresh();
  $('exit').hidden = true;
  $('devGameBtn').hidden = true;
}

// ---------- перед боем: поиск игроков → кто в бою и на какой карте → отсчёт 3-2-1 ----------
let frozen = false; // пока идут заставки, бой стоит на месте
const pre = document.createElement('div');
pre.id = 'prematch';
pre.hidden = true;
document.body.append(pre);
const preWait = (ms) => new Promise((r) => setTimeout(r, ms));
let preCancel = false;
// портрет бойца для карточек: рисуем 3D-модель в маленькую картинку (одна на бойца)
const portraits = new Map();
let pRenderer = null;
function fighterPortrait(id) {
  if (portraits.has(id)) return portraits.get(id);
  const job = (async () => {
    try {
      pRenderer ||= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      pRenderer.setSize(160, 160, false);
      const sc = new THREE.Scene();
      sc.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
      const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(1, 3, 4); sc.add(dl);
      const m = await buildFighter(FIGHTERS[id]);
      m.update?.(0, false); m.tick?.(0);
      sc.add(m.root);
      const box = new THREE.Box3().setFromObject(m.root), h = box.max.y - box.min.y || 1.6;
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
      cam.position.set(0, box.min.y + h * 0.72, h * 1.2);
      cam.lookAt(0, box.min.y + h * 0.62, 0);
      pRenderer.render(sc, cam);
      return pRenderer.domElement.toDataURL();
    } catch { return null; }
  })();
  portraits.set(id, job);
  return job;
}
async function beginMatch(o) {
  if (beginMatch.busy || start.done) return;
  beginMatch.busy = true;
  if (o.mode === 'online') { start(o); return; } // онлайн: настоящее подключение, без заставок
  // 1. поиск игроков (с ботами — быстро «находим» их)
  const own = findDevMode(o.mode);
  const total = o.mode === 'training' ? 1 : 1 + (own ? normalizeRules(own.rules).bots : o.mode === 'showdown' ? SHOWDOWN.bots : o.mode === 'knockout' ? KNOCKOUT.bots : 4);
  const modeName = $('modeName').textContent;
  pre.className = 'pm-search';
  pre.innerHTML = `<div class="pm-box"><div class="pm-mode"></div><div class="pm-title">ИЩЕМ ИГРОКОВ</div>
    <div class="pm-spin"></div><div class="pm-count"><b>1</b> / ${total}</div><button class="pm-cancel">Отмена</button></div>`;
  pre.querySelector('.pm-mode').textContent = modeName;
  pre.hidden = false;
  preCancel = false;
  pre.querySelector('.pm-cancel').onclick = () => { preCancel = true; pre.hidden = true; beginMatch.busy = false; };
  for (let n = 1; n <= total; n++) {
    pre.querySelector('.pm-count b').textContent = n;
    await preWait(n === 1 ? 700 : 250 + Math.random() * 350);
    if (preCancel) return;
  }
  await preWait(400);
  if (preCancel) return;
  // 2. запускаем бой замороженным и показываем участников и карту
  frozen = true;
  start(o);
  for (let k = 0; k < 40 && !latest; k++) await preWait(50); // ждём первый снимок боя
  const ps = (latest?.p || []).filter((p) => !FIGHTERS[p.f]?.hidden).sort((a, b) => (a.tm ?? 0) - (b.tm ?? 0));
  pre.className = 'pm-intro' + (ko ? ' pm-teams' : '');
  pre.innerHTML = `<div class="pm-head"><div class="pm-mode"></div><div class="pm-map"></div></div><div class="pm-cards"></div>`;
  pre.querySelector('.pm-mode').textContent = modeName;
  pre.querySelector('.pm-map').textContent = '🗺 ' + (mapTitle || 'Арена');
  const cards = pre.querySelector('.pm-cards');
  ps.forEach((p, i) => {
    const def = FIGHTERS[p.f], c = document.createElement('div');
    c.className = 'pm-card' + (p.id === myId ? ' me' : '') + (p.tm === 0 ? ' ally' : p.tm === 1 ? ' foe' : '');
    c.style.setProperty('--c', '#' + (def.colors?.body ?? 0x3fa9f5).toString(16).padStart(6, '0'));
    c.style.animationDelay = i * 0.12 + 's';
    c.innerHTML = '<div class="pm-av"></div><div class="pm-name"></div><div class="pm-f"></div>';
    c.querySelector('.pm-av').textContent = (def.name || '?')[0];
    fighterPortrait(p.f).then((url) => { if (url) c.querySelector('.pm-av').innerHTML = `<img src="${url}" alt="">`; });
    c.querySelector('.pm-name').textContent = p.n;
    c.querySelector('.pm-f').textContent = def.name;
    cards.append(c);
  });
  await preWait(2200 + ps.length * 120);
  // 3. отсчёт над ареной
  pre.className = 'pm-count3';
  for (const t of ['3', '2', '1', 'БОЙ!']) {
    pre.innerHTML = `<div class="pm-num">${t}</div>`;
    await preWait(t === 'БОЙ!' ? 600 : 750);
    if (t === 'БОЙ!') { frozen = false; matchStart = performance.now(); }
  }
  pre.hidden = true;
}

let mapTitle = '';

// ---------- цикл ----------
let last = performance.now(), sendT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!start.done || resultsOn) { lobby.render(dt); return; } // экран итогов: боец на подиуме из меню
  const mine = myId && ents.get(myId);
  const alive = mine && mine.st.al;

  // своё движение считаем сразу у себя, сервер проверяет
  if (mine && alive && !matchOver && !frozen) {
    let mx = 0, mz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    mx += touch.mx; mz += touch.mz; // левый стик
    aimLock -= dt;
    const l = Math.hypot(mx, mz);
    const def = rules && rules.speed !== 1 ? { ...mine.def, speed: mine.def.speed * rules.speed } : mine.def; // скорость из правил своего режима
    if (l && noclip) { // режим разраба: сквозь стены
      me.x = THREE.MathUtils.clamp(me.x + (mx / l) * def.speed * dt, 0.5, MAP_W - 0.5);
      me.z = THREE.MathUtils.clamp(me.z + (mz / l) * def.speed * dt, 0.5, MAP_H - 0.5);
    } else if (l) { const r = moveCircle(me.x, me.z, (mx / l) * def.speed * dt, (mz / l) * def.speed * dt, def.radius); me.x = r.x; me.z = r.z; }
    // сверка с сервером: сервер видит нас с опозданием на пинг, поэтому небольшую разницу не трогаем,
    // а возвращаем назад только если разошлись надолго или сильно (стена, читы, обрыв связи)
    const err = Math.hypot(mine.st.x - me.x, mine.st.z - me.z);
    driftT = err > 1.5 ? driftT + dt : 0;
    if (err > 4 || driftT > 0.6) { me.x = mine.st.x; me.z = mine.st.z; driftT = 0; }
    // прицел
    if (touch.aiming) { me.aim = Math.atan2(touch.ax, touch.az); me.aimDist = touch.amag * aimRange(); }
    else if (usedMouse) {
      ray.setFromCamera({ x: (mouseX / innerWidth) * 2 - 1, y: -(mouseY / innerHeight) * 2 + 1 }, camera);
      if (ray.ray.intersectPlane(plane, hit)) { me.aim = Math.atan2(hit.x - me.x, hit.z - me.z); me.aimDist = Math.hypot(hit.x - me.x, hit.z - me.z); }
    } else if (l && aimLock <= 0) me.aim = Math.atan2(mx, mz);
    sendT -= dt;
    if (sendT <= 0 && ws?.readyState === 1) {
      sendT = 1 / 30;
      const msg = { t: 'in', x: +me.x.toFixed(3), z: +me.z.toFixed(3), a: +me.aim.toFixed(3), s: mouseDown || tapShot || keys.has('Space') || (touch.aiming && !!FIGHTERS[chosen]?.attack?.hold), l: myLife }; // Назару на телефоне: держишь правый стик — мяч заряжается
      tapShot = false;
      if (me.aimDist != null) msg.ad = +me.aimDist.toFixed(2);
      if (gadgetQueue != null) { msg.g = gadgetQueue; gadgetQueue = null; }
      ws.send(JSON.stringify(msg));
    }
  }

  const renderT = now - (gameMode === 'online' ? 150 : 100); // в онлайне запас побольше: интернет приносит кадры неровно
  for (const e of ents.values()) {
    let p;
    if (e.id === myId) p = { x: me.x, z: me.z, a: me.aim };
    else p = sample(e.id, renderT) || e.st;
    const moved = Math.hypot(p.x - e.lastX, p.z - e.lastZ) / Math.max(dt, 1e-3);
    e.lastX = p.x; e.lastZ = p.z;
    e.x = p.x; e.z = p.z;
    e.group.position.set(p.x, 0, p.z);
    let da = p.a - e.group.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da));
    e.group.rotation.y += da * Math.min(1, dt * 20);
    const hiddenInBush = e.id !== myId && e.st.b && (!mine || Math.hypot(e.x - me.x, e.z - me.z) > 2.6);
    e.group.visible = e.st.al && !hiddenInBush;
    // «Крученый» заряжен: над головой крутится мяч с голубым вихрем
    if (e.st.ch && e.charge && e.chargeKind !== e.st.ch) { e.group.remove(e.charge); e.charge = null; }
    if (e.st.ch && !e.charge) { e.charge = makeChargeMark(e.st.ch === 2 ? 0xffb020 : e.st.ch === 3 ? 0xff4d5e : 0x7fd8ff, e.def); e.chargeKind = e.st.ch; e.group.add(e.charge); } // «Свеча» — оранжевый вихрь, «Добивка» с запомненным зарядом — красный
    if (e.charge) {
      e.charge.visible = !!e.st.ch;
      e.charge.rotation.y = -e.group.rotation.y; // не поворачивается вместе с бойцом
      e.charge.position.y = 3.5 + Math.sin(now / 180) * 0.1; // выше таблички с именем
      e.charge.children[0].rotation.set(now / 90, now / 140, 0);
      e.charge.children[1].rotation.z = now / 120;
    }
    if (e.model) { e.model.update(dt, moved > 0.8); e.model.tick(dt); }
    // табличка с именем и здоровьем
    const [sx, sy, front] = toScreen(e.x, 2.0, e.z);
    e.tag.style.display = e.group.visible && front ? '' : 'none';
    e.tag.style.left = sx + 'px'; e.tag.style.top = sy + 'px';
    e.tag.querySelector('.nm').textContent = e.st.n;
    e.tag.classList.toggle('ally', !!ko && e.st.tm === 0 && e.id !== myId); // «Нокаут»: свои синие, чужие красные
    e.tag.classList.toggle('foe', !!ko && e.st.tm === 1);
    // заряд удержанием (Назар): над именем растёт урон удара, вокруг бойца — светящееся кольцо
    const pwEl = e.tag.querySelector('.pw'), hd = e.st.hd;
    pwEl.hidden = !hd;
    if (hd) {
      const total = Math.min(e.def.attack.hold?.max ?? Infinity, Math.round((e.def.attack.damage || 0) + hd));
      pwEl.textContent = '⚡ ' + total.toLocaleString('ru-RU');
      pwEl.style.setProperty('--k', e.st.hp1 ?? 0);
      pwEl.classList.toggle('max', (e.st.hp1 ?? 0) >= 1);
    }
    if (hd && !e.powerRing) {
      e.powerRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 40), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
      e.powerRing.rotation.x = -Math.PI / 2; e.powerRing.position.y = 0.05; e.powerRing.renderOrder = 4;
      e.group.add(e.powerRing);
    }
    if (e.powerRing) {
      e.powerRing.visible = !!hd;
      if (hd) {
        const k = e.st.hp1 ?? 0;
        e.powerRing.scale.setScalar(1 + k * 0.9 + Math.sin(now / (120 - k * 70)) * 0.06);
        e.powerRing.material.color.setHSL(0.14 - k * 0.14, 1, 0.55); // жёлтое → красное
        e.powerRing.material.opacity = 0.55 + 0.35 * Math.abs(Math.sin(now / 150));
      }
    }
    const cbEl = e.tag.querySelector('.cb'); // сколько банок у бойца
    cbEl.hidden = !e.st.cb; if (e.st.cb) cbEl.textContent = e.st.cb;
    e.tag.querySelector('i').style.width = (100 * e.st.hp) / (e.st.mh || e.def.hp) + '%';
    e.tag.querySelector('.hpn').textContent = e.st.gd ? '∞' : Math.max(0, Math.round(e.st.hp)).toLocaleString('ru-RU');
    e.tag.style.color = e.id === myId ? '#5be36b' : '#fff';
  }
  updateBoxesAndCubes(now, dt);
  // своя позиция: прицел, кольцо, кусты
  if (mine) {
    aimPivot.visible = alive;
    aimPivot.position.set(me.x, 0, me.z);
    aimPivot.rotation.y = me.aim;
    aimFan.material.opacity = mouseDown || touch.aiming || keys.has('Space') ? 0.38 : 0.18;
    updateChargeRings(mine, dt);
    meRing.visible = alive;
    // «Свеча» заряжена: вместо обычного прицела — белая дуга полёта и круг, куда упадёт мяч
    const lg = mine.st.ch === 2 && myGadget != null && gadgetDefs()[myGadget];
    if (lg && alive) {
      if (!lobPreview) { lobPreview = makeLobMark(lg.center, lg.edge, 0xffffff, 0.6); scene.add(lobPreview); }
      const d = THREE.MathUtils.clamp(me.aimDist ?? lg.range, lg.minRange, lg.range);
      const lx = me.x + Math.sin(me.aim) * d, lz = me.z + Math.cos(me.aim) * d;
      lobPreview.position.set(lx, 0.03, lz);
      lobPreview.visible = true;
      updateLobArc(me.x, me.z, lx, lz, lg.height, mouseDown || touch.aiming || keys.has('Space') ? 0.95 : 0.7);
      aimPivot.visible = false;
    } else {
      if (lobPreview) lobPreview.visible = false;
      if (lobArc) lobArc.visible = false;
    }
    meRing.position.set(me.x, 0.02, me.z);
    if (arena) arena.bushMat.opacity = alive && isBush(me.x, me.z) ? 0.55 : 1;
    // камера
    const sf = matchOver ? null : outPlace ? spectFocus() : ko && !alive ? koFocus() : null; // выбыл — камера следит за другим бойцом
    const tx = THREE.MathUtils.clamp(sf ? sf.x : me.x, 4, MAP_W - 4), tz = THREE.MathUtils.clamp(sf ? sf.z : me.z, 3, MAP_H - 4);
    camera.position.lerp(v3.set(tx + CAM_OFF.x, CAM_OFF.y, tz + CAM_OFF.z), Math.min(1, dt * 6));
    camera.lookAt(camera.position.x, 0, camera.position.z - CAM_OFF.z);
  } else {
    const t = now / 4000;
    camera.position.set(MAP_W / 2 + Math.sin(t) * 6, CAM_OFF.y + 4, MAP_H / 2 + CAM_OFF.z + 2);
    camera.lookAt(MAP_W / 2, 0, MAP_H / 2);
  }
  // снаряды
  for (const [id, p] of projs) {
    p.s = Math.min(p.mx, p.s + p.ac * dt);
    p.x += p.dx * p.s * dt; p.z += p.dz * p.s * dt; p.left -= p.s * dt;
    // после отскока мяч подпрыгивает и опускается к земле
    let y = 0.7;
    if (p.hop != null && p.home) { p.hop += dt; y = 0.7 + Math.abs(Math.sin(p.hop * 9)) * 0.5 * Math.max(0, 1 - p.hop * 2.2); }
    else if (p.hop != null) { p.hop += dt; y = 0.35 + 0.35 * Math.max(0, 1 - p.hop * 2.5) + Math.abs(Math.sin(p.hop * 9)) * 0.7 * (p.hopK ?? 1) * Math.max(0, 1 - p.hop * 2.2); }
    p.m.position.set(p.x, y, p.z);
    if (p.face) {
      p.m.rotation.y = Math.atan2(p.dx, p.dz);
      if (p.ck > 0.5) { p.trail = (p.trail || 0) - dt; if (p.trail <= 0) { p.trail = 0.05; spark(p.x, p.z, 0xffb020); } } // сильный заряд — оранжевые искры
    }
    if (p.spin) { p.roll = (p.roll || 0) + p.s * dt * 3; p.m.rotation.set(p.roll, Math.atan2(p.dx, p.dz), 0, 'YXZ'); }
    if (p.home) { // хвост из искр
      p.trail = (p.trail || 0) - dt;
      if (p.trail <= 0) { p.trail = 0.03; spark(p.x, p.z, p.c ?? 0x7fd8ff); }
      if (p.left < -40) { scene.remove(p.m); projs.delete(id); } // «Крученый» может петлять дольше обычного, убирается по событию попадания
    } else if (p.left < -0.5) { scene.remove(p.m); projs.delete(id); }
  }
  for (const l of lobs.values()) {
    l.t += dt;
    const k = Math.min(1, l.t / l.ev.T), ev = l.ev;
    const x = ev.x0 + (ev.x - ev.x0) * k, z = ev.z0 + (ev.z - ev.z0) * k;
    l.m.position.set(x, 0.7 + 4 * ev.H * k * (1 - k) * 0.9 - 0.4 * k, z);
    l.m.rotation.x += dt * 14;
    l.sh.position.set(x, 0.04, z);
    l.sh.scale.setScalar(0.6 + k * 0.6);
    l.mark.scale.setScalar(0.85 + 0.15 * Math.sin(l.t * 18) ** 2);
  }
  for (let i = shocks.length - 1; i >= 0; i--) {
    const q = shocks[i];
    q.life -= dt;
    const k = 1 - q.life / 0.35;
    q.m.scale.setScalar(0.3 + k * q.r);
    q.m.material.opacity = 0.8 * (1 - k);
    if (q.life <= 0) { scene.remove(q.m); shocks.splice(i, 1); }
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i];
    q.life -= dt; q.vy -= 15 * dt;
    q.m.position.x += q.vx * dt; q.m.position.y += q.vy * dt; q.m.position.z += q.vz * dt;
    q.m.scale.setScalar(Math.max(0.01, q.life / 0.4));
    if (q.life <= 0) { scene.remove(q.m); parts.splice(i, 1); }
  }
  updateRouteMarks();
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
