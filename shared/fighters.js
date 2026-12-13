// Список бойцов. Сюда добавляются друзья: имя, параметры, атака и (позже) 3D-модель.
//
// attack.kind:
//   'spread' — веер пуль (bullets штук, угол spreadDeg)
// gadgets (необязательно): 'homing' — самонаводящийся снаряд, 'lob' — навесной удар через стены.
// Урон и здоровье в «очках», скорость в клетках в секунду, дальность в клетках.
export const FIGHTERS = {
  novichok: {
    name: 'Новичок',
    rarity: 'common', // common, rare, super, epic, mythic, legendary
    description: 'Базовый боец: стреляет веером из трёх снарядов.',
    hp: 3200,
    speed: 4.6,
    radius: 0.42,
    colors: { body: 0x3fa9f5, accent: 0xffd23f, skin: 0xffc99a, hair: 0x5a3a22 },
    model: null, // путь к .glb, например 'models/vasya.glb'
    attack: {
      title: 'Веер',
      desc: 'Три снаряда разлетаются веером. Чем ближе враг, тем больше снарядов попадёт.',
      kind: 'spread',
      bullets: 3,
      spreadDeg: 16,
      damage: 380,
      range: 8.5,
      speed: 15,
      radius: 0.16,
      ammo: 3,
      reload: 1.3,   // секунд на один заряд
      cooldown: 0.4, // пауза между выстрелами
      color: 0xffe14d,
    },
  },
  nazar: {
    // Друг №1 (фото от Ивана): Назар, футболист с медалью и номером 8.
    name: 'Назар',
    rarity: 'legendary',
    description: 'Бьёт футбольным мячом издалека. Мяч разгоняется, и чем дальше летит, тем больнее.',
    hp: 2700,
    speed: 4.7,
    radius: 0.42,
    colors: { body: 0xffffff, accent: 0x1b2a4a, skin: 0xf9cfae, hair: 0xecc77e },
    look: {
      hair: 'tousled',
      weapon: 'ball',
      shirt: { base: 0xf4f4f6, collar: 0x1b2a4a, number: '8', numberColor: 0x1b2a4a, pattern: 'chevron', patternColors: [0x1b1f33, 0xc99a92] },
      sleeves: 0x1b2a4a,
      shorts: 0x15151f,
      socks: 0xffffff,
      shoes: 0x22222e,
      medal: { ribbon: 0xd8283a, color: 0xf2c230 },
      eyes: 0x2e4a6a,
    },
    model: null,
    attack: {
      title: 'Пушечный удар',
      desc: 'Мяч стартует медленно и разгоняется. Вблизи 500 урона, на краю дальности 1700.',
      kind: 'spread', bullets: 1, spreadDeg: 0,
      visual: 'ball',
      range: 11,
      speed: 5,        // стартует медленно…
      accel: 32,       // …и разгоняется
      maxSpeed: 24,
      damage: 500,     // урон вблизи
      damageFar: 1700, // урон на максимальной дальности
      radius: 0.22,
      ammo: 3, reload: 2.0, cooldown: 0.6, color: 0xffffff,
      bounce: { speed: 8, dist: 3 }, // от стены мяч отскакивает; на полной скорости — на 3 клетки, вблизи почти не отскакивает
    },
    // Гаджеты покупаются в меню за монеты (price), в бой берётся только один (клавиша Q).
    // Не тратят заряды, перезарядка в секундах.
    gadgets: [
      { kind: 'homing', name: 'Крученый', icon: '🌀', price: 100, cooldown: 10,
        desc: 'Над Назаром появляется закрученный мяч. Следующий удар летит туда, куда целишься, загибается дугой и обязательно попадает во врага, даже за стеной.',
        range: 14, seek: 11, speed: 7, accel: 6, maxSpeed: 10, straight: 2.5, turn: 1.6, turnGrow: 5, coneDeg: 40, color: 0x7fd8ff },
      { kind: 'lob', name: 'Свеча', icon: '☄️', price: 150, cooldown: 12,
        desc: 'Над Назаром появляется мяч. Следующий удар — свеча: мяч летит по дуге через стены. Центром 2500, краем 1500.',
        range: 9, minRange: 2, flight: 0.95, height: 4.5,
        center: 0.8, edge: 1.7, damageCenter: 2500, damage: 1500 },
    ],
  },
  dummy: {
    // Манекен для тренировки: не ходит сам и не стреляет.
    hidden: true,
    name: 'Манекен',
    description: 'Мишень для тренировки.',
    hp: 4000,
    speed: 2.2,
    radius: 0.45,
    colors: { body: 0xd9b27a, accent: 0xe8423f, skin: 0xd9b27a, hair: 0x8a5a35 },
    look: { kind: 'dummy' },
    model: null,
    attack: { kind: 'spread', bullets: 1, spreadDeg: 0, damage: 0, range: 1, speed: 1, radius: 0.1, ammo: 0, reload: 99, cooldown: 99, color: 0xffffff },
  },
  // ---------- роботы: стоят на месте, ставятся на карту в редакторе ----------
  robot_boxer: {
    hidden: true, robot: 'b',
    name: 'Робот-боксёр',
    description: 'Крепкий робот в боксёрских перчатках. Стоит на месте.',
    hp: 4000, speed: 0, radius: 0.48,
    colors: { body: 0xd9473f, accent: 0xffd23f, skin: 0xb8c4d6, hair: 0x5d6b80 },
    look: { kind: 'robot', variant: 'boxer' },
    model: null,
    attack: { kind: 'spread', bullets: 1, spreadDeg: 0, damage: 0, range: 1, speed: 1, radius: 0.1, ammo: 0, reload: 99, cooldown: 99, color: 0xffffff },
  },
  robot_boss: {
    hidden: true, robot: 'B',
    name: 'Робот-босс',
    description: 'Огромный робот с кучей здоровья. Стоит на месте.',
    hp: 100000, speed: 0, radius: 0.75,
    colors: { body: 0x4a3f6b, accent: 0xff4d5e, skin: 0x8d80a0, hair: 0xffd23f },
    look: { kind: 'robot', variant: 'boss', scale: 1.6 },
    model: null,
    attack: { kind: 'spread', bullets: 1, spreadDeg: 0, damage: 0, range: 1, speed: 1, radius: 0.1, ammo: 0, reload: 99, cooldown: 99, color: 0xffffff },
  },
  robot_sniper: {
    hidden: true, robot: 'n', shoots: true,
    name: 'Робот-снайпер',
    description: 'Стоит на месте, но стреляет издалека, если тебя видит.',
    hp: 4000, speed: 0, radius: 0.42,
    colors: { body: 0x3f8f6a, accent: 0x7fe0ff, skin: 0xb8c4d6, hair: 0x2b3a33 },
    look: { kind: 'robot', variant: 'sniper' },
    model: null,
    attack: { kind: 'spread', bullets: 1, spreadDeg: 0, damage: 650, range: 13, speed: 20, radius: 0.14, ammo: 1, reload: 2.4, cooldown: 1.2, color: 0x7fe0ff },
  },
  robot_mouse: {
    hidden: true, robot: 'm',
    name: 'Робот-мышь',
    description: 'Маленький робот-мышка. Слабый, но в него трудно попасть.',
    hp: 1500, speed: 0, radius: 0.3,
    colors: { body: 0xa9b3c4, accent: 0xff8fb0, skin: 0xa9b3c4, hair: 0x5d6b80 },
    look: { kind: 'robot', variant: 'mouse', scale: 0.7 },
    model: null,
    attack: { kind: 'spread', bullets: 1, spreadDeg: 0, damage: 0, range: 1, speed: 1, radius: 0.1, ammo: 0, reload: 99, cooldown: 99, color: 0xffffff },
  },
};
// ---------- 30 бойцов-пустышек: только чтобы показать, как выглядит меню с кучей бойцов ----------
// Играются как Новичок, отличаются цветом. Удалить этот блок, когда появятся настоящие друзья.
const hsl = (h, s, l) => { const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return (f(0) << 16) | (f(8) << 8) | f(4); };
for (let i = 1; i <= 30; i++) {
  const h = (i * 137) % 360;
  FIGHTERS['pustyshka' + i] = {
    ...FIGHTERS.novichok,
    placeholder: true,
    rarity: ['common', 'rare', 'rare', 'super', 'common', 'epic', 'super', 'mythic', 'rare', 'legendary'][i % 10],
    name: 'Боец ' + i,
    description: 'Пустышка для примера меню. Скоро тут будет друг.',
    colors: { body: hsl(h, 0.7, 0.55), accent: hsl((h + 180) % 360, 0.8, 0.6), skin: 0xffc99a, hair: hsl((h + 40) % 360, 0.4, 0.3) },
  };
}

// символ на карте -> робот
export const ROBOTS = Object.fromEntries(Object.entries(FIGHTERS).filter(([, f]) => f.robot).map(([id, f]) => [f.robot, id]));
export const PLAYABLE = Object.keys(FIGHTERS).filter((id) => !FIGHTERS[id].hidden);
export const DEFAULT_FIGHTER = 'novichok';
