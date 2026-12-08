// 本地 API 代理：浏览器 → 这里 → 阿里云 TTS / DeepSeek。
// 存在的理由：浏览器的 WebSocket 不能带 Authorization 头，fetch 直连又会 CORS；
// 而且密钥不该出现在前端代码里。这里跑在 Vite 的 Node 进程内，密钥只留在服务端。
import { randomUUID } from 'node:crypto';
import { KEYS, TTS } from './keys.mjs';

const TTS_WS = 'wss://dashscope.aliyuncs.com/api-ws/v1/inference';
const TTS_TIMEOUT = 20000;
const CHAT_TIMEOUT = 15000;

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function once(res) {
  let done = false;
  return (status, body, headers = {}) => {
    if (done || res.writableEnded) return;
    done = true;
    res.statusCode = status;
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.end(body);
  };
}

// —— 千问 TTS：WebSocket  duplex 协议，收集二进制音频，完成后回 mp3 ——
function synthesize(text, actor) {
  return new Promise((resolve, reject) => {
    const voice = TTS.voices[actor] || TTS.voices.fox;
    const taskId = randomUUID();
    const chunks = [];
    let bytes = 0;
    let started = false;
    let settled = false;
    let ws;
    const pending = new Set(); // Blob.arrayBuffer() 是异步的，收尾前要等它们落袋
    const collect = async (data) => {
      const ab = data instanceof Blob ? await data.arrayBuffer() : data;
      const buf = Buffer.from(ab);
      chunks.push(buf);
      bytes += buf.length;
    };
    const finish = async (err) => {
      if (settled) return;
      settled = true;
      await Promise.allSettled([...pending]);
      clearTimeout(timer);
      try { ws?.close(); } catch { /* 连接可能已经断了 */ }
      if (err) reject(err); else resolve(Buffer.concat(chunks));
    };
    const timer = setTimeout(() => finish(new Error('tts timeout')), TTS_TIMEOUT);

    try {
      ws = new WebSocket(TTS_WS, { headers: { Authorization: `Bearer ${KEYS.qwenTts}` } });
    } catch (e) { finish(e); return; }

    ws.onopen = () => {
      ws.send(JSON.stringify({
        header: { action: 'run-task', task_id: taskId, streaming: 'duplex' },
        payload: {
          task_group: 'audio', task: 'tts', function: 'SpeechSynthesizer', model: TTS.model,
          parameters: {
            text_type: 'PlainText', voice, format: TTS.format, sample_rate: TTS.sampleRate,
            volume: 50, rate: 1, pitch: 1, enable_ssml: false
          },
          input: {}
        }
      }));
    };

    ws.onmessage = (event) => {
      const data = event.data;
      if (typeof data !== 'string') {
        // Node 的 WebSocket 把二进制帧给成 Blob；收尾前用 pending 等它落袋
        const p = collect(data).catch(() => {});
        pending.add(p);
        p.finally(() => pending.delete(p));
        return;
      }
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      const ev = msg.header?.event;
      if (ev === 'task-started' && !started) {
        started = true;
        ws.send(JSON.stringify({
          header: { action: 'continue-task', task_id: taskId, streaming: 'duplex' },
          payload: { input: { text } }
        }));
        ws.send(JSON.stringify({
          header: { action: 'finish-task', task_id: taskId, streaming: 'duplex' },
          payload: { input: {} }
        }));
      } else if (ev === 'task-finished') {
        finish(null);
      } else if (ev === 'task-failed' || msg.header?.code || msg.header?.error_code) {
        finish(new Error(msg.header?.error_message || msg.header?.error_code || 'tts failed'));
      }
    };

    ws.onerror = () => finish(new Error('tts websocket error'));
    ws.onclose = () => {
      // 服务端有时候先关连接却没发 task-finished：收到音频就当成功
      if (!settled && bytes > 0) finish(null);
    };
  });
}

export function ttsHandler(req, res) {
  const send = once(res);
  if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'POST only' }); return; }
  readJson(req).then(async (body) => {
    const text = String(body?.text || '').trim().slice(0, 500);
    if (!text) { send(400, JSON.stringify({ ok: false, error: 'empty text' }), { 'Content-Type': 'application/json' }); return; }
    try {
      const mp3 = await synthesize(text, body.actor);
      if (!mp3.length) { send(502, JSON.stringify({ ok: false, error: 'no audio' }), { 'Content-Type': 'application/json' }); return; }
      send(200, mp3, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
    } catch (e) {
      send(502, JSON.stringify({ ok: false, error: String(e?.message || e) }), { 'Content-Type': 'application/json' });
    }
  }).catch((e) => send(400, JSON.stringify({ ok: false, error: String(e?.message || e) }), { 'Content-Type': 'application/json' }));
}

// —— DeepSeek：OpenAI 兼容的 chat/completions ——
export function chatHandler(req, res) {
  const send = once(res);
  if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'POST only' }); return; }
  readJson(req).then(async (body) => {
    // 只留最近 12 条对话，但 system 一定要保下来：聊上十几句以后，
    // 人设和规则一旦被切掉，模型就开始脱离角色胡说。
    const rawMessages = Array.isArray(body?.messages) ? body.messages : null;
    const messages = rawMessages?.length
      ? [
        ...rawMessages.filter((m) => m?.role === 'system'),
        ...rawMessages.filter((m) => m?.role !== 'system').slice(-12)
      ]
      : null;
    if (!messages?.length) { send(400, JSON.stringify({ ok: false, error: 'empty messages' }), { 'Content-Type': 'application/json' }); return; }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), CHAT_TIMEOUT);
      let upstream;
      try {
        upstream = await fetch('https://api.deepseek.com/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEYS.deepseek}` },
          body: JSON.stringify({ model: 'deepseek-chat', messages, stream: false, max_tokens: 160, temperature: 0.9 }),
          signal: ctrl.signal
        });
      } finally { clearTimeout(timer); }
      if (!upstream.ok) {
        send(502, JSON.stringify({ ok: false, error: `deepseek ${upstream.status}` }), { 'Content-Type': 'application/json' });
        return;
      }
      const data = await upstream.json();
      const reply = String(data?.choices?.[0]?.message?.content || '').trim();
      send(200, JSON.stringify({ ok: true, reply }), { 'Content-Type': 'application/json; charset=utf-8' });
    } catch (e) {
      send(502, JSON.stringify({ ok: false, error: String(e?.message || e) }), { 'Content-Type': 'application/json' });
    }
  }).catch((e) => send(400, JSON.stringify({ ok: false, error: String(e?.message || e) }), { 'Content-Type': 'application/json' }));
}
