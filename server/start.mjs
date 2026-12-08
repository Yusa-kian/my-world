import http from 'node:http';
import path from 'node:path';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ttsHandler, chatHandler } from './api.mjs';
import { createWorldStore, worldStateHandler } from './world-state.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const store = createWorldStore(path.join(root, 'data', 'world-state.json'));
const stateHandler = worldStateHandler(store);
const token = String(process.env.MY_WORLD_ACCESS_TOKEN || '').trim();
const port = Number(process.env.PORT || process.env.MY_WORLD_PORT || 8780);
// 没设访问令牌就只在回环地址上开，绝不把"谁都能改恋爱存档、谁都能刷你的 AI 额度"
// 的服务默认摆到公网上。确实要开放时显式设 MY_WORLD_ALLOW_OPEN=1。
const allowOpen = String(process.env.MY_WORLD_ALLOW_OPEN || '') === '1';
const host = process.env.HOST || (token || allowOpen ? '0.0.0.0' : '127.0.0.1');
const cookieName = 'my_world_access';
let liveSeq = 0;
const liveQueue = [];
const serverStartedAt = Date.now();
const opsLogs = [];
function recordLog(entry) {
  opsLogs.push({ at: new Date().toISOString(), ...entry });
  if (opsLogs.length > 200) opsLogs.shift();
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2'
};

function cookieValue(req) {
  const raw = String(req.headers.cookie || '');
  for (const item of raw.split(';')) {
    const [key, ...rest] = item.trim().split('=');
    if (key === cookieName) return rest.join('=');
  }
  return '';
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

function authorized(req, url) {
  if (!token) return true;
  if (cookieValue(req) === token) return true;
  if (url.searchParams.get('token') === token) return true;
  return false;
}


function sendFile(res, file, req) {
  const ext = path.extname(file).toLowerCase();
  const stat = statSync(file);
  res.statusCode = 200;
  res.setHeader('content-type', MIME[ext] || 'application/octet-stream');
  res.setHeader('content-length', stat.size);
  res.setHeader('cache-control', ext === '.html' ? 'no-cache' : 'public, max-age=3600');
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file).pipe(res);
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (!authorized(req, url)) {
    if (url.pathname.startsWith('/api/')) return json(res, 401, { ok: false, error: 'ACCESS_TOKEN_REQUIRED' });
    res.statusCode = 401;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<!doctype html><meta charset="utf-8"><title>需要访问令牌</title><body style="font:16px system-ui;padding:40px"><h1>需要访问令牌</h1><p>请使用带 <code>?token=...</code> 的完整地址打开。</p></body>');
    return;
  }

  if (url.searchParams.has('token') && req.method === 'GET' && !url.pathname.startsWith('/api/')) {
    // 首次带 token 打开页面后写 cookie；后续资源请求不再需要 query。
    res.setHeader('set-cookie', `${cookieName}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
  }

  if (url.pathname === '/api/tts') { ttsHandler(req, res); return; }
  if (url.pathname === '/api/chat') { chatHandler(req, res); return; }
  if (url.pathname === '/api/world/state' || url.pathname === '/api/world/state/') {
    stateHandler(req, res, () => json(res, 404, { ok: false, error: 'NOT_FOUND' }));
    return;
  }
  if (url.pathname === '/api/health') { json(res, 200, { ok: true, service: 'my-world', hasTts: true, hasChat: true }); return; }
  if (url.pathname === '/api/log') {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' });
    readJsonBody(req, 16 * 1024).then((body) => {
      recordLog({
        level: String(body?.level || 'info').slice(0, 16),
        source: String(body?.source || 'client').slice(0, 32),
        message: String(body?.message || '').slice(0, 300)
      });
      return json(res, 200, { ok: true, count: opsLogs.length });
    }).catch((e) => json(res, 400, { ok: false, error: String(e?.message || e) }));
    return;
  }
  if (url.pathname === '/api/status') {
    const s = store.read() || {};
    return json(res, 200, {
      ok: true,
      uptimeSec: Math.round((Date.now() - serverStartedAt) / 1000),
      world: {
        schemaVersion: s.schemaVersion || 1,
        clock: s.clock || null,
        relationship: s.relationship || null,
        romanceStage: s.romance?.stage || null,
        dates: s.romance?.dates || 0,
        impressions: s.impressions || null,
        plans: s.plans || null
      },
      recentLogs: opsLogs.slice(-30)
    });
  }
  if (url.pathname === '/api/live/push') {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' });
    readJsonBody(req).then((body) => {
      const msg = {
        user: String(body?.user || body?.nickname || '观众').slice(0, 40),
        text: String(body?.text || '').slice(0, 500),
        gift: body?.gift ? String(body.gift).slice(0, 80) : null,
        value: Math.max(0, Math.round(Number(body?.value) || 0)),
        type: String(body?.type || (body?.gift ? 'gift' : 'danmaku')),
        at: Date.now(),
        seq: ++liveSeq
      };
      if (!msg.text && !msg.gift && !['viewers', 'stats'].includes(msg.type)) return json(res, 400, { ok: false, error: 'EMPTY_MESSAGE' });
      liveQueue.push(msg);
      if (liveQueue.length > 200) liveQueue.shift();
      return json(res, 200, { ok: true, seq: msg.seq });
    }).catch((error) => json(res, 400, { ok: false, error: String(error?.message || error) }));
    return;
  }
  if (url.pathname === '/api/live/events') {
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    return json(res, 200, { ok: true, cursor: liveSeq, events: liveQueue.filter((msg) => msg.seq > after) });
  }

  // 畸形 URL（如 /%E0%A4%A）会让 decodeURIComponent 同步抛错，
  // 没接住就是整个 Node 进程退出——一个陌生请求就能把服务打死。
  let rel;
  try {
    rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    res.statusCode = 400; res.end('bad path'); return;
  }
  const target = path.resolve(dist, rel || 'index.html');
  if (!target.startsWith(dist + path.sep) && target !== dist) {
    res.statusCode = 403; res.end('Forbidden'); return;
  }
  const exists = existsSync(target) && statSync(target).isFile();
  // 资源缺失必须返回 404，不能把 index.html 当 CSS/GLB 发出去，
  // 否则样式和模型都会静默变成白屏/占位。
  if (!exists && /^\/assets\//.test(url.pathname)) { res.statusCode = 404; res.end('asset not found'); return; }
  const file = exists ? target : path.join(dist, 'index.html');
  if (!existsSync(file)) { res.statusCode = 404; res.end('dist not found'); return; }
  sendFile(res, file, req);
});

server.listen(port, host, () => {
  console.log(`my-world listening ${host}:${port}${token ? ' (token required)' : ' (no token)'}`);
});
