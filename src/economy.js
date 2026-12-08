// 经济：钱要在镇上转起来，而不是从玩家口袋直接消失。
//
// 三条线：
//   店主  —— 你付的钱进他口袋；他补货要自己掏钱；镇民也会上门买东西，钱在镇里转
//   银行  —— 存款按天算利息（2%），是"先攒后花"的那条路
//   大件  —— 三件能真改数值的投入：作品卖得贵一点、木料便宜一点、直播分成高一点
//
// 所有账都在这里，钱包（玩家 / rora）还是各自独立，互不串。

import { GOODS } from './shop.js';

const SAVE_KEY = 'my-world-economy-v1';
const INTEREST_RATE = 0.02;
const STOCK_RATE = 0.55;      // 补一件货的进价 = 售价 × 0.55

// 每家店都有一个具体的人，不然"钱去哪了"这个问题永远没有答案
export const SHOPS = [
  {
    id: 'market', name: '超市',
    owner: { name: '陈嫂', role: '老板娘', line: '今天的番茄刚到，你要不要拿两个？' },
    coins: 2200
  },
  {
    id: 'book', name: '书店',
    owner: { name: '阿默', role: '店主', line: '书非借不能读，买了更要读。' },
    coins: 1200
  },
  {
    id: 'cafe', name: '咖啡馆',
    owner: { name: '阿晴', role: '咖啡师', line: '老样子？' },
    coins: 1400
  },
  {
    id: 'cinema', name: '星光影院',
    owner: { name: '老陈', role: '放映员', line: '今天这场，我特意调了焦距。' },
    coins: 2600
  },
  {
    id: 'mall', name: '商场',
    owner: { name: '苏姐', role: '经理', line: '新款都在里面，慢慢看。' },
    coins: 4200
  },
  {
    id: 'side-b', name: '洗衣店',
    owner: { name: '吴阿姨', role: '老板娘', line: '深色浅色分开放，我这儿不背锅。' },
    coins: 700
  },
  {
    id: 'side-c', name: '面包房',
    owner: { name: '周姨', role: '面包师', line: '刚出炉，还烫手。' },
    coins: 900
  }
];

