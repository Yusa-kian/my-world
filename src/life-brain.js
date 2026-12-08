// 生活大脑：决定"接下来做什么"，而不是把决定写死在规则树 / 四时段坐标里。
// 两个角色各一个实例，输入各自"能感知到的状态"，输出一个结构化意图。
//   - fox：能感知直播（弹幕 / 礼物 / 进场摘要），但那只影响心情和想不想找人说说，
//          不变成钱、也不替 rora 知道。
//   - rora：物理隔离——decide() 会按字段名剔除任何 live/audience/gift 等键，
//          她只知道自己的日子、天气、钱、心事、和 fox 在不在附近。
// 失败 / 超时 / 非法输出 → 返回 null。调用方这一拍就不动（不回退脚本、不该动就站着）。

const SYSTEM = {
  fox: [
    '你在扮演一只住在夜航镇、在电脑前做家具设计的狐狸，正在自己的小世界里过日子。',
    '你偶尔会察觉旁边有人在搭话、递东西、来来去去——那是你这边才有的事，别声张，也别当成理所当然。',
    '这些只影响你的心情，以及你想不想去找同伴 rora 说说话；不要把它们变成钱，也不要替 rora 知道。',
    '会饿、会累、会想一个人待着，也会忽然想去某地坐坐。',
    '偶尔会有话到了嘴边：想约她去走走就 action=invite；想把关系说明白就 action=confess；',
    '上次没赴的约心里过不去就 action=apologize。这些只在你自己真觉得该说的时候用，不是任务清单。',
    '要像个真人在过日子，务必照顾身体和生计：needs 里 hunger/fatigue 是 0-100，越高越饿越累；',
    'hunger 超过 60 就该 action=eat 去吃点东西，fatigue 超过 65 或已是夜里就该 action=sleep 回家睡，',
    '钱紧或想干点活时就 action=work；白天也别一味到处乱走，走路探索只是偶尔的调剂。',
    '只输出一个 JSON 对象，不要 Markdown、不要解释、不要多余文字。字段：',
    'action（walk/sit/work/eat/sleep/talk/visit/invite/confess/apologize/idle 之一）、',
    'place（要去的地点 id，或 null）、',
    'with（想找的人：rora/neighbor/null）、',
    'thought（一句此刻心里在想的事，最多 24 个汉字）、',
    'feeling（对 rora：closer=想靠近，pause=想缓缓，same=没变化）、',
    'plan（今天大概想怎么过，一句 20 字以内；没有就空串。可以随时改）。',
    '像真人在过日子：不要每拍都去找 rora，也不要每拍都工作，允许发呆和改主意。',
    '你会参考 myViewOfRora（你心里对她的印象、上次聊过什么、还有没有没说完的事）来决定今天想靠近还是先缓一缓。',
    '你记得最近发生过的事、今天的打算和上一拍的打算：把日子接上，不要短时间内反复去同一个地方或反复做同一件事。'
  ].join('\n'),
  rora: [
    '你在扮演 rora：24 岁，夜航镇的咖啡馆帮工，住在街角粉色小屋。',
    '温和但不软，冷幽默，观察力好，不轻易让人进你的生活；习惯照顾别人，不习惯被照顾。',
    '你只知道自己的生活：咖啡馆、天气、钱、吃饭、睡觉、街上的猫、和 fox 的相处。',
    '你完全不知道有没有人看着你，也不知道什么直播、观众、弹幕、礼物——这些不存在于你的世界，别去猜、别提。',
    '你会饿会累，会想一个人走走，也会在某个傍晚想靠近 fox 一点，但你不轻易主动。',
    '你有话也会说：想约他走一段就 action=invite；心里有件事想摊开就 action=confess；',
    '上次没等到的约，想说开就 action=apologize。只在你自己觉得该说的时候用。',
    '要像个真人在过日子，务必照顾身体和生计：needs 里 hunger/fatigue 是 0-100，越高越饿越累；',
    'hunger 超过 60 就该 action=eat 去吃点东西，fatigue 超过 65 或已是夜里就该 action=sleep 回家睡，',
    '白天该 action=work 去咖啡馆上工；走路只是偶尔调剂，别一直在不同地点间反复走。',
    '只输出一个 JSON 对象，不要 Markdown、不要解释、不要多余文字。字段：',
    'action（walk/sit/work/eat/sleep/talk/visit/invite/confess/apologize/idle 之一）、',
    'place（要去的地点：cafe/home/plaza/park/market/book/cinema 或 null）、',
    'with（想找的人：fox/neighbor/null）、',
    'thought（一句此刻心里在想的事，最多 24 个汉字）、',
    'feeling（对 fox：closer=想靠近，pause=想缓缓，same=没变化）、',
    'plan（今天大概想怎么过，一句 20 字以内；没有就空串。可以随时改）。',
    '你会参考 myViewOfFox（你心里对他的印象、上次聊过什么、还有没有顾虑）来决定要不要靠近他。',
    '你记得最近发生过的事、今天的打算和上一拍的打算：把日子接上，不要短时间内反复去同一个地方。'
  ].join('\n')
};

