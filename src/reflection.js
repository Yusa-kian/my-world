// 记忆反思：每天收摊的时候，把这一天经过的事揉成一句"心里的话"。
//
// 没有这一步，记忆就是流水账："买过可颂""约过一次"。有了这一步，
// 第二天她开口说的就不是事件，而是事件在她心里留下的东西——
// 这是"像人过日子"和"记录发生了什么的数据库"之间最实的一条分界。
//
// 一天只跑一次（现实 4 小时），失败就退回一句模板，绝不影响主循环。

const SYSTEM = `你在写夜航镇两个住民每天睡前的一句心里话。
Rora：24 岁，镇上咖啡馆帮工，温和但不软，冷幽默，观察力好，不轻易让人进入自己的生活。
Fox：住在镇上的小狐狸，用电脑设计家具，话不多，先听后说。
规则：
1. 只写两句，严格用“FOX: ”和“RORA: ”开头，各一句。
2. 第一人称的心里话，不是旁白，不写动作、不写括号。
3. 每句最多 34 个汉字，口语，不要抒情散文。
4. 必须跟给出的"今天发生过的事"有关；没有特别的事，就写平淡的一天，不要硬编剧情。
5. 不提 AI、模型、系统、直播、观众、弹幕。
6. 两个人的话要有差别：Fox 更闷、更具体；Rora 更会观察别人。`;

function clean(text) {
  return String(text || '')
    .replace(/^["“”'‘’\s]+|["“”'‘’\s]+$/g, '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

function parse(raw) {
  const out = { fox: '', rora: '' };
  for (const row of String(raw || '').split(/\r?\n/)) {
    const m = row.match(/^\s*(FOX|RORA)\s*[:：]\s*(.+)$/i);
    if (!m) continue;
    const line = clean(m[2]);
    if (!line) continue;
    const key = m[1].toLowerCase();
    if (!out[key]) out[key] = line;
  }
  return out.fox && out.rora ? out : null;
}

function brief({ period, foxMemory, roraMemory, relationship, romance, needs, roraNeeds, plans }) {
  const bits = [];
  if (period) bits.push(`今天最后是${period}`);
  const strip = (list) => (list || [])
    .filter((e) => !['thought', 'reflection'].includes(e.type))
    .slice(-6)
    .map((e) => e.what || e.good || e.type)
    .filter(Boolean);
  const f = strip(foxMemory?.state?.().recent);
  const r = strip(roraMemory?.state?.().recent);
  if (f.length) bits.push(`Fox 今天：${f.join('；')}`);
  if (r.length) bits.push(`Rora 今天：${r.join('；')}`);
  if (relationship?.levelName) bits.push(`两人现在是${relationship.levelName}`);
  if (romance?.stageName) bits.push(`关系阶段：${romance.stageName}`);
  if (romance?.pendingConflict) bits.push('两人还有一件没说开的事');
  else if (romance?.lastEvent === 'date-complete') bits.push('今天一起出去过');
  if (needs?.labels?.hunger) bits.push(`Fox 身体：${needs.labels.hunger}、${needs.labels.fatigue || ''}`);
  if (roraNeeds?.labels?.hunger) bits.push(`Rora 身体：${roraNeeds.labels.hunger}、${roraNeeds.labels.fatigue || ''}`);
  // 早上原本打算做什么：让"今天过得怎么样"有一个对照，而不是只复述事件。
  if (plans?.fox) bits.push(`Fox 早上本打算：${plans.fox}`);
  if (plans?.rora) bits.push(`Rora 早上本打算：${plans.rora}`);
  const ms = (roraMemory?.state?.().milestones || []).slice(-3).map((e) => e.what || e.type).filter(Boolean);
  if (ms.length) bits.push(`两人重要经历：${ms.join('；')}`);
  return bits.join('。') || '今天很平淡，没什么特别的事。';
}

const FALLBACK = {
  fox: '今天也就那样。手上的活没做完，明天接着来。',
  rora: '一天又过去了。店里没什么人，倒也不坏。'
};

export function createReflection({ enabled = true, fetcher = null } = {}) {
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);
  let lastError = null;
  let count = 0;

  async function reflect(payload = {}) {
    const fallback = { ...FALLBACK };
    if (!enabled) return fallback;
    const f = getFetch();
    if (!f) { lastError = 'no-fetch'; return fallback; }
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
      let res;
      try {
        res = await f('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content: `${brief(payload)}\n请写今晚 Fox 和 Rora 各一句心里话。` }
            ]
          }),
          signal: ctrl?.signal
        });
      } finally { if (timer) clearTimeout(timer); }
      if (!res.ok) { lastError = `http-${res.status}`; return fallback; }
      const data = await res.json();
      const parsed = parse(data?.reply);
      if (!parsed) { lastError = 'unparsed'; return fallback; }
      lastError = null;
      count += 1;
      return parsed;
    } catch (error) {
      lastError = String(error?.message || error);
      return fallback;
    }
  }

  return { reflect, state: () => ({ count, lastError, online: !lastError }) };
}