// 大件：买完立刻改数值，不是摆着看的
export const UPGRADES = [
  {
    id: 'tools',
    name: '精细工具',
    cost: 480,
    desc: '作品售价 +12%',
    detail: '一套好凿子。收口干净了，卖得也贵一点。'
  },
  {
    id: 'wood-stock',
    name: '木料囤货',
    cost: 620,
    desc: '材料成本 -40%',
    detail: '一次进半年的料，单价压下来，不用每单现买。'
  },
  {
    id: 'broadcast',
    name: '直播补光与声卡',
    cost: 760,
    desc: '礼物分成 70% → 85%',
    detail: '观众看得清、听得清，平台抽得也少一点。'
  }
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createEconomy({ id = 'town', storageKey = SAVE_KEY } = {}) {
  const key = `${storageKey}.${id}`;
  const shops = new Map();
  for (const def of SHOPS) {
    shops.set(def.id, {
      ...def,
      owner: { ...def.owner },
      revenue: 0,
      stockSpend: 0,
      wageSpend: 0,
      sold: 0,
      visitors: 0
    });
  }

  let savings = 0;
  let interestEarned = 0;
  let platformCut = 0;
  const owned = new Set();
  let lastInterestDay = '';
  const log = [];

  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (raw) {
      savings = Math.max(0, Math.round(Number(raw.savings) || 0));
      interestEarned = Math.max(0, Math.round(Number(raw.interestEarned) || 0));
      platformCut = Math.max(0, Math.round(Number(raw.platformCut) || 0));
      lastInterestDay = String(raw.lastInterestDay || '');
      for (const line of raw.shops || []) {
        const shop = shops.get(line.id);
        if (!shop) continue;
        shop.coins = Math.max(0, Math.round(line.coins ?? shop.coins));
        shop.revenue = Math.max(0, Math.round(line.revenue || 0));
        shop.stockSpend = Math.max(0, Math.round(line.stockSpend || 0));
        shop.wageSpend = Math.max(0, Math.round(line.wageSpend || 0));
        shop.sold = Math.max(0, Math.round(line.sold || 0));
        shop.visitors = Math.max(0, Math.round(line.visitors || 0));
      }
      for (const upgradeId of raw.owned || []) {
        if (UPGRADES.some((item) => item.id === upgradeId)) owned.add(upgradeId);
      }
    }
  } catch (error) { /* 存档坏了就从今天重新记账 */ }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({
        savings,
        interestEarned,
        platformCut,
        lastInterestDay,
        owned: [...owned],
        shops: [...shops.values()].map((shop) => ({
          id: shop.id,
          coins: shop.coins,
          revenue: shop.revenue,
          stockSpend: shop.stockSpend,
          wageSpend: shop.wageSpend,
          sold: shop.sold,
          visitors: shop.visitors
        }))
      }));
    } catch (error) { /* 存不下也不挡生意 */ }
  }

  function note(entry) {
    log.unshift({ ...entry, at: Date.now() });
    if (log.length > 24) log.length = 24;
  }

  function shopFor(buildingId) {
    return shops.get(buildingId) || null;
  }

  // 顾客付钱：钱从顾客口袋进店主口袋
  function sell(buildingId, amount, noteText = '顾客结账') {
    const shop = shopFor(buildingId);
    const value = Math.max(0, Math.round(amount));
    if (!shop || !value) return null;
    shop.coins += value;
    shop.revenue += value;
    note({ type: 'sale', shop: shop.id, amount: value, text: noteText });
    save();
    return { shop: shop.name, owner: shop.owner.name, coins: shop.coins, amount: value };
  }

  // 补货预算：店主愿意花多少。钱越多的店补得越勤
  function stockBudget(buildingId) {
    const shop = shopFor(buildingId);
    if (!shop) return 0;
    return Math.max(0, Math.floor(shop.coins * 0.35));
  }

  // 发工钱：伙计的工钱从店里出。店里没钱就只能少给——
  // 这一条比"凭空发一笔钱"重要得多，不然 rora 的收入是天上掉的
  function payWage(buildingId, amount, who = '伙计') {
    const shop = shopFor(buildingId);
    const value = Math.max(0, Math.round(amount));
    if (!shop || !value) return 0;
    const paid = Math.min(value, shop.coins);
    shop.coins -= paid;
    shop.wageSpend += paid;
    note({ type: 'wage', shop: shop.id, amount: paid, text: who });
    save();
    return paid;
  }

  function spendStock(buildingId, cost) {
    const shop = shopFor(buildingId);
    const value = Math.max(0, Math.round(cost));
    if (!shop || !value) return 0;
    const paid = Math.min(value, shop.coins);
    shop.coins -= paid;
    shop.stockSpend += paid;
    note({ type: 'stock', shop: shop.id, amount: paid });
    save();
    return paid;
  }

  // 镇民上门：随机一位居民买一样东西，钱进店主口袋
  function visit(buildingId = null) {
    const list = buildingId ? [shopFor(buildingId)].filter(Boolean) : [...shops.values()];
    if (!list.length) return null;
    const shop = list[Math.floor(Math.random() * list.length)];
    const pool = Object.values(GOODS).filter((good) => good.price <= 70 && good.kind !== 'ticket');
    const good = pool[Math.floor(Math.random() * pool.length)];
    if (!good) return null;
    shop.coins += good.price;
    shop.revenue += good.price;
    shop.visitors += 1;
    shop.sold += 1;
    note({ type: 'visitor', shop: shop.id, amount: good.price, text: good.name });
    save();
    return { shop: shop.name, owner: shop.owner.name, good: good.name, amount: good.price, coins: shop.coins };
  }

  /* ---------------- 银行 ---------------- */

  function deposit(amount) {
    const value = Math.max(0, Math.round(amount));
    if (!value) return { ok: false, reason: 'nothing' };
    savings += value;
    note({ type: 'deposit', amount: value });
    save();
    return { ok: true, savings, amount: value };
  }

  function withdraw(amount) {
    const value = Math.max(0, Math.round(amount));
    if (!value) return { ok: false, reason: 'nothing' };
    if (value > savings) return { ok: false, reason: 'not-enough-savings', savings };
    savings -= value;
    note({ type: 'withdraw', amount: value });
    save();
    return { ok: true, savings, amount: value };
  }

  function dayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  // 每天清晨结一次利息：钱放着也有点用，但不多
  // force 只给自检用：同一天里想验一遍算式，不用真等到明天
  function payInterest({ force = false, today = null } = {}) {
    const todayKey = today || dayKey();
    if (!force && lastInterestDay === todayKey) return { paid: 0, savings, settled: false };
    lastInterestDay = todayKey;
    const paid = Math.floor(savings * INTEREST_RATE);
    if (paid > 0) {
      savings += paid;
      interestEarned += paid;
      note({ type: 'interest', amount: paid });
    }
    save();
    return { paid, savings, settled: true };
  }

  /* ---------------- 大件 ---------------- */

  function buyUpgrade(upgradeId, wallet) {
    const def = UPGRADES.find((item) => item.id === upgradeId);
    if (!def) return { ok: false, reason: 'unknown' };
    if (owned.has(upgradeId)) return { ok: false, reason: 'already-owned' };
    if (!wallet) return { ok: false, reason: 'no-wallet' };
    // 存款也认：钱在银行里也能拿出来买大件
    if (wallet.coins < def.cost) {
      const short = def.cost - wallet.coins;
      if (savings >= short) {
        const moved = withdraw(short);
        if (!moved.ok) return { ok: false, reason: 'not-enough-coins', short };
        // 取出来的钱要真的回到钱包里，不然"取现"只是账面上的减法
        wallet.add(short, '取现 · 买大件');
      } else {
        return { ok: false, reason: 'not-enough-coins', short: def.cost - wallet.coins - savings };
      }
    }
    if (!wallet.spend(def.cost, `大件 · ${def.name}`)) {
      return { ok: false, reason: 'not-enough-coins', short: def.cost - wallet.coins };
    }
    owned.add(upgradeId);
    note({ type: 'upgrade', id: upgradeId, amount: def.cost, text: def.name });
    save();
    return { ok: true, ...def, coins: wallet.coins };
  }

  // 买了的东西在这里体现为乘数
  function bonus() {
    return {
      price: owned.has('tools') ? 1.12 : 1,
      material: owned.has('wood-stock') ? 0.6 : 1,
      share: owned.has('broadcast') ? 0.85 : 0.7
    };
  }

  // 礼物分成：100 礼物分 = 1 世界币，平台抽走一部分
  function pocketGift(points = 0) {
    const gross = Math.max(0, Number(points) || 0) / 100;
    const share = bonus().share;
    const coins = Math.round(gross * share);
    platformCut += Math.max(0, Math.round(gross - coins));
    save();
    return { points, gross: +gross.toFixed(2), coins, share };
  }

  function state() {
    return {
      shops: [...shops.values()].map((shop) => ({
        id: shop.id,
        name: shop.name,
        owner: shop.owner.name,
        role: shop.owner.role,
        coins: shop.coins,
        revenue: shop.revenue,
        stockSpend: shop.stockSpend,
        wageSpend: shop.wageSpend,
        sold: shop.sold,
        visitors: shop.visitors
      })),
      savings,
      interestEarned,
      interestRate: INTEREST_RATE,
      platformCut,
      upgrades: UPGRADES.map((item) => ({ ...item, owned: owned.has(item.id) })),
      bonus: bonus(),
      log: log.slice(0, 6)
    };
  }

  return {
    shopFor,
    sell,
    visit,
    stockBudget,
    spendStock,
    payWage,
    deposit,
    withdraw,
    payInterest,
    buyUpgrade,
    bonus,
    pocketGift,
    state,
    reset({ keepShops = false } = {}) {
      for (const def of SHOPS) {
        const shop = shops.get(def.id);
        shop.coins = keepShops ? shop.coins : def.coins;
        shop.revenue = 0;
        shop.stockSpend = 0;
        shop.wageSpend = 0;
        shop.sold = 0;
        shop.visitors = 0;
      }
      savings = 0;
      interestEarned = 0;
      platformCut = 0;
      owned.clear();
      lastInterestDay = '';
      log.length = 0;
      save();
      return state();
    },
    get savings() { return savings; }
  };
}
