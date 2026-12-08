// 主观印象层：每个人心里各自存一份"我眼中的对方"。
//
// 真实感情是不对称的：Fox 可能已经很想靠近，Rora 可能还在观察；
// 聊完一次天，两个人在意的点也不一样。
// 以前只有一条共享的好感数值，聊完就忘。这里让每次真正说过话之后，
// 双方各自更新对彼此的印象、记住聊过什么、留下还没说完的念头，并随世界存档持久化。
//
// 红线：Rora 的印象字段绝对物理隔离直播相关词汇，不碰任何观众/弹幕/礼物。
import { patchWorldState } from './world-state.js';

const FORBIDDEN_RORA = /观众|弹幕|礼物|直播|进场|AI|模型|系统/g;
const FORBIDDEN_FOX = /AI|模型|系统/g;

const SYSTEM = `你在记录夜航镇两个住民聊完天之后，各自心里的真实想法与对彼此的印象变化。
Rora：24 岁，镇上咖啡馆帮工，温和但不软，冷幽默，观察力好，不轻易让人进入自己的生活。
Fox：住在镇上的小狐狸，用电脑设计家具，话不多，先听后说。

规则：
1. 只输出一个 JSON 对象，不要 Markdown、不要解释、不要多余文字。
2. 字段：
   - foxSummary: Fox 此刻对 Rora 的印象（不超过 28 个汉字，口语具体）
   - foxShift: 整数 -3 到 +3，这次对话让 Fox 对 Rora 的好感/靠近意愿怎么变（平淡聊完就是 0 或 1，冷淡/误会可以是负数）
   - foxLastTalk: Fox 记住刚才聊了什么（不超过 28 个汉字）
   - foxOpenThread: Fox 心里还挂着的一件没说完的事或约定，没有就空串 ""（不超过 24 个汉字）
   - roraSummary: Rora 此刻对 Fox 的印象（不超过 28 个汉字，口语具体）
   - roraShift: 整数 -3 到 +3，这次对话让 Rora 对 Fox 的信任/靠近意愿怎么变（她更慢热，不要轻易给 +3）
   - roraLastTalk: Rora 记住刚才聊了什么（不超过 28 个汉字）
   - roraOpenThread: Rora 心里还挂着的一件事或顾虑，没有就空串 ""（不超过 24 个汉字）
3. 两人感受可以不对称：比如 Fox 觉得挺开心(+2)，Rora 只是觉得还好(0)或有点犹豫(-1)。
4. 绝对不要提 AI、模型、系统、直播、观众、弹幕、礼物。`;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function cleanText(text, max, forRora = false) {
  return String(text || '')
    .replace(/^["“”'‘’\s]+|["“”'‘’\s]+$/g, '')
    .replace(forRora ? FORBIDDEN_RORA : FORBIDDEN_FOX, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function parseResult(raw) {
  if (!raw) return null;
  const text = String(raw).replace(/```(?:json)?/gi, '').trim();
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let obj;
  try { obj = JSON.parse(match[0]); } catch { return null; }
  if (!obj || typeof obj !== 'object') return null;
  const shift = (v) => clamp(Math.round(Number(v) || 0), -3, 3);
  return {
    foxSummary: cleanText(obj.foxSummary, 32, false),
    foxShift: shift(obj.foxShift),
    foxLastTalk: cleanText(obj.foxLastTalk, 32, false),
    foxOpenThread: cleanText(obj.foxOpenThread, 28, false),
    roraSummary: cleanText(obj.roraSummary, 32, true),
    roraShift: shift(obj.roraShift),
    roraLastTalk: cleanText(obj.roraLastTalk, 32, true),
    roraOpenThread: cleanText(obj.roraOpenThread, 28, true)
  };
}

function defaultState() {
  return {
    fox: {
      summary: '街角咖啡馆的帮工，话不多，看着挺独立。',
      warmth: 0,
      lastTalk: '',
      openThread: '',
      talks: 0,
      updatedDay: ''
    },
    rora: {
      summary: '镇上用电脑做家具设计的小狐狸，安静，不太爱凑热闹。',
      warmth: 0,
      lastTalk: '',
      openThread: '',
      talks: 0,
      updatedDay: ''
    }
  };
}

function warmthLabel(w) {
  if (w >= 45) return '很在意对方';
  if (w >= 20) return '有好感，愿意多待一会儿';
  if (w >= 6) return '觉得相处舒服';
  if (w <= -20) return '有点防备，想保持距离';
  if (w <= -6) return '略微疏离';
  return '平常心，还在观察';
}

export function createImpressions({ enabled = true, fetcher = null, dayProvider = null, onShift = null, onMemory = null } = {}) {
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);
  const DAY = () => (typeof dayProvider === 'function' ? dayProvider() : '');

  let data = defaultState();
  let saveTimer = 0;
  let lastError = null;
  let updates = 0;
  let busy = false;

  function snapshot() {
    return {
      fox: { ...data.fox },
      rora: { ...data.rora }
    };
  }

  function save(force = false) {
    if (force) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
      patchWorldState({ impressions: snapshot() });
      return;
    }
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      patchWorldState({ impressions: snapshot() });
    }, 350);
    saveTimer.unref?.();
  }

  function hydrate(raw) {
    if (!raw || typeof raw !== 'object') return snapshot();
    for (const key of ['fox', 'rora']) {
      const src = raw[key];
      if (!src || typeof src !== 'object') continue;
      const isRora = key === 'rora';
      if (typeof src.summary === 'string' && src.summary.trim()) {
        data[key].summary = cleanText(src.summary, 32, isRora) || data[key].summary;
      }
      if (Number.isFinite(Number(src.warmth))) {
        data[key].warmth = clamp(Math.round(Number(src.warmth)), -100, 100);
      }
      if (typeof src.lastTalk === 'string') {
        data[key].lastTalk = cleanText(src.lastTalk, 32, isRora);
      }
      if (typeof src.openThread === 'string') {
        data[key].openThread = cleanText(src.openThread, 28, isRora);
      }
      if (Number.isFinite(Number(src.talks))) {
        data[key].talks = Math.max(0, Math.floor(Number(src.talks)));
      }
      if (typeof src.updatedDay === 'string') {
        data[key].updatedDay = src.updatedDay;
      }
    }
    return snapshot();
  }

  // 返回某一方"自己眼里的对方"：只给本人，不把对方私密想法透过去。
  function view(who = 'fox') {
    const key = who === 'rora' ? 'rora' : 'fox';
    const v = data[key];
    return {
      summary: v.summary,
      warmth: v.warmth,
      attitude: warmthLabel(v.warmth),
      lastTalk: v.lastTalk,
      openThread: v.openThread,
      talks: v.talks
    };
  }

  // 生活大脑每次输出 feeling（closer / pause）时，轻微沉淀进该角色自己的主观温度。
  function noteFeeling(who, feeling) {
    const key = who === 'rora' ? 'rora' : 'fox';
    if (feeling === 'closer') {
      data[key].warmth = clamp(data[key].warmth + 1, -100, 100);
      data[key].updatedDay = DAY();
      save();
    } else if (feeling === 'pause') {
      data[key].warmth = clamp(data[key].warmth - 2, -100, 100);
      data[key].updatedDay = DAY();
      save();
    }
  }

  // 一次真正说完的对话结束后，提炼双方各自的印象与记住的内容。
  async function afterTalk({ lines = [], speakers = [], relationship = null, romance = null, period = '', weather = null } = {}) {
    if (!enabled || busy) return null;
    const validLines = [];
    for (let i = 0; i < lines.length; i += 1) {
      const text = cleanText(lines[i], 64, true);
      if (!text || text === '……') continue;
      const who = speakers[i] === 'fox' ? 'FOX' : 'RORA';
      validLines.push(`${who}: ${text}`);
    }
    if (validLines.length < 2) return null;

    const f = getFetch();
    if (!f) { lastError = 'no-fetch'; return null; }
    busy = true;
    try {
      const context = [
        period ? `时段：${period}` : '',
        weather?.raining ? '在下雨' : '',
        relationship?.levelName ? `当前关系：${relationship.levelName}` : '',
        romance?.pendingConflict ? '两人有未解开的心结' : '',
        `Fox 此前对 Rora 的印象：${data.fox.summary}（温度 ${data.fox.warmth}）`,
        `Rora 此前对 Fox 的印象：${data.rora.summary}（温度 ${data.rora.warmth}）`
      ].filter(Boolean).join('；');

      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
      let res;
      try {
        res = await f('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content: `${context}\n\n刚才的对话：\n${validLines.join('\n')}\n\n请输出 JSON。` }
            ]
          }),
          signal: ctrl?.signal
        });
      } finally { if (timer) clearTimeout(timer); }
      if (!res.ok) { lastError = `http-${res.status}`; return null; }
      const body = await res.json();
      const parsed = parseResult(body?.reply);
      if (!parsed) { lastError = 'unparsed'; return null; }

      const today = DAY();
      if (parsed.foxSummary) data.fox.summary = parsed.foxSummary;
      data.fox.warmth = clamp(data.fox.warmth + parsed.foxShift, -100, 100);
      if (parsed.foxLastTalk) data.fox.lastTalk = parsed.foxLastTalk;
      data.fox.openThread = parsed.foxOpenThread;
      data.fox.talks += 1;
      data.fox.updatedDay = today;

      if (parsed.roraSummary) data.rora.summary = parsed.roraSummary;
      data.rora.warmth = clamp(data.rora.warmth + parsed.roraShift, -100, 100);
      if (parsed.roraLastTalk) data.rora.lastTalk = parsed.roraLastTalk;
      data.rora.openThread = parsed.roraOpenThread;
      data.rora.talks += 1;
      data.rora.updatedDay = today;

      lastError = null;
      updates += 1;
      save(true);

      // 让对话的真实质量微微牵动关系（而不是光靠并肩站秒数）
      const delta = clamp(Math.round((parsed.foxShift + parsed.roraShift) / 2), -2, 2);
      if (delta !== 0) {
        try { onShift?.(delta, parsed); } catch {}
      }
      try {
        if (parsed.foxLastTalk) onMemory?.('fox', parsed.foxLastTalk);
        if (parsed.roraLastTalk) onMemory?.('rora', parsed.roraLastTalk);
      } catch {}
      return parsed;
    } catch (error) {
      lastError = String(error?.message || error);
      return null;
    } finally {
      busy = false;
    }
  }

  // 情绪会淡：每天朝 0 靠一点。
  // 不然一次糟糕的相处会把 warmth 永久钉在 -100，之后无论聊多少次都暖不回来——
  // 现实里人会慢慢缓过来，而不是记一辈子。
  function drift(step = 1) {
    const n = Math.max(0, Number(step) || 0);
    if (!n) return snapshot();
    let changed = false;
    for (const key of ['fox', 'rora']) {
      const w = data[key].warmth;
      if (!w) continue;
      const next = w > 0 ? Math.max(0, w - n) : Math.min(0, w + n);
      if (next !== w) { data[key].warmth = next; changed = true; }
    }
    if (changed) save();
    return snapshot();
  }

  function reset() {
    data = defaultState();
    save(true);
    return snapshot();
  }

  return {
    view,
    noteFeeling,
    afterTalk,
    hydrate,
    snapshot,
    drift,
    reset,
    state: () => ({
      ...snapshot(),
      updates,
      lastError
    })
  };
}
