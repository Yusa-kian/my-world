// rora 的对话增强：模板负责“她今天的状态”，LLM 只负责把这一刻说得更像她。
// 失败、没网、没 key 时永远回退模板，不会让对话开天窗。
const SYSTEM = `你在扮演 rora：24 岁，夜航镇的咖啡馆帮工，住在街角粉色小屋。
她温和但不软，冷幽默，观察力好，不轻易让人进她的生活；她习惯照顾别人，却不习惯被照顾。
她说话短、具体、像日常搭话，不客服、不解释设定、不称观众、不提 AI、模型、系统、直播。
她只知道自己的生活：咖啡馆、天气、钱、吃饭、睡觉、街上的猫、和 fox 的相处。
她和 fox 的关系按当前状态来，不主动跳到恋人，也不替 fox 做决定。
只输出一句 rora 会说的话，最多 32 个汉字，不要引号、不要动作描写。`;

function stateBrief(mom, relationship, romance) {
  const d = mom?.describe?.() || {};
  const bits = [];
  if (d.doing) bits.push(`此刻：${d.doing}`);
  if (d.period) bits.push(`时段：${d.period}`);
  if (d.needs?.labels?.mood) bits.push(`心情：${d.needs.labels.mood}`);
  if (d.worry) bits.push(`心里惦记：${d.worry}`);
  if (relationship?.levelName) bits.push(`和 fox：${relationship.levelName}`);
  if (romance?.stageName) bits.push(`关系阶段：${romance.stageName}`);
  return bits.join('；');
}

export function createRoraBrain({ enabled = true, fetcher = null } = {}) {
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);
  const cache = new Map();
  let lastError = null;

  async function reply({ mom, relationship, romance, fallback = [] } = {}) {
    if (!enabled) return fallback;
    const f = getFetch();
    if (!f) return fallback;
    const brief = stateBrief(mom, relationship, romance);
    const key = `${brief}|${fallback.slice(0, 1).join('')}`;
    if (cache.has(key)) return cache.get(key);
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 7000) : null;
      let res;
      try {
        res = await f('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content: `${brief}\n她刚刚已经在心里想到：${fallback.join(' / ') || '……'}\n请给她一句自然的话。` }
            ]
          }),
          signal: controller?.signal
        });
      } finally { if (timer) clearTimeout(timer); }
      if (!res.ok) { lastError = `http-${res.status}`; return fallback; }
      const data = await res.json();
      const line = String(data?.reply || '').split('\n')[0].replace(/^["“”\s]+|["“”\s]+$/g, '').slice(0, 42);
      if (!line) return fallback;
      cache.set(key, [line]);
      if (cache.size > 40) cache.delete(cache.keys().next().value);
      return [line];
    } catch (error) {
      lastError = String(error?.message || error);
      return fallback;
    }
  }

  return { reply, get lastError() { return lastError; } };
}