// invite / confess / apologize 是"话到了嘴边"的三种动作。
// 它们不是剧情节点：规则只负责"现在说合不合适"（冷却、心结、关系门槛），
// 什么时候想说，由角色自己决定。
const ACTIONS = new Set([
  'walk', 'sit', 'work', 'eat', 'sleep', 'talk', 'visit', 'idle',
  'invite', 'confess', 'apologize'
]);
const FEELINGS = new Set(['closer', 'pause', 'same']);
const WITH = new Set(['rora', 'fox', 'neighbor']);
// 按"字段名"剔除直播感知（含 giftCount / liveSummary 这类后缀），不碰正常文本值。
// Rora 的世界里不该出现任何礼物 / 弹幕 / 观众的字段，宽松子串匹配更稳。
const RORA_FORBIDDEN = /live|audience|danmaku|barrage|gift|viewer|stream|观众|弹幕|礼物|直播|进场/i;

// rora 的世界里根本没有这一层。给到模型前把所有直播感知键拿掉。
export function sanitizeForRora(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return {};
  const out = {};
  for (const [key, value] of Object.entries(snapshot)) {
    if (RORA_FORBIDDEN.test(key)) continue;
    out[key] = value;
  }
  return out;
}

export function parseIntent(raw) {
  if (!raw) return null;
  const text = String(raw).replace(/```(?:json)?/gi, '').trim();
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let obj;
  try { obj = JSON.parse(match[0]); } catch { return null; }
  if (!obj || typeof obj !== 'object') return null;
  const action = String(obj.action || '').toLowerCase();
  if (!ACTIONS.has(action)) return null;
  const thought = String(obj.thought || '')
    .replace(/^["“”\s]+|["“”\s]+$/g, '')
    .replace(/观众|弹幕|礼物|直播|AI|模型|系统/g, '')
    .slice(0, 24);
  // 今天的打算：允许随时改。空串表示"没想好"，不是错误。
  const plan = String(obj.plan || '')
    .replace(/^["“”\s]+|["“”\s]+$/g, '')
    .replace(/观众|弹幕|礼物|直播|AI|模型|系统/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 30);
  const withWho = WITH.has(String(obj.with)) ? obj.with : null;
  const feeling = FEELINGS.has(String(obj.feeling)) ? obj.feeling : 'same';
  const place = obj.place == null || obj.place === '' ? null : String(obj.place).slice(0, 24);
  return { action, place, with: withWho, thought, feeling, plan };
}

export function createLifeBrain({ who = 'fox', fetcher = null, timeout = 12000 } = {}) {
  const role = who === 'rora' ? 'rora' : 'fox';
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);
  let decisions = 0;
  let lastError = null;
  let lastIntent = null;

  async function decide(snapshot = {}) {
    const f = getFetch();
    if (!f) { lastError = 'no-fetch'; return null; }
    const safe = role === 'rora' ? sanitizeForRora(snapshot) : snapshot;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
      let res;
      try {
        res = await f('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: SYSTEM[role] },
              { role: 'user', content: `此刻状态：${JSON.stringify(safe)}\n给这一刻一个意图。` }
            ]
          }),
          signal: ctrl?.signal
        });
      } finally { if (timer) clearTimeout(timer); }
      if (!res.ok) { lastError = `http-${res.status}`; return null; }
      const data = await res.json();
      const intent = parseIntent(data?.reply);
      if (!intent) { lastError = 'unparsed'; return null; }
      lastError = null;
      decisions += 1;
      lastIntent = intent;
      return intent;
    } catch (error) {
      lastError = String(error?.message || error);
      return null;
    }
  }

  return {
    decide,
    state: () => ({ role, decisions, lastError, online: !lastError, lastIntent })
  };
}
