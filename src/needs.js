// 需求：饥饿、疲劳、心情——以及"七情六欲"。
//
// 这三条不是给玩家看的装饰：
//   饿着开工活儿会慢，困着走路会慢，心情差了作品卖不上价。
// 七情是情绪的账本（谁惹的、因为什么高兴），六欲是"此刻最想要什么"的排序，
// 大脑可以直接拿 wants() 当动机，不用自己编一套。

const SAVE_KEY = 'my-world-needs-v1';

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

// 七情。数值 0–100，靠事件加权，自己会衰减
export const EMOTIONS = [
  { key: 'joy', name: '喜', color: '#d9a441' },
  { key: 'anger', name: '怒', color: '#c15a4a' },
  { key: 'sorrow', name: '哀', color: '#6a86a8' },
  { key: 'fear', name: '惧', color: '#8a7f9e' },
  { key: 'love', name: '爱', color: '#d4728a' },
  { key: 'disgust', name: '恶', color: '#7f8a6a' },
  { key: 'desire', name: '欲', color: '#b07a4a' }
];

// 六欲：不是"欲望值"，是"现在有多缺"——越高越想要
export const DESIRES = [
  { key: 'food', name: '食', hint: '吃点东西' },
  { key: 'sleep', name: '眠', hint: '躺一会儿' },
  { key: 'comfort', name: '安', hint: '找个舒服的地方待着' },
  { key: 'company', name: '伴', hint: '想有人在身边' },
  { key: 'fame', name: '名', hint: '想做点能被人看见的东西' },
  { key: 'novelty', name: '新', hint: '想去没去过的地方' }
];

// 触发情绪的账：谁做了什么，心里起什么反应
const EVENTS = {
  deliver: { joy: 26, desire: -10, mood: 6 },      // 交付一件作品
  gift: { joy: 18, desire: 14, mood: 4 },          // 直播收到礼物
  deny: { anger: 14, sorrow: 4, mood: -3 },        // 钱不够 / 卖完了
  heart: { love: 34, joy: 16, mood: 8 },           // 她看你的眼神不一样了
  together: { love: 10, joy: 8, comfort: 0, mood: 3 },
  greet: { joy: 6, love: 2, mood: 1 },
  buy: { joy: 5, desire: 5, mood: 1 },
  hungry: { sorrow: 9, anger: 4, mood: -2, desire: 8 },
  tired: { sorrow: 8, anger: 5, mood: -2 },
  nightAlone: { fear: 6, sorrow: 5, mood: -1 },
  pet: { joy: 10, love: 6, mood: 3 },
  hatch: { joy: 30, fear: 8, love: 8, mood: 10 },
  reject: { sorrow: 12, anger: 6, mood: -5 },
  // 帮人一把：不图回报也会高兴，这是很实的一个人味
  help: { joy: 14, love: 6, mood: 6 },
  explore: { joy: 6, fear: 3, mood: 1 }
};

// 一件食物能顶多少：按价格和是不是喝的估，不另建一张表
export function foodValue(good = {}) {
  const price = Math.max(1, Number(good.price) || 6);
  const drink = good.kind === 'drink';
  return {
    satiety: Math.round(clamp((drink ? 7 : 14) + price * (drink ? 0.52 : 1.0), 8, 54)),
    mood: +(1.2 + price * 0.07 + (drink ? 0.4 : 0)).toFixed(1),
    rest: drink ? 0 : Math.round(price * 0.12)
  };
}

