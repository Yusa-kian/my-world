// 记忆流水：一条一条记，不总结。
//
// mind.js 管的是"今天心里那件事"，会随日期重抽；这里管的是"这些天发生过什么"，
// 只往后堆、慢慢挤掉旧的。分开是因为它们的寿命完全不同：
// 心事一天一换，记忆得能撑过一周。
//
// 记忆不是拿来自我感动的：它唯一的出口是台词。所以每条都带 type 和几个字段，
// 说话时按 type 取"还没说过的那条"，说完就标记，不再复读。

const SAVE_KEY = 'my-world-memory-v1';

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

// 记忆里的"几天前"必须跟说话人用的是同一条时间线。
// 世界现在 4 小时过完一天，世界日跑得比真实日期快；拿真实今天去减，
// 会算出负数（未来的日子），"上回那件事"就永远不过期。
function dayIndex(day) {
  const [y, m, d] = String(day || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

function daysBetween(day, today) {
  const a = dayIndex(day);
  const b = dayIndex(today);
  if (a === null || b === null) return null;
  // 存档里可能有"未来"的旧记录（时区/改过时钟）：当作今天，别把它判成永不过期
  return Math.max(0, b - a);
}

// 每类记忆怎么说出口。函数拿整条记录，所以能带上"拿铁""可颂"这种具体的名字
const SAY = {
  missed: [
    () => '上次你走开了，我那句话还没说完。',
    () => '上回你走得急，我张了张嘴，没喊住你。'
  ],
  bought: [
    (e) => `你上次买的是${e.good}吧？`,
    (e) => `${e.good}你上回也拿的一样的。`,
    (e) => `我还记着你买${e.good}那天。`
  ],
  aided: [
    (e) => `${e.what}那件事，我一直记着是你帮的。`,
    (e) => `上回${e.what}，要不是你，我还在那儿耗着。`
  ],
  talked: [
    () => '前两天在街上碰见你那回，我回去想了一阵。'
  ],
  date: [
    (e) => `那天${e.what || '一起走的那段路'}，我后来想起来还觉得挺好的。`,
    () => '上回一起走那段路，风挺舒服的。'
  ],
  promise: [
    (e) => `${e.what || '下次的约'}，我还记着呢。`,
    () => '你答应过我的事，我可没忘。'
  ],
  repair: [
    () => '上回那件事，你后来有认真说，我记着。',
    () => '吵完还能坐下来，这一点不容易。'
  ],
  confession: [
    () => '那天你说的话，我回去想了很久。'
  ],
  // 每天的反思本来就是"她想说的话"，所以原样说出来
  reflection: [
    (e) => e.what || '昨天想了一晚上，也没想出什么。'
  ],
  crafted: [
    (e) => `${e.what || '那件家具设计'}，后来收尾了吗？`
  ]
};

// 核心里程碑事件：永久留存（上限 24 条），不会被日常买面包、闲聊挤出 64 格流水。
const MILESTONE_TYPES = new Set(['date', 'confession', 'repair', 'missed', 'promise']);

export function createMemory({ id = 'fox', size = 64, storageKey = SAVE_KEY, dayProvider = null } = {}) {
  const key = `${storageKey}.${id}`;
  const milestoneKey = `${key}.milestones`;
  let list = [];
  let milestones = [];
  // 默认用真实日期；镇上的生活传世界日进来，记忆才跟世界时钟对得上
  let dayOf = typeof dayProvider === 'function' ? dayProvider : () => dayKey();

  try {
    const rawM = JSON.parse(localStorage.getItem(milestoneKey) || 'null');
    if (Array.isArray(rawM)) {
      milestones = rawM
        .filter((e) => e && typeof e.type === 'string')
        .slice(-24)
        .map((e) => ({ t: Number(e.t) || 0, day: String(e.day || ''), type: e.type, what: e.what || null }));
    }
  } catch { milestones = []; }

  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(raw)) {
      list = raw
        .filter((e) => e && typeof e.type === 'string')
        .slice(-size)
        .map((e) => ({
          t: Number(e.t) || 0,
          day: String(e.day || ''),
          type: e.type,
          said: Boolean(e.said),
          good: e.good || null,
          shop: e.shop || null,
          amount: Number(e.amount) || 0,
          what: e.what || null,
          key: e.key || null
        }));
    }
  } catch (error) { /* 存档坏了就当今天第一次记事 */ }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(list.slice(-size)));
      localStorage.setItem(milestoneKey, JSON.stringify(milestones.slice(-24)));
    } catch (error) { /* 隐私模式：这一会儿还记得，回头就忘 */ }
  }

  // 记一笔。同一件事同一天不重复记（不然"买过可颂"会堆成十行）
  function note(type, payload = {}) {
    const day = dayOf();
    const dup = list.find((e) => e.type === type && e.day === day
      && e.good === (payload.good ?? null) && e.what === (payload.what ?? null));
    if (dup) {
      dup.t = Date.now();
      save();
      return dup;
    }
    const entry = {
      t: Date.now(),
      day,
      type,
      said: false,
      good: payload.good ?? null,
      shop: payload.shop ?? null,
      amount: Math.round(payload.amount || 0),
      what: payload.what ?? null,
      key: payload.key ?? null
    };
    list.push(entry);
    // 心事每 20~40 秒就一条，64 格不到半小时就把约会、失约、告白这些"真发生过的事"
    // 挤出去了——那才是她该记住的。心事只留最近三条：它是"此刻在想什么"，不是日记。
    if (type === 'thought') {
      let seen = 0;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].type !== 'thought') continue;
        seen += 1;
        if (seen > 3) list.splice(i, 1);
      }
    }
    if (list.length > size) list.splice(0, list.length - size);
    if (MILESTONE_TYPES.has(type)) {
      const mDup = milestones.find((e) => e.type === type && e.day === day && e.what === (payload.what ?? null));
      if (!mDup) {
        milestones.push({ t: entry.t, day, type, what: entry.what });
        if (milestones.length > 24) milestones.splice(0, milestones.length - 24);
      }
    }
    save();
    return entry;
  }

  function find(type, filter = null, { maxAge = null } = {}) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const e = list[i];
      if (e.type !== type) continue;
      if (filter && !filter(e)) continue;
      if (maxAge !== null) {
        const age = daysBetween(e.day, dayOf());
        if (age === null || age > maxAge) continue;
      }
      return e;
    }
    return null;
  }

  // 取一条还没说过的、最近发生的记忆；取出来就标记成"说过了"
  function take(type, { filter = null, maxAge = 6 } = {}) {
    const e = find(type, (item) => !item.said && (!filter || filter(item)), { maxAge });
    if (!e) return null;
    e.said = true;
    save();
    return e;
  }

  // 把记忆变成台词。一次最多两句，多了就变成背账本。
  //   only: 只取这几类（rdora 不能提直播相关的事，她压根没录这类，传进来也没用）
  function script({ only = null, shopId = null, limit = 2 } = {}) {
    const out = [];
    const order = ['missed', 'date', 'promise', 'repair', 'confession', 'reflection', 'bought', 'aided', 'talked'];
    for (const type of order) {
      if (out.length >= limit) break;
      if (only && !only.includes(type)) continue;
      const filter = type === 'bought' && shopId
        ? (e) => e.shop === shopId
        : null;
      const entry = take(type, { filter });
      if (!entry) continue;
      const pool = SAY[type];
      if (!pool) continue;
      const line = pool[Math.floor(Math.random() * pool.length)](entry);
      if (line && !out.includes(line)) out.push(line);
    }
    return out;
  }

  function state() {
    return {
      count: list.length,
      recent: list.slice(-8).map((e) => ({ type: e.type, day: e.day, good: e.good, what: e.what, said: e.said })),
      milestones: milestones.slice(-6).map((e) => ({ type: e.type, day: e.day, what: e.what })),
      // 自检用：隔了几天还记得那件事
      oldestDay: list.length ? list[0].day : null,
      today: list.filter((e) => e.day === dayOf()).length
    };
  }

  return {
    id,
    note,
    find,
    take,
    script,
    state,
    clear() { list = []; milestones = []; save(); return state(); },
    setDayProvider(fn) { if (typeof fn === 'function') dayOf = fn; return dayOf(); },
    get raw() { return list; }
  };
}

export const MEMORY_TYPES = ['missed', 'date', 'promise', 'repair', 'confession', 'reflection', 'crafted', 'bought', 'aided', 'talked', 'ate', 'earned', 'saved', 'skipped', 'thought'];
