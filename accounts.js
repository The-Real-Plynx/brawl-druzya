// Аккаунты игроков: регистрация по почте с паролем и вход через Google.
// Где хранятся:
//   DATABASE_URL задан  → база Postgres (например, бесплатная Neon). Аккаунты не пропадают.
//   DATABASE_URL не задан → файл data/accounts.json. На бесплатном Render он стирается при каждом перезапуске.
// Переменные окружения:
//   DATABASE_URL      — адрес базы Postgres
//   GOOGLE_CLIENT_ID  — ID клиента OAuth из Google Cloud (без него кнопки Google нет)
//   AUTH_SECRET       — секрет для токенов входа (если нет — создаётся сам и хранится в базе)
//   OWNER_EMAIL       — почта главного разработчика (можно несколько через запятую)
//   SMTP_USER, SMTP_PASS — почта и пароль приложения, с которой Друзья ID шлёт коды входа
//   SMTP_HOST, SMTP_PORT — сервер почты (по умолчанию smtp.gmail.com, 465)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanAvatar, isDevRole, tagOf, idOfTag } from './shared/profile.js';

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const TOKEN_DAYS = 180;
const OWNERS = (process.env.OWNER_EMAIL || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
// главный разработчик по умолчанию: отпечаток sha256 почты (саму почту в публичный код не кладём)
const OWNER_HASHES = ['4d8a297b36c68a0876d8268d4ee3eae8c2b9ba747ff3b5ba6b3e8921bb136eed'];
const isOwnerEmail = (e) => !!e && (OWNERS.includes(e.toLowerCase())
  || OWNER_HASHES.includes(crypto.createHash('sha256').update(e.trim().toLowerCase()).digest('hex')));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- хранилище ----------
// user: { id, email, pass, googleId, name, progress, created, role, avatar, pin }
//   role: null | 'ok' | 'dev' (главный разработчик — по OWNER_EMAIL, в базе не хранится)
//   pin: ник или аватарку поменял разработчик — устройство игрока должно взять их с сервера
// request: { id, by, target, name, avatar, created } — разработчик просит главного поменять чужой профиль
function fileStore(file) {
  let data = { seq: 0, users: [], meta: {} };
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  data.requests ||= []; data.rseq ||= 0; data.friends ||= [];
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data));
      fs.renameSync(file + '.tmp', file);
    }, 200);
  };
  const copy = (u) => (u ? structuredClone(u) : null);
  return {
    kind: 'file',
    async init() {},
    async byEmail(e) { return copy(data.users.find((u) => u.email === e)); },
    async byGoogle(g) { return copy(data.users.find((u) => u.googleId === g)); },
    async byId(id) { return copy(data.users.find((u) => u.id === id)); },
    async byTag(t) { return copy(data.users.find((u) => u.tag === t)); },
    async create(u) { const n = { ...u, id: ++data.seq, created: Date.now() }; data.users.push(n); save(); return copy(n); },
    async update(id, patch) { const u = data.users.find((x) => x.id === id); if (u) { Object.assign(u, patch); save(); } },
    async meta(k, make) { if (data.meta[k] == null) { data.meta[k] = make(); save(); } return data.meta[k]; },
    async search(q, limit) {
      const n = Number(q), low = q.toLowerCase();
      return data.users.filter((u) => (q === '' || u.id === n || String(u.name || '').toLowerCase().includes(low))).slice(-limit).reverse().map(copy);
    },
    async addRequest(r) { data.requests = data.requests.filter((x) => !(x.by === r.by && x.target === r.target)); data.requests.push({ ...r, id: ++data.rseq, created: Date.now() }); save(); },
    async requests() { return structuredClone(data.requests); },
    async dropRequest(id) { const r = data.requests.find((x) => x.id === id); data.requests = data.requests.filter((x) => x.id !== id); save(); return r ? structuredClone(r) : null; },
    // друзья: пара (a < b), by — кто позвал, accepted — принял ли второй
    async friendsOf(id) { return structuredClone(data.friends.filter((f) => f.a === id || f.b === id)); },
    async setFriend(a, b, by, accepted) {
      const f = data.friends.find((x) => x.a === a && x.b === b);
      if (f) Object.assign(f, { by, accepted }); else data.friends.push({ a, b, by, accepted });
      save();
    },
    async dropFriend(a, b) { data.friends = data.friends.filter((x) => !(x.a === a && x.b === b)); save(); },
  };
}

