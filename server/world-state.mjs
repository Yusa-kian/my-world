import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';

// 世界状态：关系、恋爱事件、Fox 自主状态。
// 这是本地开发/预览服务器上的持久层；静态部署时前端会回退到 localStorage。
export function createWorldStore(file) {
  let data = {};
  try { data = JSON.parse(readFileSync(file, 'utf8')) || {}; } catch { data = {}; }
  let writeTimer = 0;
  function persist() {
    if (writeTimer) return;
    writeTimer = setTimeout(() => {
      writeTimer = 0;
      try {
        mkdirSync(path.dirname(file), { recursive: true });
        if (Array.isArray(data?.romance?.history) && data.romance.history.length > 24) {
          data.romance.history = data.romance.history.slice(-24);
        }
        const tmp = `${file}.tmp`;
        writeFileSync(tmp, JSON.stringify(data, null, 2));
        renameSync(tmp, file);
      } catch (e) { console.error('[world-state] persist failed:', e?.message || e); }
    }, 120);
    writeTimer.unref?.();
  }
  function merge(target, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return target;
    const out = target && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = merge(out[k], v);
      else out[k] = v;
    }
    return out;
  }
  return {
    read: () => data,
    patch(patch) { data = merge(data, patch); persist(); return data; },
    flush() { if (writeTimer) { clearTimeout(writeTimer); writeTimer = 0; } try { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 2)); } catch {} }
  };
}

function readBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (chunk) => { size += chunk.length; if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; } chunks.push(chunk); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

export function worldStateHandler(store) {
  return async (req, res, next) => {
    const pathname = String(req.url || '').split('?')[0];
    if (pathname !== '/api/world/state' && pathname !== '/api/world/state/') return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET') { res.statusCode = 200; res.end(JSON.stringify({ ok: true, state: store.read() })); return; }
    if (req.method !== 'POST') { res.statusCode = 405; res.end(JSON.stringify({ ok: false, error: 'POST only' })); return; }
    try {
      const body = await readBody(req);
      const state = store.patch(body?.state && typeof body.state === 'object' ? body.state : body);
      res.statusCode = 200; res.end(JSON.stringify({ ok: true, state }));
    } catch (e) {
      res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: String(e?.message || e) }));
    }
  };
}
