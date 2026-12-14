// Аккаунты игроков: регистрация по почте с паролем и вход через Google.
// Где хранятся:
//   DATABASE_URL задан  → база Postgres (например, бесплатная Neon). Аккаунты не пропадают.
//   DATABASE_URL не задан → файл data/accounts.json. На бесплатном Render он стирается при каждом перезапуске.
// Переменные окружения:
//   DATABASE_URL      — адрес базы Postgres
//   GOOGLE_CLIENT_ID  — ID клиента OAuth из Google Cloud (без него кнопки Google нет)
//   AUTH_SECRET       — секрет для токенов входа (если нет — создаётся сам и хранится в базе)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const TOKEN_DAYS = 180;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- хранилище ----------
// user: { id, email, pass, googleId, name, progress, created }
function fileStore(file) {
  let data = { seq: 0, users: [], meta: {} };
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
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
    async create(u) { const n = { ...u, id: ++data.seq, created: Date.now() }; data.users.push(n); save(); return copy(n); },
    async update(id, patch) { const u = data.users.find((x) => x.id === id); if (u) { Object.assign(u, patch); save(); } },
    async meta(k, make) { if (data.meta[k] == null) { data.meta[k] = make(); save(); } return data.meta[k]; },
  };
}

async function pgStore(url) {
  const { default: pg } = await import('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 4 });
  const row = (r) => r && { id: r.id, email: r.email, pass: r.pass, googleId: r.google_id, name: r.name, progress: r.progress || {}, created: +r.created };
  const one = async (sql, args) => row((await pool.query(sql, args)).rows[0]);
  return {
    kind: 'postgres',
    async init() {
      await pool.query(`create table if not exists bd_users (
        id serial primary key, email text unique, pass text, google_id text unique,
        name text not null default 'Игрок', progress jsonb not null default '{}', created timestamptz not null default now())`);
      await pool.query('create table if not exists bd_meta (k text primary key, v text not null)');
    },
    byEmail: (e) => one('select * from bd_users where email = $1', [e]),
    byGoogle: (g) => one('select * from bd_users where google_id = $1', [g]),
    byId: (id) => one('select * from bd_users where id = $1', [id]),
    create: (u) => one('insert into bd_users (email, pass, google_id, name, progress) values ($1, $2, $3, $4, $5) returning *',
      [u.email ?? null, u.pass ?? null, u.googleId ?? null, u.name, JSON.stringify(u.progress || {})]),
    async update(id, p) {
      const cols = { email: 'email', pass: 'pass', googleId: 'google_id', name: 'name', progress: 'progress' };
      const keys = Object.keys(p).filter((k) => cols[k]);
      if (!keys.length) return;
      await pool.query(`update bd_users set ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')} where id = $1`,
        [id, ...keys.map((k) => (k === 'progress' ? JSON.stringify(p[k]) : p[k]))]);
    },
    async meta(k, make) {
      await pool.query('insert into bd_meta (k, v) values ($1, $2) on conflict (k) do nothing', [k, make()]);
      return (await pool.query('select v from bd_meta where k = $1', [k])).rows[0].v;
    },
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

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

// ---------- API ----------
const cleanName = (n) => String(n || '').trim().slice(0, 16);
const cleanProgress = (p) => {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const s = JSON.stringify(p);
  return s.length > 20000 ? null : JSON.parse(s);
};
const pub = (u) => ({ id: u.id, email: u.email, name: u.name, google: !!u.googleId, hasPassword: !!u.pass, progress: u.progress || {} });

export async function createAccounts() {
  const db = process.env.DATABASE_URL
    ? await pgStore(process.env.DATABASE_URL)
    : fileStore(path.join(process.env.DATA_DIR || 'data', 'accounts.json'));
  await db.init();
  secret = process.env.AUTH_SECRET || (await db.meta('secret', () => crypto.randomBytes(32).toString('base64')));
  console.log(`Аккаунты: хранятся в ${db.kind === 'postgres' ? 'базе Postgres' : 'файле (сотрётся при перезапуске на Render!)'}; Google ${GOOGLE_CLIENT_ID ? 'включён' : 'выключен'}`);

  const login = (u) => ({ token: makeToken(u.id), user: pub(u) });
  const routes = {
    'GET /api/config': async () => ({ googleClientId: GOOGLE_CLIENT_ID || null, durable: db.kind === 'postgres' }),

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
      const patch = { progress };
      if (body.name != null) patch.name = cleanName(body.name) || 'Игрок';
      await db.update(user.id, patch);
      return { ok: true };
    },
  };
  const needUser = new Set(['GET /api/me', 'POST /api/progress']);

  // обработчик для http-сервера; возвращает false, если запрос не к /api/
  return async function handle(req, res) {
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
      send(200, await fn({ body, user, ip }));
    } catch (e) {
      if (e instanceof HttpError) send(e.code, { error: e.message });
      else { console.error('api', key, e); send(500, { error: 'Ошибка на сервере, попробуй позже' }); }
    }
    return true;
  };
}