async function pgStore(url) {
  const { default: pg } = await import('pg');
  // внутренний адрес Render (хост без точки, например dpg-xxx-a) и localhost — без SSL
  let host = '';
  try { host = new URL(url).hostname; } catch {}
  const local = /^(localhost|127\.0\.0\.1)$/.test(host) || (!!host && !host.includes('.'));
  const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 4 });
  const row = (r) => r && { id: r.id, email: r.email, pass: r.pass, googleId: r.google_id, name: r.name, progress: r.progress || {}, created: +r.created,
    role: r.role || null, avatar: r.avatar || '', pin: !!r.pin, tag: r.tag || null };
  const one = async (sql, args) => row((await pool.query(sql, args)).rows[0]);
  return {
    kind: 'postgres',
    async init() {
      await pool.query(`create table if not exists bd_users (
        id serial primary key, email text unique, pass text, google_id text unique,
        name text not null default 'Игрок', progress jsonb not null default '{}', created timestamptz not null default now())`);
      await pool.query('create table if not exists bd_meta (k text primary key, v text not null)');
      await pool.query(`alter table bd_users add column if not exists role text,
        add column if not exists avatar text not null default '', add column if not exists pin boolean not null default false`);
      await pool.query(`create table if not exists bd_requests (id serial primary key, by_id int not null, target_id int not null,
        name text, avatar text, created timestamptz not null default now())`);
      await pool.query('alter table bd_users add column if not exists tag text unique');
      await pool.query('alter table bd_requests add column if not exists tag text');
      await pool.query(`create table if not exists bd_friends (a int not null, b int not null, by_id int not null,
        accepted boolean not null default false, created timestamptz not null default now(), primary key (a, b))`);
    },
    byEmail: (e) => one('select * from bd_users where email = $1', [e]),
    byGoogle: (g) => one('select * from bd_users where google_id = $1', [g]),
    byId: (id) => one('select * from bd_users where id = $1', [id]),
    byTag: (t) => one('select * from bd_users where tag = $1', [t]),
    create: (u) => one('insert into bd_users (email, pass, google_id, name, progress) values ($1, $2, $3, $4, $5) returning *',
      [u.email ?? null, u.pass ?? null, u.googleId ?? null, u.name, JSON.stringify(u.progress || {})]),
    async update(id, p) {
      const cols = { email: 'email', pass: 'pass', googleId: 'google_id', name: 'name', progress: 'progress', role: 'role', avatar: 'avatar', pin: 'pin', tag: 'tag' };
      const keys = Object.keys(p).filter((k) => cols[k]);
      if (!keys.length) return;
      await pool.query(`update bd_users set ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')} where id = $1`,
        [id, ...keys.map((k) => (k === 'progress' ? JSON.stringify(p[k]) : p[k]))]);
    },
    async meta(k, make) {
      await pool.query('insert into bd_meta (k, v) values ($1, $2) on conflict (k) do nothing', [k, make()]);
      return (await pool.query('select v from bd_meta where k = $1', [k])).rows[0].v;
    },
    async search(q, limit) {
      const n = /^\d+$/.test(q) ? Number(q) : -1;
      return (await pool.query(`select * from bd_users where $1 = '' or id = $2 or name ilike '%' || $1 || '%' order by id desc limit $3`,
        [q.replace(/[%_\\]/g, '\\$&'), n, limit])).rows.map(row);
    },
    async addRequest(r) {
      await pool.query('delete from bd_requests where by_id = $1 and target_id = $2', [r.by, r.target]);
      await pool.query('insert into bd_requests (by_id, target_id, name, avatar, tag) values ($1, $2, $3, $4, $5)', [r.by, r.target, r.name, r.avatar, r.tag ?? null]);
    },
    async requests() {
      return (await pool.query('select * from bd_requests order by id')).rows.map((r) => ({ id: r.id, by: r.by_id, target: r.target_id, name: r.name, avatar: r.avatar, tag: r.tag || null, created: +r.created }));
    },
    async dropRequest(id) {
      const r = (await pool.query('delete from bd_requests where id = $1 returning *', [id])).rows[0];
      return r && { id: r.id, by: r.by_id, target: r.target_id, name: r.name, avatar: r.avatar, tag: r.tag || null };
    },
    async friendsOf(id) {
      return (await pool.query('select * from bd_friends where a = $1 or b = $1', [id])).rows.map((f) => ({ a: f.a, b: f.b, by: f.by_id, accepted: f.accepted }));
    },
    async setFriend(a, b, by, accepted) {
      await pool.query(`insert into bd_friends (a, b, by_id, accepted) values ($1, $2, $3, $4)
        on conflict (a, b) do update set by_id = $3, accepted = $4`, [a, b, by, accepted]);
    },
    async dropFriend(a, b) { await pool.query('delete from bd_friends where a = $1 and b = $2', [a, b]); },
  };
}

