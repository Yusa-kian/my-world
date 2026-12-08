// 双人对话大脑：Rora 和 Fox 的正常对话由这里生成。
// 只在浏览器里跑，调用服务端 /api/chat；失败、超时、没网都回退到现有模板。
const SYSTEM = `你在写夜航镇里两个住民的日常对话。
Rora：24 岁，镇上咖啡馆帮工，温和但不软，冷幽默，观察力好，不轻易让人进入自己的生活；说话短、具体，不客服、不解释设定。
Fox：住在镇上的小狐狸，用电脑设计家具，话不多，先听后说，不会替 Rora 做决定，也不会突然变成甜言蜜语的人。
规则：
1. 只写对话，不写旁白、动作、心理描写、括号说明。
2. 每行严格用“RORA: ”或“FOX: ”开头。
3. 写 3 到 5 轮，谁主动找的对方就由谁先开口（没有指定时由 Rora 先开口）。
4. 每句最多 32 个汉字，像日常搭话，不要连续输出大段独白。
5. 根据给出的状态、主观温度（warmth）和来意（如邀约/告白/道歉/约会）决定语气：忙、累、下雨、心里冷淡或刚吵过，就不要写得太亲近。
6. 不提 AI、模型、系统、直播、观众、弹幕。
7. 可以出现短句、停顿感的短回答，但不要写“她沉默了很久”这种旁白。
8. 不要每次都让 Fox 说“我在”“你先说”，让他的回答跟 Rora 上一句具体内容有关。`;

const PURPOSE_HINT = {
  invite: '这次是想约对方走一段或一起待会儿',
  confess: '这次心里有话想摊开，想确认彼此的心意',
  apologize: '这次是想把上次没赴的约或误会说开',
  date: '两人正在约会相处中',
  chat: '普通碰面搭话'
};

function stateBrief({ mom, relationship, romance, fox, period, weather, memory, roraMemory, impressions, initiator = 'rora', purpose = 'chat' }) {
  const d = mom?.describe?.() || {};
  const bits = [];
  if (period) bits.push(`时段：${period}`);
  bits.push(`发起方：${initiator === 'fox' ? 'Fox 主动走过来找 Rora' : 'Rora 主动开口'}`);
  if (PURPOSE_HINT[purpose]) bits.push(`来意：${PURPOSE_HINT[purpose]}`);
  if (d.doing) bits.push(`Rora 此刻：${d.doing}`);
  if (d.needs?.labels?.mood) bits.push(`Rora 心情：${d.needs.labels.mood}`);
  if (d.needs?.labels?.hunger) bits.push(`Rora 身体：${d.needs.labels.hunger}、${d.needs.labels.fatigue || ''}`);
  if (d.worry) bits.push(`Rora 心里惦记：${d.worry}`);
  if (relationship?.levelName) bits.push(`两人关系：${relationship.levelName}`);
  if (romance?.stageName) bits.push(`关系阶段：${romance.stageName}`);
  // 吵过架/约过会这种"两个人之间的事"必须进提示，否则台词永远像刚认识。
  if (romance?.pendingConflict) bits.push('两人之间还有一件没说开的事');
  else if (Number(romance?.tension) >= 30) bits.push('气氛有点紧，还没到吵架');
  if (Number(romance?.dates) > 0) bits.push(`一起出去过 ${romance.dates} 次`);
  if (Number(romance?.missedDates) > 0) bits.push(`有过 ${romance.missedDates} 次没赴的约`);
  // 各自的主观印象与温度（可以不对称：比如一方想靠近，另一方还在观望）
  if (impressions?.fox) {
    const f = impressions.fox;
    if (f.summary) bits.push(`Fox 眼里的 Rora：${f.summary}（主观温度 ${Number(f.warmth) || 0}）`);
    if (f.lastTalk) bits.push(`Fox 记得上次聊过：${f.lastTalk}`);
    if (f.openThread) bits.push(`Fox 心里还挂着：${f.openThread}`);
  }
  if (impressions?.rora) {
    const r = impressions.rora;
    if (r.summary) bits.push(`Rora 眼里的 Fox：${r.summary}（主观温度 ${Number(r.warmth) || 0}）`);
    if (r.lastTalk) bits.push(`Rora 记得上次聊过：${r.lastTalk}`);
    if (r.openThread) bits.push(`Rora 心里还挂着：${r.openThread}`);
  }
  // 永久里程碑记忆（初次约会、告白、和好等，不会被买面包挤掉）
  const herMilestones = (roraMemory?.state?.().milestones || []).slice(-3);
  if (herMilestones.length) {
    bits.push(`重要经历：${herMilestones.map((e) => e.what || e.type).filter(Boolean).join('；')}`);
  }
  if (weather?.raining) bits.push('此刻在下雨');
  if (fox?.needs?.labels?.hunger) bits.push(`Fox 身体：${fox.needs.labels.hunger}、${fox.needs.labels.fatigue || ''}`);
  if (fox?.work?.running) bits.push('Fox 手上有活');
  const recent = memory?.state?.().recent || [];
  if (recent.length) {
    bits.push(`Fox 最近：${recent.slice(-3).map((e) => e.what || e.good || e.type).filter(Boolean).join('；')}`);
  }
  // 她的记忆里才有约会、失约、道歉这些事——从她嘴里说出来才像她记得。
  const herRecent = (roraMemory?.state?.().recent || [])
    .filter((e) => ['date', 'promise', 'missed', 'repair', 'confession', 'reflection'].includes(e.type));
  if (herRecent.length) {
    bits.push(`Rora 记得：${herRecent.slice(-2).map((e) => e.what || e.type).filter(Boolean).join('；')}`);
  }
  return bits.join('。');
}

