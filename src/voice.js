// 语音：默认用浏览器自带的 TTS，声音不对可以整体换成外面接的那套。
// 关键是"谁的话"要分开——狐狸和 rora 的音高、语速不一样，
// 直播里观众听到的是狐狸的声音，rora 不知道有观众，也不会替观众说话。

const ACTORS = {
  fox: { name: '狐狸', pitch: 1.02, rate: 1.04, volume: 1 },
  rora: { name: 'rora', pitch: 1.34, rate: 0.96, volume: 0.94 },
  // 镇上的居民共用一档音色，再由 id 摊出个体差异（见 tintFor）
  npc: { name: '居民', pitch: 0.96, rate: 0.99, volume: 0.95 },
  narrator: { name: '旁白', pitch: 0.92, rate: 0.94, volume: 0.85 }
};

// 四个人共用一套参数会像同一个人在串四个角色。
// 按 id 算一个固定的偏移：阿晴永远是那个音高，老周永远是那个语速，
// 但四个人的偏移各不相同——不用给他们配音，也能听出不是一个人。
function tintFor(id) {
  const text = String(id || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 131 + text.charCodeAt(i)) % 9973;
  return {
    pitch: ((hash % 27) - 13) / 100,             // -0.13 .. +0.13
    rate: ((((hash / 27) | 0) % 19) - 9) / 100    // -0.09 .. +0.09
  };
}

export function createVoice({ onLine } = {}) {
  let engine = null;          // 外部 TTS：async ({ text, actor, to }) => true|false
  let engineStop = null;      // 外部 TTS 的中断钩子（可选），跟 engine 一起注册
  let muted = false;
  const queue = [];
  let busy = false;
  let zhVoice = null;
  // 一句话一个代号：cancel() 之后旧 utterance 的 onend 还会异步到达，
  // 它要是还能"完成"，就会把刚开口的新句子提前放行、顺手清掉新句子的兜底定时器。
  // 所有回调都先对代号，过期的直接作废。
  let generation = 0;
  const timers = new Set();

  function pickVoice() {
    if (typeof speechSynthesis === 'undefined') return null;
    const voices = speechSynthesis.getVoices();
    zhVoice = voices.find((v) => /zh[-_]CN/i.test(v.lang) && /Xiaoxiao|Huihui|Yaoyao|female/i.test(v.name))
      || voices.find((v) => /zh/i.test(v.lang))
      || null;
    return zhVoice;
  }

  if (typeof speechSynthesis !== 'undefined') {
    pickVoice();
    speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
  }

  function next() {
    if (busy) return;
    const item = queue.shift();
    if (!item) return;
    busy = true;
    onLine?.({ ...item, at: Date.now() });

    const token = generation;
    let fallback = null;
    const clearFallback = () => {
      if (fallback == null) return;
      clearTimeout(fallback);
      timers.delete(fallback);
      fallback = null;
    };
    const arm = (ms) => {
      clearFallback();
      fallback = setTimeout(() => { timers.delete(fallback); done(); }, ms);
      timers.add(fallback);
    };
    const done = () => {
      // 被 stop() 打断的那句晚到的 onend/onerror，不许动现在这句的状态
      if (token !== generation) return;
      clearFallback();
      busy = false;
      try { item.onDone?.(); } catch { /* 回调异常不阻塞语音队列 */ }
      next();
    };

    // 外部引擎优先：接了自己的 TTS（HTTP / 本地服务）就往这儿塞
    if (engine) {
      Promise.resolve(engine({ text: item.text, actor: item.actor, to: item.to }))
        .then((ok) => { if (ok !== false) done(); else speakLocal(item, done, arm); })
        .catch(() => speakLocal(item, done, arm));
      return;
    }
    speakLocal(item, done, arm);
  }

  function speakLocal(item, done, arm) {
    if (typeof speechSynthesis === 'undefined' || muted) {
      // 没有语音也别卡住，字幕已经出去了，按阅读速度放行
      arm(Math.min(4200, 700 + item.text.length * 90));
      return;
    }
    const cfg = ACTORS[item.actor] || ACTORS.fox;
    const tint = item.id ? tintFor(item.id) : { pitch: 0, rate: 0 };
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.lang = 'zh-CN';
    if (!zhVoice) pickVoice();
    if (zhVoice) utterance.voice = zhVoice;
    utterance.pitch = Math.max(0.5, Math.min(2, cfg.pitch + tint.pitch));
    utterance.rate = Math.max(0.5, Math.min(2, cfg.rate + tint.rate));
    utterance.volume = cfg.volume;
    utterance.onend = done;
    utterance.onerror = done;
    // 某些浏览器不给 onend，兜一层时间上限，别把队列堵死
    arm(Math.max(2600, item.text.length * 300));
    try {
      speechSynthesis.speak(utterance);
    } catch (e) {
      done();
    }
  }

  function speak(text, options = {}) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const item = {
      text: clean,
      actor: ACTORS[options.actor] ? options.actor : 'fox',
      // 同一个 actor 下还有"是谁"：居民靠它拿到自己的音高，rora 与狐狸不需要
      id: options.id || null,
      to: options.to || 'nearby',
      onDone: typeof options.onDone === 'function' ? options.onDone : null
    };
    // 同一句话短时间内不重复念（避免每帧触发）
    const last = queue[queue.length - 1];
    if (last && last.text === item.text && last.at > Date.now() - 1500) return null;
    item.at = Date.now();
    queue.push(item);
    if (queue.length > 6) queue.splice(0, queue.length - 6);
    next();
    return item;
  }

  return {
    speak,
    stop() {
      queue.length = 0;
      busy = false;
      generation += 1;   // 让所有在途回调作废
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
      engineStop?.();
    },
    mute(value = true) { muted = Boolean(value); if (muted) this.stop(); return muted; },
    setEngine(fn, stopFn = null) {
      engine = typeof fn === 'function' ? fn : null;
      engineStop = typeof stopFn === 'function' ? stopFn : null;
      return Boolean(engine);
    },
    get muted() { return muted; },
    get speaking() { return busy; },
    state: () => ({
      speaking: busy,
      queued: queue.length,
      muted,
      engine: engine ? 'external' : 'browser',
      voice: zhVoice ? zhVoice.name : null
    })
  };
}
