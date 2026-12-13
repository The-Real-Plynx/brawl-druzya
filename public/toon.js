// Общие мультяшные материалы и обводка.
import * as THREE from 'three';

const grad = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
grad.minFilter = grad.magFilter = THREE.NearestFilter;
grad.needsUpdate = true;

const cache = new Map();
export function toon(color, extra = {}) {
  const key = color + JSON.stringify(extra);
  if (!cache.has(key)) cache.set(key, new THREE.MeshToonMaterial({ color, gradientMap: grad, ...extra }));
  return cache.get(key);
}

export const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x1b1530, side: THREE.BackSide });

// Обводка «вывернутой оболочкой»: чёрная копия чуть больше, видна только изнанка.
export function withOutline(mesh, thickness = 0.04) {
  const o = new THREE.Mesh(mesh.geometry, OUTLINE);
  mesh.geometry.computeBoundingSphere();
  const r = mesh.geometry.boundingSphere.radius || 1;
  o.scale.setScalar(1 + thickness / r);
  o.raycast = () => {};
  mesh.add(o);
  mesh.castShadow = true;
  return mesh;
}

// Текстура футбольного мяча.
let fbTex = null;
export function footballTexture() {
  if (fbTex) return fbTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#1b1530';
  const pent = (x, y, r) => { g.beginPath(); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); };
  for (const [x, y] of [[32, 64], [96, 64], [160, 64], [224, 64], [0, 18], [64, 18], [128, 18], [192, 18], [256, 18], [0, 110], [64, 110], [128, 110], [192, 110], [256, 110]]) pent(x, y, 17);
  fbTex = new THREE.CanvasTexture(cv); fbTex.colorSpace = THREE.SRGBColorSpace;
  return fbTex;
}