// ---------- пароли и токены ----------
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 32, (e, k) => (e ? no(e) : ok(k))));
async function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  return `s1$${salt.toString('base64')}$${(await scrypt(pw, salt)).toString('base64')}`;
}
async function checkPass(pw, stored) {
  const [v, salt, hash] = String(stored || '').split('$');
  if (v !== 's1') return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

let secret = null;
const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (s) => crypto.createHmac('sha256', secret).update(s).digest('base64url');
function makeToken(id) {
  const body = b64(JSON.stringify({ id, exp: Date.now() + TOKEN_DAYS * 864e5 }));
  return `${body}.${sign(body)}`;
}
function readToken(t) {
  const [body, sig] = String(t || '').split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return d.exp > Date.now() ? d.id : null; } catch { return null; }
}

// ---------- Google ----------
let googleClient = null;
async function verifyGoogle(credential) {
  if (!GOOGLE_CLIENT_ID) throw new HttpError(400, 'Вход через Google ещё не настроен');
  if (!googleClient) { const { OAuth2Client } = await import('google-auth-library'); googleClient = new OAuth2Client(GOOGLE_CLIENT_ID); }
  let p;
  try { p = (await googleClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID })).getPayload(); }
  catch { throw new HttpError(401, 'Google не подтвердил вход, попробуй ещё раз'); }
  if (!p?.sub) throw new HttpError(401, 'Google не подтвердил вход');
  return { googleId: p.sub, email: p.email_verified ? String(p.email).toLowerCase() : null, name: p.given_name || p.name || '' };
}

// ---------- защита от перебора паролей ----------
const tries = new Map(); // ip -> { n, t }
function limited(ip) {
  const now = Date.now(), r = tries.get(ip);
  if (!r || now - r.t > 10 * 60e3) { tries.set(ip, { n: 1, t: now }); return false; }
  return ++r.n > 20;
}

