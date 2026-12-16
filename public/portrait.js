// Портреты бойцов для меню: 3D-модель крупным планом (по пояс, в три четверти)
// на ярком фоне цвета редкости с лучами, толстой обводкой и тенью — как карточки в аренах жанра.
import * as THREE from 'three';
import { FIGHTERS } from '@shared/fighters.js';
import { buildFighter } from './fighterModel.js';

export const RARITY_COLORS = {
  common: '#a9bfd4', rare: '#5be36b', super: '#3fa9f5', epic: '#b25cff', mythic: '#ff4d5e', legendary: '#ffd23f',
};
const INK = '#1b1530';
const SIZE = 320; // сторона портрета в пикселях (на карточке он ~120 px, запас под чёткие экраны)

let renderer = null, scene = null, cam = null;
function setup() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE);
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8877aa, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(2, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xfff2c8, 1.3); rim.position.set(-3, 2, -2); scene.add(rim); // светлый контур сзади
  cam = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
}

function mix(hex, to, k) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
  const ch = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

// Фон: цвет редкости, светлое пятно за головой, лучи-«солнце», точечный узор в углу.
function background(g, color) {
  const S = SIZE;
  const bg = g.createRadialGradient(S * 0.5, S * 0.38, S * 0.05, S * 0.5, S * 0.5, S * 0.78);
  bg.addColorStop(0, mix(color, '#ffffff', 0.55));
  bg.addColorStop(0.45, color);
  bg.addColorStop(1, mix(color, INK, 0.45));
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  g.save();
  g.translate(S * 0.5, S * 0.42);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.1;
    g.beginPath(); g.moveTo(0, 0);
    g.arc(0, 0, S, a, a + Math.PI / n);
    g.closePath(); g.fill();
  }
  g.restore();
  // точки в правом верхнем углу, крупнее к краю
  g.fillStyle = 'rgba(255,255,255,0.22)';
  for (let y = 10; y < S * 0.5; y += 18) for (let x = S * 0.5; x < S; x += 18) {
    const k = ((x - S * 0.5) / (S * 0.5)) * (1 - y / (S * 0.5));
    if (k <= 0.05) continue;
    g.beginPath(); g.arc(x + ((y / 18) % 2) * 9, y, 1 + k * 5, 0, Math.PI * 2); g.fill();
  }
  // тёмная полоса снизу, на неё «встаёт» боец
  const fl = g.createLinearGradient(0, S * 0.7, 0, S);
  fl.addColorStop(0, 'rgba(27,21,48,0)'); fl.addColorStop(1, 'rgba(27,21,48,0.45)');
  g.fillStyle = fl; g.fillRect(0, S * 0.7, S, S * 0.3);
}

// Силуэт персонажа одним цветом (для обводки и тени).
function silhouette(src, color) {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color; g.fillRect(0, 0, SIZE, SIZE);
  return c;
}
function stamp(g, img, r, dx = 0, dy = 0) {
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.drawImage(img, dx + Math.cos(a) * r, dy + Math.sin(a) * r);
  }
}

async function draw(id) {
  setup();
  const def = FIGHTERS[id];
  const m = await buildFighter(def);
  const root = m.root;
  root.rotation.y = 0.35; // в три четверти, смотрит чуть вправо
  m.update?.(0, false);
  scene.add(root);
  root.updateMatrixWorld(true);
  // кадр по пояс: от макушки вниз на ~80% роста, голова у верхнего края
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y || 1.4;
  const span = h * 0.8;
  const cy = box.max.y + h * 0.05 - span / 2;
  const dist = (span / 2) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const cx = (box.min.x + box.max.x) / 2;
  cam.position.set(cx - span * 0.05, cy - span * 0.12, dist + (box.max.z + box.min.z) / 2); // чуть снизу — «геройский» ракурс
  cam.lookAt(cx - span * 0.05, cy, (box.max.z + box.min.z) / 2);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, cam);
  scene.remove(root);

  const fig = document.createElement('canvas'); fig.width = fig.height = SIZE;
  fig.getContext('2d').drawImage(renderer.domElement, 0, 0);
  const out = document.createElement('canvas'); out.width = out.height = SIZE;
  const g = out.getContext('2d');
  background(g, RARITY_COLORS[def.rarity] || RARITY_COLORS.common);
  const ink = silhouette(fig, INK);
  g.globalAlpha = 0.35; stamp(g, ink, 7, 9, 10); g.globalAlpha = 1; // тень
  stamp(g, ink, 7); // толстая обводка
  g.drawImage(fig, 0, 0);
  // блик-рамка внутри портрета
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 6; g.strokeRect(3, 3, SIZE - 6, SIZE - 6);
  return new Promise((res) => out.toBlob((b) => res(URL.createObjectURL(b)), 'image/png'));
}

// Портреты делаются по очереди одним рендерером и запоминаются.
const cache = new Map();
let queue = Promise.resolve();
export function portrait(id) {
  if (!cache.has(id)) {
    const p = queue.then(() => draw(id));
    queue = p.catch(() => {});
    cache.set(id, p);
  }
  return cache.get(id);
}
