// Сервер «Бравл друзья»: раздаёт файлы игры и ведёт матч по WebSocket.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGame, TICK } from './shared/game.js';
import { createAccounts } from './accounts.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

// ---------- статика ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const MOUNTS = [
  ['/shared/', path.join(ROOT, 'shared')],
  ['/vendor/three/', path.join(ROOT, 'node_modules/three')],
  ['/', path.join(ROOT, 'public')],
];
const api = await createAccounts();
const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/') && (await api(req, res))) return;
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') url = '/index.html';
  for (const [prefix, dir] of MOUNTS) {
    if (!url.startsWith(prefix)) continue;
    const file = path.join(dir, url.slice(prefix.length));
    if (!file.startsWith(dir)) break;
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404); res.end('Not found');
});

// ---------- матч ----------
const game = createGame();
const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  const c = game.connect((msg) => { if (ws.readyState === 1) ws.send(msg); });
  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m?.t === 'join') {
      // значок у ника даёт только сервер: смотрим роль по токену входа
      const token = m.token; delete m.token; delete m.rl;
      try { m.rl = token ? await api.roleForToken(token) : null; } catch {}
    }
    try { c.message(m); } catch {}
  });
  ws.on('close', () => c.close());
});
setInterval(() => game.tick(), TICK * 1000);

server.listen(PORT, () => console.log(`Бравл друзья: http://localhost:${PORT}`));