// ---------- коды входа на почту (Друзья ID) ----------
const SMTP_USER = (process.env.SMTP_USER || '').trim();
const SMTP_PASS = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
const mailOn = !!(SMTP_USER && SMTP_PASS);
let mailer = null;
async function sendCode(email, code) {
  if (!mailer) {
    const { default: nm } = await import('nodemailer');
    const port = Number(process.env.SMTP_PORT) || 465;
    mailer = nm.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } });
  }
  await mailer.sendMail({
    from: `"Друзья ID" <${SMTP_USER}>`, to: email,
    subject: `${code} — код входа в Друзья ID`,
    text: `Твой код для входа в «Бравл друзья»: ${code}\n\nОн работает 10 минут. Если ты не входил в игру, просто удали это письмо.`,
    html: `<div style="font-family:Arial,sans-serif;text-align:center;padding:24px"><h2 style="margin:0 0 8px">Друзья ID</h2>
      <p>Твой код для входа в «Бравл друзья»:</p><p style="font-size:36px;font-weight:900;letter-spacing:8px;margin:12px 0">${code}</p>
      <p style="color:#666">Он работает 10 минут. Если ты не входил в игру, просто удали это письмо.</p></div>`,
  });
}
const codes = new Map(); // почта -> { code, exp, tries, sent }

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

// ---------- API ----------
const cleanName = (n) => String(n || '').trim().slice(0, 16);
const cleanProgress = (p) => {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const s = JSON.stringify(p);
  return s.length > 20000 ? null : JSON.parse(s);
};
const roleOf = (u) => (u && isOwnerEmail(u.email) ? 'owner' : u?.role === 'dev' || u?.role === 'ok' ? u.role : null);
// тег: свой (его ставят разработчики) или выданный по номеру
const tagFor = (u) => (u.tag ? '#' + u.tag : tagOf(u.id));
const pub = (u) => ({ id: u.id, tag: tagFor(u), email: u.email, name: u.name, google: !!u.googleId, hasPassword: !!u.pass, progress: u.progress || {},
  role: roleOf(u), avatar: u.avatar || '' });
// что видят другие игроки: без почты и прогресса
const card = (u) => ({ id: u.id, tag: tagFor(u), name: u.name, avatar: u.avatar || '', role: roleOf(u) });
const needRole = (u, ...roles) => { if (!roles.includes(roleOf(u))) throw new HttpError(403, 'Это могут только разработчики'); };

