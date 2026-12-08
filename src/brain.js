// 直播大脑：接 DeepSeek，让狐狸面对弹幕说一句自己的话。
//
// 人设边界（照搬 live.js 的设定）：
//   - 只有狐狸知道有观众；他不会替 rora 发言，也不会把观众写进 rora 的世界。
//   - 观众的话只影响心情、灵感这类"牵挂"，不碰好感度——这点在 live.js 里守着。
//   - 回复要短、像干活时顺口搭的一句，不是客服话术。
//
// 走本地 /api/chat（密钥在服务端）。接口失败就返回 null，live.js 自动用
// 兜底 REPLIES 顶上，所以没网 / 没后端时直播照样能跑。

const SYSTEM = [
  '你在扮演一只住在小镇里的狐狸，平时在电脑前设计家具、过日子，同时开着直播。',
  '观众通过弹幕跟你说话，你只回一句，最好不超过 30 个字。',
  '语气要像手头忙着画图设计、顺口搭腔：简短、具体、带点自己的脾气，不要客套、不要称呼、不要用表情符号。',
  '你只会说这个小镇里真实发生的事：在电脑上设计家具、吃饭、睡觉、天气、散步、和你的同伴 rora 相处。',
  '不要提到"AI、模型、系统、设定、直播间的观众朋友们"这类词，就当对面是路过搭话的人。',
  '如果观众问你在做什么，就照给到的"此刻状态"说，别编不存在的东西。'
].join('\n');

function brief(state) {
  if (!state) return '';
  const bits = [];
  if (state.scene) bits.push(`场景：${state.scene}`);
  if (state.time?.name) bits.push(`时段：${state.time.name}`);
  if (state.weather?.label || state.weather?.name) bits.push(`天气：${state.weather.label || state.weather.name}`);
  if (state.work?.running) bits.push(`正在做：${state.work.name}`);
  else if (state.work?.lastKind) bits.push(`刚交付过一件家具`);
  if (state.pose) bits.push(`姿势：${state.pose === 'lie' ? '躺着' : '坐着'}`);
  if (state.needs) bits.push(`状态：${state.needs.labels?.hunger || ''}、${state.needs.labels?.fatigue || ''}`);
  if (state.relationship?.levelName) bits.push(`和 rora：${state.relationship.levelName}`);
  if (state.pet?.hatched) bits.push(`身边有只小兽叫${state.pet.name}`);
  return bits.length ? `此刻状态——${bits.join('；')}。` : '';
}

export function createBrain({ sense = () => null, fetcher = null } = {}) {
  const getFetch = () => fetcher || (typeof fetch === 'function' ? fetch : null);
  let lastError = null;
  let replies = 0;

  // live.setResponder 的签名：async (msg) => string，返回空串则用兜底。
  async function responder(msg) {
    const f = getFetch();
    if (!f) { lastError = 'no-fetch'; return ''; }
    const userText = String(msg?.text || '').trim();
    if (!userText) return '';
    const situation = brief(sense());
    const tip = msg?.gift ? `（这位观众刚送了「${msg.gift}」）` : '';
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
              { role: 'user', content: `${situation}${tip}\n观众说：${userText}` }
            ]
          }),
          signal: ctrl?.signal
        });
      } finally { if (timer) clearTimeout(timer); }
      if (!res.ok) { lastError = `http-${res.status}`; return ''; }
      const data = await res.json();
      const reply = String(data?.reply || '').trim();
      if (!reply) { lastError = 'empty-reply'; return ''; }
      // 一行、短、去掉可能冒出来的引号包裹
      const clean = reply.split('\n')[0].replace(/^["“”\s]+|["“”\s]+$/g, '').slice(0, 80);
      lastError = null;
      replies += 1;
      return clean;
    } catch (e) {
      lastError = String(e?.message || e);
      return '';
    }
  }

  return {
    responder,
    state: () => ({ replies, lastError, online: !lastError })
  };
}