function cleanLine(text) {
  return String(text || '')
    .replace(/^["“”'‘’\s]+|["“”'‘’\s]+$/g, '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

function parseDialogue(raw, fallback) {
  const lines = [];
  const speakers = [];
  for (const row of String(raw || '').split(/\r?\n/)) {
    const match = row.match(/^\s*(RORA|FOX)\s*[:：]\s*(.+)$/i);
    if (!match) continue;
    const speaker = match[1].toLowerCase();
    const text = cleanLine(match[2]);
    if (!text) continue;
    if (lines.length && speakers[speakers.length - 1] === speaker) {
      lines[lines.length - 1] = `${lines[lines.length - 1]} ${text}`.slice(0, 64);
    } else {
      lines.push(text);
      speakers.push(speaker);
    }
    if (lines.length >= 10) break;
  }
  if (lines.length < 2 || !speakers.includes('rora') || !speakers.includes('fox')) {
    return fallback;
  }
  return { lines, speakers };
}

export function createDialogueBrain({ enabled = true, fetcher = null } = {}) {
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);
  let lastError = null;
  let generations = 0;

  async function converse({ mom, relationship, romance, fox, period, weather, memory, roraMemory, impressions, initiator = 'rora', purpose = 'chat', fallback }) {
    if (!enabled) return fallback;
    const f = getFetch();
    if (!f) { lastError = 'no-fetch'; return fallback; }
    const brief = stateBrief({ mom, relationship, romance, fox, period, weather, memory, roraMemory, impressions, initiator, purpose });
    try {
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
              {
                role: 'user',
                content: `${brief || '两个人在街上碰见。'}\n请写这一轮 Rora 和 Fox 的对话（${initiator === 'fox' ? '由 Fox 先开口' : '由 Rora 先开口'}）。`
              }
            ]
          }),
          signal: ctrl?.signal
        });
      } finally { if (timer) clearTimeout(timer); }
      if (!res.ok) { lastError = `http-${res.status}`; return fallback; }
      const data = await res.json();
      const parsed = parseDialogue(data?.reply, fallback);
      if (parsed === fallback) { lastError = 'unparsed'; return fallback; }
      lastError = null;
      generations += 1;
      return parsed;
    } catch (error) {
      lastError = String(error?.message || error);
      return fallback;
    }
  }

  return {
    converse,
    state: () => ({ generations, lastError, online: !lastError })
  };
}
