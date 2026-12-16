// Карта арены. Каждый символ = одна клетка.
//  #  стена (не пройти, пули не пролетают)
//  ~  вода (не пройти, пули пролетают)
//  *  кусты (можно спрятаться)
//  S  точка появления
//  .  трава
//  x  ящик с банкой (ломается пулями, из него выпадает банка: +10% к урону и ХП)
//  k  черепки (как стена, но ломаются пулями; потом появляются снова)
//  o  бочка (как стена)
//  b  робот-боксёр, B  робот-босс, n  робот-снайпер (стреляет), m  робот-мышь — стоят на месте
// Нижняя половина карты строится зеркально от верхней.
const TOP = [
  "#########################",
  "#S.........***.........S#",
  "#...##.....***.....##...#",
  "#...##......x......##...#",
  "#.......**.....**.......#",
  "#.......**.k#k.**.......#",
  "#***.x......#......x.***#",
  "#***...~~.......~~...***#",
  "#......~~...*...~~......#",
  "#.##.......***.......##.#",
  "#.##...#...***...#...##.#",
  "#......#.x.....x.#......#",
  "#S.....#...kkk...#.....S#",
];

// Тренировочная пещера. Нарисовал Иван в редакторе карт (maps/trenirovochnaya-peshchera.json).
// Роботы: b боксёр, B босс, n снайпер, m мышь.
const CAVE = [
  "###################",
  "#.................#",
  "#....m.m.m.m.m....#",
  "#.................#",
  "#....m.m.m.m.m....#",
  "#.................#",
  "#....m.m.m.m.m....#",
  "#.................#",
  "#....m.m.m.m.m....#",
  "#.................#",
  "#.................#",
  "########...########",
  "#............#....#",
  "#............#..n.#",
  "#..B.........#....#",
  "#............#....#",
  "#.................#",
  "#.................#",
  "#.................#",
  "#~~~~........#....#",
  "#~~~~***.....#....#",
  "#~~~~***.....#....#",
  "#~~~~***.....#....#",
  "########...########",
  "#.................#",
  "#.................#",
  "#..b...........b..#",
  "#.................#",
  "#.................#",
  "#........S........#",
  "#.................#",
  "#..b...........b..#",
  "#.................#",
  "#.................#",
  "###################",
];

export const MAPS = {
  arena: { rows: [...TOP, ...TOP.slice(0, -1).reverse()], theme: 'meadow' },
  cave: { rows: CAVE, theme: 'cave' },
};
export let MAP_NAME = 'arena';
export let MAP_ROWS = MAPS.arena.rows;
export let MAP_W = MAP_ROWS[0].length;
export let MAP_H = MAP_ROWS.length;
export let MAP_THEME = MAPS.arena.theme;
// своя карта (режим разраба: загружена из файла редактора)
export function registerMap(name, rows, theme) { MAPS[name] = { rows, theme: theme === 'cave' ? 'cave' : 'meadow' }; }
export function setMap(name) {
  const m = MAPS[name] || MAPS.arena;
  MAP_NAME = MAPS[name] ? name : 'arena';
  MAP_ROWS = m.rows; MAP_W = MAP_ROWS[0].length; MAP_H = MAP_ROWS.length; MAP_THEME = m.theme;
  broken.clear();
}

// ---------- ящики и черепки ----------
// Ломающиеся клетки (x ящик, k черепки). Сломанная клетка превращается в траву, пока не появится снова. Ключ клетки: j * MAP_W + i.
const broken = new Set();
export const boxKey = (i, j) => j * MAP_W + i;
export function setBoxBroken(key, isBroken) { if (isBroken) broken.add(key); else broken.delete(key); }
export function isBoxBroken(key) { return broken.has(key); }

// точки с заданным символом (центры клеток)
export function markers(ch) {
  const out = [];
  for (let j = 0; j < MAP_H; j++) for (let i = 0; i < MAP_W; i++) if (MAP_ROWS[j][i] === ch) out.push({ x: i + 0.5, z: j + 0.5 });
  return out;
}

export function tileAt(i, j) {
  if (i < 0 || j < 0 || i >= MAP_W || j >= MAP_H) return '#';
  const t = MAP_ROWS[j][i];
  return (t === 'x' || t === 'k' || t === '#' || t === 'o') && broken.has(j * MAP_W + i) ? '.' : t; // стены и бочки ломает кулак Доминика
}
export const blocksMove = (t) => t === '#' || t === '~' || t === 'c' || t === 'x' || t === 'k' || t === 'o';
export const blocksShot = (t) => t === '#' || t === 'c' || t === 'x' || t === 'k' || t === 'o';

export function spawnPoints() {
  const s = markers('S');
  return s.length ? s : markers('P');
}

export function isBush(x, z) {
  return tileAt(Math.floor(x), Math.floor(z)) === '*';
}

// Двигает круг радиуса r на (dx, dz) со скольжением вдоль стен.
export function moveCircle(x, z, dx, dz, r) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
  for (let s = 0; s < steps; s++) {
    x += dx / steps;
    z += dz / steps;
    for (let it = 0; it < 2; it++) {
      const i0 = Math.floor(x - r), i1 = Math.floor(x + r);
      const j0 = Math.floor(z - r), j1 = Math.floor(z + r);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          if (!blocksMove(tileAt(i, j))) continue;
          const cx = Math.max(i, Math.min(x, i + 1));
          const cz = Math.max(j, Math.min(z, j + 1));
          let nx = x - cx, nz = z - cz;
          const d = Math.hypot(nx, nz);
          if (d >= r) continue;
          if (d < 1e-6) { // центр внутри клетки: выталкиваем по ближайшей оси
            const ox = x - (i + 0.5), oz = z - (j + 0.5);
            if (Math.abs(ox) > Math.abs(oz)) x = ox > 0 ? i + 1 + r : i - r;
            else z = oz > 0 ? j + 1 + r : j - r;
          } else {
            x = cx + (nx / d) * r;
            z = cz + (nz / d) * r;
          }
        }
    }
  }
  return { x, z };
}
