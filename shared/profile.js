// Аватарки и роли игроков. Общие для сервера и клиента: сервер по ним проверяет, что прислали.
// Аватарка хранится строкой "цвет:значок", например "3:fox". Пустая строка = первая буква ника.

export const AVATAR_COLORS = [
  ['#ffd23f', '#ff9d2e'], // жёлтый (как раньше)
  ['#7ee8ff', '#2f8fff'], // голубой
  ['#b48cff', '#7a4ee8'], // фиолетовый
  ['#7dff9b', '#22c55e'], // зелёный
  ['#ff9ab8', '#ff4d7e'], // розовый
  ['#ffb36b', '#ff5b2e'], // оранжевый
  ['#e8edf5', '#9aa8bc'], // серый
  ['#4b4b6b', '#1c1838'], // тёмный
];

// значки нарисованы эмодзи-символами, кроме буквы
export const AVATAR_ICONS = {
  letter: '', fire: '🔥', bolt: '⚡', star: '⭐', ball: '⚽', game: '🎮', rocket: '🚀', skull: '💀',
  fox: '🦊', cat: '🐱', panda: '🐼', frog: '🐸', robot: '🤖', alien: '👾', ghost: '👻', cool: '😎',
  dragon: '🐉', shark: '🦈', pizza: '🍕', gem: '💎',
};

export function parseAvatar(a) {
  const [c, i] = String(a || '').split(':');
  const color = Number(c);
  return {
    color: Number.isInteger(color) && color >= 0 && color < AVATAR_COLORS.length ? color : 0,
    icon: Object.hasOwn(AVATAR_ICONS, i) ? i : 'letter',
  };
}
export const cleanAvatar = (a) => { const p = parseAvatar(a); return p.color === 0 && p.icon === 'letter' ? '' : `${p.color}:${p.icon}`; };

// роли: owner — главный разработчик (задаётся на сервере через OWNER_EMAIL),
// dev — разработчик, ok — авторизованный игрок
export const ROLES = {
  owner: { name: 'Главный разработчик' },
  dev: { name: 'Разработчик' },
  ok: { name: 'Авторизованный игрок' },
};
export const isDevRole = (r) => r === 'owner' || r === 'dev';