export function createNeeds({ id = 'fox', storageKey = SAVE_KEY } = {}) {
  const key = `${storageKey}.${id}`;
  const zeroEmotions = () => Object.fromEntries(EMOTIONS.map((item) => [item.key, 0]));

  let s = {
    hunger: 16,
    fatigue: 10,
    mood: 64,
    emotions: zeroEmotions(),
    meals: 0,
    lastMealAt: 0,
    slept: 0,
    at: Date.now()
  };

  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (raw) {
      s.hunger = clamp(Number(raw.hunger) || 0);
      s.fatigue = clamp(Number(raw.fatigue) || 0);
      // 存档里 mood 被写坏成 "abc" 时，clamp(NaN) 会让整个需求系统一路 NaN 下去
      const mood = Number(raw.mood);
      s.mood = clamp(raw.mood === undefined || !Number.isFinite(mood) ? 64 : mood);
      s.meals = Math.max(0, Math.round(raw.meals || 0));
      s.lastMealAt = Number(raw.lastMealAt) || 0;
      s.slept = Math.max(0, Math.round(raw.slept || 0));
      for (const item of EMOTIONS) {
        s.emotions[item.key] = clamp(Number(raw.emotions?.[item.key]) || 0);
      }
    }
  } catch (error) { /* 存档坏了就用默认值，别让需求系统拦着人进门 */ }

  // 外部世界给的一点上下文，用来算"伴/名/新"这三欲
  let context = { affinity: 6, explored: 0, works: 0, company: 0 };

  let saveTimer = 0;
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ ...s, at: Date.now() }));
    } catch (error) { /* 隐私模式：这一次照样饿 */ }
  }

  function feel(name, scale = 1) {
    const table = EVENTS[name];
    if (!table) return null;
    for (const [emo, value] of Object.entries(table)) {
      if (emo === 'mood') {
        s.mood = clamp(s.mood + value * scale);
      } else if (s.emotions[emo] !== undefined) {
        s.emotions[emo] = clamp(s.emotions[emo] + value * scale);
      }
    }
    save();
    return table;
  }

  function tick(dt, { moving = false, working = false, sleeping = false, night = false } = {}) {
    if (!(dt > 0)) return;
    if (sleeping) {
      // 睡着：疲劳掉得快，但肚子还在一格一格空下去
      s.fatigue = clamp(s.fatigue - dt * 1.15);
      s.hunger = clamp(s.hunger + dt * 0.03);
      if (s.fatigue < 8) s.mood = clamp(s.mood + dt * 0.02);
      s.slept += dt;
    } else {
      // 醒着：站着不动最省，走路其次，干活最费
      s.hunger = clamp(s.hunger + dt * (0.052 + (moving ? 0.024 : 0) + (working ? 0.014 : 0)));
      s.fatigue = clamp(s.fatigue + dt * ((moving ? 0.085 : 0.038) + (working ? 0.055 : 0)));
    }

    // 饿过头、困过头，心情会一点点被磨掉
    if (s.hunger > 70) s.mood = clamp(s.mood - dt * 0.04 * ((s.hunger - 70) / 30));
    if (s.fatigue > 78) s.mood = clamp(s.mood - dt * 0.035 * ((s.fatigue - 78) / 22));

    // 心情不会永远停在两头：不做事的时候会慢慢回到 58
    s.mood = clamp(s.mood + (58 - s.mood) * dt * 0.006);

    // 情绪自己会散（半衰期约十五分钟）；世界 1 小时=1 天时，不能让情绪三分钟就没
    const decay = Math.exp(-dt / 900);
    for (const item of EMOTIONS) {
      s.emotions[item.key] = +(s.emotions[item.key] * decay).toFixed(2);
    }

    // 夜里一个人待着会有点怕，这是"惧"唯一的来源
    if (night && !working && !sleeping) {
      s.emotions.fear = clamp(s.emotions.fear + dt * 0.02);
    }

    saveTimer += dt;
    if (saveTimer > 8) {
      saveTimer = 0;
      save();
    }
  }

  // 吃一件：东西从柜子里拿出来了，肚子里就有了
  function feed(good = {}) {
    const value = foodValue(good);
    const before = { hunger: +s.hunger.toFixed(1), fatigue: +s.fatigue.toFixed(1), mood: +s.mood.toFixed(1) };
    s.hunger = clamp(s.hunger - value.satiety);
    s.fatigue = clamp(s.fatigue - value.rest);
    s.mood = clamp(s.mood + value.mood);
    s.meals += 1;
    s.lastMealAt = Date.now();
    // 吃饱了，欲就下去一点；这一口也算"喜"
    s.emotions.joy = clamp(s.emotions.joy + 4 + value.mood);
    s.emotions.desire = clamp(s.emotions.desire - value.satiety * 0.45);
    save();
    return {
      ...value,
      before,
      after: { hunger: +s.hunger.toFixed(1), fatigue: +s.fatigue.toFixed(1), mood: +s.mood.toFixed(1) }
    };
  }

  function setContext(next = {}) {
    context = { ...context, ...next };
    return context;
  }

  function labelFor(kind, value) {
    if (kind === 'hunger') {
      if (value < 20) return '不饿';
      if (value < 45) return '有点想吃';
      if (value < 70) return '饿了';
      if (value < 88) return '很饿';
      return '饿得发慌';
    }
    if (kind === 'fatigue') {
      if (value < 20) return '精神很好';
      if (value < 45) return '有点累';
      if (value < 70) return '累了';
      if (value < 88) return '撑不住';
      return '快散架了';
    }
    if (value < 20) return '很低落';
    if (value < 38) return '不太高兴';
    if (value < 60) return '还行';
    if (value < 78) return '挺高兴';
    return '心里很满';
  }

  // 七情里最重的那一个：这是"此刻的脸色"
  function dominant() {
    let best = { key: 'calm', name: '平静', value: 0, color: '#7f8f9c' };
    for (const item of EMOTIONS) {
      const value = s.emotions[item.key];
      if (value > best.value) best = { ...item, value: +value.toFixed(1) };
    }
    return best.value < 10 ? { key: 'calm', name: '平静', value: 0, color: '#7f8f9c' } : best;
  }

  // 六欲：缺什么就想要什么
  function wants() {
    const list = DESIRES.map((item) => {
      let value = 0;
      if (item.key === 'food') value = s.hunger;
      else if (item.key === 'sleep') value = s.fatigue;
      else if (item.key === 'comfort') value = clamp((100 - s.mood) * 0.55 + (s.fatigue > 60 ? 18 : 0));
      else if (item.key === 'company') value = clamp((76 - context.affinity * 1.15) + (s.mood < 42 ? 12 : 0) - context.company * 12);
      else if (item.key === 'fame') value = clamp(78 - context.works * 5);
      else if (item.key === 'novelty') value = clamp(100 - context.explored);
      return { ...item, value: +clamp(value).toFixed(1) };
    });
    return list.sort((a, b) => b.value - a.value);
  }

  // 需求对行为的实际影响：这些数字会被走路、工作、定价直接用掉
  function effects() {
    return {
      walk: (s.hunger > 88 ? 0.86 : 1) * (s.fatigue > 90 ? 0.9 : 1),
      work: (s.hunger > 82 ? 0.8 : 1) * (s.fatigue > 85 ? 0.78 : 1),
      price: s.mood < 25 ? 0.88 : s.mood > 78 ? 1.06 : 1,
      social: s.mood > 65 ? 1.15 : s.mood < 32 ? 0.7 : 1,
      sleepy: s.fatigue > 85,
      starving: s.hunger > 90
    };
  }

  function state() {
    return {
      hunger: +s.hunger.toFixed(1),
      fatigue: +s.fatigue.toFixed(1),
      mood: +s.mood.toFixed(1),
      labels: {
        hunger: labelFor('hunger', s.hunger),
        fatigue: labelFor('fatigue', s.fatigue),
        mood: labelFor('mood', s.mood)
      },
      emotion: dominant(),
      emotions: Object.fromEntries(EMOTIONS.map((item) => [item.name, +s.emotions[item.key].toFixed(1)])),
      wants: wants(),
      effects: effects(),
      meals: s.meals,
      lastMealAt: s.lastMealAt
    };
  }

  return {
    tick,
    feed,
    feel,
    setContext,
    wants,
    effects,
    state,
    save,
    // 调试 / 自检用：直接设需求，不用等它自然变化
    set(values = {}) {
      if (Number.isFinite(values.hunger)) s.hunger = clamp(values.hunger);
      if (Number.isFinite(values.fatigue)) s.fatigue = clamp(values.fatigue);
      if (Number.isFinite(values.mood)) s.mood = clamp(values.mood);
      save();
      return state();
    },
    reset() {
      s = { hunger: 16, fatigue: 10, mood: 64, emotions: zeroEmotions(), meals: 0, lastMealAt: 0, slept: 0, at: Date.now() };
      save();
      return state();
    },
    get raw() { return s; }
  };
}