export async function createAccounts() {
  const db = process.env.DATABASE_URL
    ? await pgStore(process.env.DATABASE_URL)
    : fileStore(path.join(process.env.DATA_DIR || 'data', 'accounts.json'));
  await db.init();
  secret = process.env.AUTH_SECRET || (await db.meta('secret', () => crypto.randomBytes(32).toString('base64')));
  console.log(`Аккаунты: хранятся в ${db.kind === 'postgres' ? 'базе Postgres' : 'файле (сотрётся при перезапуске на Render!)'}; Google ${GOOGLE_CLIENT_ID ? 'включён' : 'выключен'}`);

  const login = (u) => ({ token: makeToken(u.id), user: pub(u) });

  // найти игрока по тегу: сначала свои теги, потом выданные по номеру
  async function findTag(q) {
    const t = String(q).trim().toUpperCase().replace(/^#/, '');
    const own = await db.byTag(t);
    if (own) return own;
    const id = idOfTag(t);
    const u = id && (await db.byId(id));
    return u && !u.tag ? u : null;
  }
  // новый тег для игрока t: латиница и цифры, 3–12 знаков, не занят. Пустой — вернуть тег по номеру
  async function checkTag(raw, t) {
    const tag = String(raw).trim().toUpperCase().replace(/^#/, '');
    if (!tag || '#' + tag === tagOf(t.id)) return null;
    if (!/^[A-Z0-9]{3,12}$/.test(tag)) throw new HttpError(400, 'Тег: от 3 до 12 латинских букв и цифр');
    const other = await findTag(tag);
    if (other && other.id !== t.id) throw new HttpError(409, `Тег #${tag} уже занят`);
    const id = idOfTag(tag); // совпадает с чужим тегом по номеру, даже если тот игрок его сменил
    if (id && id !== t.id && (await db.byId(id))) throw new HttpError(409, `Тег #${tag} уже занят`);
    return tag;
  }
  // ---------- друзья: кто в сети и приглашения в бой (в памяти сервера) ----------
  const seen = new Map(); // id -> { t, battle }
  const invites = new Map(); // кому -> [{ from, t }]
  const INVITE_MS = 60e3, ONLINE_MS = 25e3, MAX_FRIENDS = 100;
  const pair = (x, y) => (x < y ? [x, y] : [y, x]);
  const fresh = (list) => list.filter((i) => Date.now() - i.t < INVITE_MS);
  const answers = new Map(); // кто звал -> [{ to, accept, t }] — чтобы позвавший узнал ответ
  async function friendState(user) {
    const rows = await db.friendsOf(user.id);
    const friends = [], incoming = [], outgoing = [];
    for (const f of rows) {
      const other = f.a === user.id ? f.b : f.a;
      const u = await db.byId(other);
      if (!u) continue;
      const c = card(u);
      if (f.accepted) {
        const s = seen.get(other);
        c.online = !!s && Date.now() - s.t < ONLINE_MS;
        c.battle = c.online && s.battle;
        friends.push(c);
      } else (f.by === user.id ? outgoing : incoming).push(c);
    }
    friends.sort((x, y) => (y.online - x.online) || String(x.name).localeCompare(String(y.name)));
    const inv = fresh(invites.get(user.id) || []);
    invites.set(user.id, inv);
    const invCards = [];
    for (const i of inv) { const u = await db.byId(i.from); if (u) invCards.push(card(u)); }
    const ans = answers.get(user.id) || [];
    answers.delete(user.id);
    const ansCards = [];
    for (const a of ans) { const u = await db.byId(a.to); if (u) ansCards.push({ ...card(u), accept: a.accept }); }
    return { friends, incoming, outgoing, invites: invCards, answers: ansCards };
  }
  async function friendRow(user, id) {
    const [a, b] = pair(user.id, Number(id));
    return (await db.friendsOf(user.id)).find((f) => f.a === a && f.b === b) || null;
  }

  const routes = {
    'GET /api/friends': async ({ user, query }) => {
      seen.set(user.id, { t: Date.now(), battle: query.get('s') === 'battle' });
      return friendState(user);
    },
    'GET /api/friends/find': async ({ user, query }) => {
      const t = await findTag(query.get('tag') || '');
      if (!t) throw new HttpError(404, 'Игрока с таким тегом нет. Проверь тег');
      const f = t.id === user.id ? null : await friendRow(user, t.id);
      const rel = t.id === user.id ? 'self' : !f ? null : f.accepted ? 'friend' : f.by === user.id ? 'sent' : 'incoming';
      return { player: card(t), rel };
    },
    'POST /api/friends/add': async ({ user, body }) => {
      const t = await findTag(body.tag || '');
      if (!t) throw new HttpError(404, 'Игрока с таким тегом нет. Проверь тег');
      if (t.id === user.id) throw new HttpError(400, 'Это твой собственный тег 🙂');
      const f = await friendRow(user, t.id);
      const [a, b] = pair(user.id, t.id);
      if (f?.accepted) throw new HttpError(409, `${t.name} уже у тебя в друзьях`);
      if (f && f.by !== user.id) { await db.setFriend(a, b, f.by, true); return { ...(await friendState(user)), msg: `Теперь вы с ${t.name} друзья!` }; }
      if (f) throw new HttpError(409, 'Заявка уже отправлена, ждём ответа');
      if ((await db.friendsOf(user.id)).length >= MAX_FRIENDS) throw new HttpError(400, `Больше ${MAX_FRIENDS} друзей нельзя`);
      await db.setFriend(a, b, user.id, false);
      return { ...(await friendState(user)), msg: `Заявка отправлена игроку ${t.name}` };
    },
    'POST /api/friends/answer': async ({ user, body }) => {
      const f = await friendRow(user, body.id);
      if (!f || f.accepted || f.by === user.id) throw new HttpError(404, 'Заявки уже нет');
      if (body.accept) await db.setFriend(f.a, f.b, f.by, true); else await db.dropFriend(f.a, f.b);
      return friendState(user);
    },
    'POST /api/friends/remove': async ({ user, body }) => {
      const f = await friendRow(user, body.id);
      if (f) await db.dropFriend(f.a, f.b);
      return friendState(user);
    },
    'POST /api/invite': async ({ user, body }) => {
      const f = await friendRow(user, body.id);
      if (!f?.accepted) throw new HttpError(403, 'Звать в бой можно только друзей');
      const to = Number(body.id);
      const list = fresh(invites.get(to) || []).filter((i) => i.from !== user.id);
      list.push({ from: user.id, t: Date.now() });
      invites.set(to, list);
      return { ok: true };
    },
    'POST /api/invite/answer': async ({ user, body }) => {
      const from = Number(body.from);
      invites.set(user.id, fresh(invites.get(user.id) || []).filter((i) => i.from !== from));
      const list = (answers.get(from) || []).filter((a) => Date.now() - a.t < INVITE_MS);
      list.push({ to: user.id, accept: !!body.accept, t: Date.now() });
      answers.set(from, list);
      return { ok: true };
    },

    'GET /api/config': async () => ({ googleClientId: GOOGLE_CLIENT_ID || null, durable: db.kind === 'postgres', mail: mailOn }),

    // Друзья ID, шаг 1: есть ли аккаунт с этой почтой и как в него входить
    'POST /api/check': async ({ body, ip }) => {
      if (limited(ip)) throw new HttpError(429, 'Слишком много попыток, подожди 10 минут');
      const email = String(body.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Проверь почту: похоже, в ней ошибка');
      const u = await db.byEmail(email);
      return { exists: !!u, password: !!u?.pass, google: !!u?.googleId, mail: mailOn };
    },

    // Друзья ID, шаг 2: код на почту
    'POST /api/code': async ({ body, ip }) => {
      if (!mailOn) throw new HttpError(400, 'Коды на почту пока не настроены, войди с паролем');
      if (limited(ip)) throw new HttpError(429, 'Слишком много попыток, подожди 10 минут');
      const email = String(body.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Проверь почту: похоже, в ней ошибка');
      const old = codes.get(email);
      if (old && Date.now() - old.sent < 30e3) {
        if (!body.again && old.exp > Date.now()) return { sent: true }; // уже отправлен, просто ждём
        throw new HttpError(429, 'Код уже отправлен, подожди полминуты');
      }
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      try { await sendCode(email, code); }
      catch (e) { console.error('почта', e.message); throw new HttpError(502, 'Не получилось отправить письмо, попробуй позже'); }
      codes.set(email, { code, exp: Date.now() + 10 * 60e3, tries: 0, sent: Date.now() });
      return { sent: true };
    },
    'POST /api/code/login': async ({ body }) => {
      const email = String(body.email || '').trim().toLowerCase();
      const c = codes.get(email);
      if (!c || c.exp < Date.now()) throw new HttpError(401, 'Код устарел, попроси новый');
      if (++c.tries > 5) { codes.delete(email); throw new HttpError(429, 'Слишком много ошибок, попроси новый код'); }
      if (String(body.code || '').replace(/\D/g, '') !== c.code) throw new HttpError(401, 'Неверный код');
      codes.delete(email);
      let u = await db.byEmail(email);
      if (!u) u = await db.create({ email, pass: null, name: cleanName(body.name) || 'Игрок', progress: cleanProgress(body.progress) || {} });
      return login(u);
    },

    'POST /api/register': async ({ body, ip }) => {
      if (limited(ip)) throw new HttpError(429, 'Слишком много попыток, подожди 10 минут');
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, 'Проверь почту: похоже, в ней ошибка');
      if (password.length < 6) throw new HttpError(400, 'Пароль слишком короткий: нужно хотя бы 6 символов');
      if (password.length > 200) throw new HttpError(400, 'Пароль слишком длинный');
      if (await db.byEmail(email)) throw new HttpError(409, 'Эта почта уже занята. Нажми «Войти»');
      const u = await db.create({ email, pass: await hashPass(password), name: cleanName(body.name) || 'Игрок', progress: cleanProgress(body.progress) || {} });
      return login(u);
    },

    'POST /api/login': async ({ body, ip }) => {
      if (limited(ip)) throw new HttpError(429, 'Слишком много попыток, подожди 10 минут');
      const email = String(body.email || '').trim().toLowerCase();
      const u = await db.byEmail(email);
      if (!u) throw new HttpError(401, 'Такой почты нет. Сначала зарегистрируйся');
      if (!u.pass) throw new HttpError(401, 'Этот аккаунт входит через Google. Нажми кнопку Google');
      if (!(await checkPass(String(body.password || ''), u.pass))) throw new HttpError(401, 'Неверный пароль');
      return login(u);
    },

    'POST /api/google': async ({ body }) => {
      const g = await verifyGoogle(String(body.credential || ''));
      let u = await db.byGoogle(g.googleId);
      if (!u && g.email) {
        // уже есть аккаунт с этой почтой — привязываем к нему Google.
        // Пароль сбрасываем: почту при регистрации никто не проверял, а Google подтвердил хозяина.
        u = await db.byEmail(g.email);
        if (u) { await db.update(u.id, { googleId: g.googleId, pass: null }); u.googleId = g.googleId; u.pass = null; }
      }
      if (!u) u = await db.create({ email: g.email, googleId: g.googleId, name: cleanName(body.name) || cleanName(g.name) || 'Игрок', progress: cleanProgress(body.progress) || {} });
      return login(u);
    },

    'GET /api/me': async ({ user }) => ({ user: pub(user) }),

    'POST /api/progress': async ({ user, body }) => {
      const progress = cleanProgress(body.progress);
      if (!progress) throw new HttpError(400, 'Слишком много данных');
      if (user.pin) {
        // ник или аватарку поменял разработчик: на сервере главнее, отдаём устройству
        progress.name2 = user.name; progress.avatar = user.avatar || '';
        await db.update(user.id, { progress, pin: false });
        return { ok: true, name: user.name, avatar: user.avatar || '' };
      }
      const patch = { progress };
      if (body.name != null) patch.name = cleanName(body.name) || 'Игрок';
      if (progress.avatar != null) patch.avatar = cleanAvatar(progress.avatar);
      await db.update(user.id, patch);
      return { ok: true };
    },

    // ---------- роли ----------
    'GET /api/players': async ({ user, query }) => {
      needRole(user, 'owner', 'dev');
      const q = String(query.get('q') || '').trim().slice(0, 30);
      if (q.startsWith('#') || /^[A-Z0-9]{3,12}$/i.test(q)) {
        const u = await findTag(q);
        if (u || q.startsWith('#')) return { players: u ? [card(u)] : [] };
      }
      return { players: (await db.search(q, 30)).map(card) };
    },

    // выдать или снять роль. Главный — кому угодно любую; разработчик — только «авторизованный»
    'POST /api/role': async ({ user, body }) => {
      needRole(user, 'owner', 'dev');
      const t = await db.byId(Number(body.id));
      if (!t) throw new HttpError(404, 'Нет такого игрока');
      if (t.id === user.id) throw new HttpError(400, 'Себе роль менять нельзя');
      const role = body.role === 'dev' || body.role === 'ok' ? body.role : null;
      if (roleOf(t) === 'owner') throw new HttpError(403, 'Главного разработчика менять нельзя');
      if (roleOf(user) === 'dev' && (role === 'dev' || roleOf(t) === 'dev')) throw new HttpError(403, 'Разработчиков назначает только главный разработчик');
      await db.update(t.id, { role });
      return { player: card({ ...t, role }) };
    },

    // поменять чужой ник или аватарку. Главный — сразу, разработчик — через запрос главному
    'POST /api/player': async ({ user, body }) => {
      needRole(user, 'owner', 'dev');
      const t = await db.byId(Number(body.id));
      if (!t) throw new HttpError(404, 'Нет такого игрока');
      const name = body.name != null ? cleanName(body.name) || 'Игрок' : t.name;
      const avatar = body.avatar != null ? cleanAvatar(body.avatar) : t.avatar || '';
      const tag = body.tag != null ? await checkTag(body.tag, t) : t.tag || null;
      if (roleOf(user) !== 'owner' && t.id !== user.id) {
        if (roleOf(t) === 'owner') throw new HttpError(403, 'Профиль главного разработчика менять нельзя');
        await db.addRequest({ by: user.id, target: t.id, name, avatar, tag });
        return { pending: true };
      }
      await db.update(t.id, { name, avatar, tag, pin: t.id !== user.id });
      return { player: card({ ...t, name, avatar, tag }) };
    },

    'GET /api/requests': async ({ user }) => {
      needRole(user, 'owner');
      const out = [];
      for (const r of await db.requests()) {
        const [by, t] = [await db.byId(r.by), await db.byId(r.target)];
        if (by && t) out.push({ id: r.id, by: card(by), target: card(t), name: r.name, avatar: r.avatar || '', tag: r.tag ? '#' + r.tag : card(t).tag });
      }
      return { requests: out };
    },
    'POST /api/requests/answer': async ({ user, body }) => {
      needRole(user, 'owner');
      const r = await db.dropRequest(Number(body.id));
      if (!r) throw new HttpError(404, 'Запрос уже обработан');
      if (body.ok) {
        const t = await db.byId(r.target);
        const tag = r.tag ? await checkTag(r.tag, t) : t?.tag || null; // тег мог занять кто-то другой
        await db.update(r.target, { name: cleanName(r.name) || 'Игрок', avatar: cleanAvatar(r.avatar), tag, pin: true });
      }
      return { ok: true };
    },
  };
  const needUser = new Set(['GET /api/me', 'POST /api/progress', 'GET /api/players', 'POST /api/role', 'POST /api/player',
    'GET /api/requests', 'POST /api/requests/answer', 'GET /api/friends', 'GET /api/friends/find', 'POST /api/friends/add', 'POST /api/friends/answer',
    'POST /api/friends/remove', 'POST /api/invite', 'POST /api/invite/answer']);

  // роль по токену — для значка над бойцом в онлайн-бою
  handle.roleForToken = async (t) => { const id = readToken(t); return id != null ? roleOf(await db.byId(id)) : null; };
  return handle;

  // обработчик для http-сервера; возвращает false, если запрос не к /api/
  async function handle(req, res) {
    const url = req.url.split('?')[0];
    if (!url.startsWith('/api/')) return false;
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    const key = `${req.method} ${url}`;
    const fn = routes[key];
    if (!fn) { send(404, { error: 'Нет такого адреса' }); return true; }
    try {
      let body = {};
      if (req.method === 'POST') {
        let raw = '';
        for await (const ch of req) { raw += ch; if (raw.length > 64e3) throw new HttpError(413, 'Слишком много данных'); }
        try { body = JSON.parse(raw || '{}') || {}; } catch { throw new HttpError(400, 'Плохой запрос'); }
      }
      let user = null;
      if (needUser.has(key)) {
        const id = readToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
        user = id != null && (await db.byId(id));
        if (!user) throw new HttpError(401, 'Нужно войти заново');
      }
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const query = new URLSearchParams(req.url.split('?')[1] || '');
      send(200, await fn({ body, user, ip, query }));
    } catch (e) {
      if (e instanceof HttpError) send(e.code, { error: e.message });
      else { console.error('api', key, e); send(500, { error: 'Ошибка на сервере, попробуй позже' }); }
    }
    return true;
  }
}
