import { createNeeds, foodValue } from './needs.js';
import { createWallet } from './shop.js';
import { createMemory } from './memory.js';

// 一条"日子"：身体（饿、累、心情、七情六欲）+ 钱包 + 记忆 + 一本日账。
//
// 狐狸和 rora 各有一条，用的是同一份实现——这就是"除了看不见弹幕和礼物，其他都一样"：
// 直播是外面的事（live.js 只接了狐狸），日子本身没有第二种写法。
//
// 日账存在的理由很简单：钱只有"进"和"出"两个方向，一天下来总要能对上。
// 对不上就说明有人在凭空造钱，那这个镇子就是布景。

const SAVE_KEY = 'my-world-life-v1';
const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function dayBefore(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() - 1);
  return dayKey(date);
}

const emptyBook = () => ({ income: 0, spend: 0, saved: 0, lines: [] });

export function createLife({
  id = 'fox',
  name = '',
  coins = 300,
  storageKey = SAVE_KEY,
  needsKey = 'my-world-needs-v1'
} = {}) {
  const key = `${storageKey}.${id}`;
  let dayProvider = () => dayKey();
  const needs = createNeeds({ id, storageKey: needsKey });
  const wallet = createWallet({ id, coins });
  // 记忆跟着同一条时间线（世界日），不然 4 小时一天时"上回"会记很久
  const memory = createMemory({ id, dayProvider: () => dayProvider() });

  let savings = 0;          // 她攒下来的钱：不花，但也不在钱包里
  let lastSettle = '';      // 上次结算到哪一天
  let books = {};           // { '2026-11-18': { income, spend, saved, lines } }

  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (raw) {
      savings = Math.max(0, Math.round(Number(raw.savings) || 0));
      lastSettle = String(raw.lastSettle || '');
      for (const [day, book] of Object.entries(raw.books || {})) {
        if (!book) continue;
        books[day] = {
          income: Math.max(0, Math.round(Number(book.income) || 0)),
          spend: Math.max(0, Math.round(Number(book.spend) || 0)),
          saved: Math.max(0, Math.round(Number(book.saved) || 0)),
          lines: Array.isArray(book.lines) ? book.lines.slice(-14) : []
        };
      }
      // 只留最近十天的账
      const days = Object.keys(books).sort();
      while (days.length > 10) delete books[days.shift()];
    }
  } catch (error) { /* 账本坏了就从今天开始记 */ }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ savings, lastSettle, books }));
    } catch (error) { /* 存不下也不挡过日子 */ }
  }

  // 结算期间，所有进出都记到被结算的那一天——不然"补记昨天的账"会写进今天
  let posting = null;

  function book(day = null) {
    const target = day || posting || dayKey();
    if (!books[target]) books[target] = emptyBook();
    return books[target];
  }

  function line(dir, amount, reason) {
    const b = book();
    b.lines.push({ dir, amount: Math.round(amount), reason, at: Date.now() });
    if (b.lines.length > 14) b.lines.shift();
  }

  // 进账：钱真的到钱包里，账本上记一行
  function earn(amount, reason = '收入') {
    const value = Math.max(0, Math.round(amount));
    if (!value) return 0;
    wallet.add(value, reason);
    book().income += value;
    line('in', value, reason);
    save();
    return value;
  }

  // 出账：钱不够就不花，返回 false——不制造负数
  function pay(amount, reason = '开销') {
    const value = Math.max(0, Math.round(amount));
    if (!value) return false;
    if (!wallet.spend(value, reason)) return false;
    book().spend += value;
    line('out', value, reason);
    save();
    return true;
  }

  // 攒起来：从钱包挪到储蓄。它既不是花掉，也不能算"结余"，单独一格
  function putAside(amount, reason = '攒起来') {
    const value = Math.max(0, Math.round(amount));
    if (!value) return 0;
    if (!wallet.spend(value, reason)) return 0;
    savings += value;
    book().saved += value;
    line('save', value, reason);
    save();
    return value;
  }

  function takeSavings(amount, reason = '取出') {
    const value = Math.min(Math.max(0, Math.round(amount)), savings);
    if (!value) return 0;
    savings -= value;
    wallet.add(value, reason);
    // 储蓄取回钱包是"存起"的逆操作，不是今天的收入：冲减账上的 saved，
    // 但不记 in、不加 income——否则 net 会被同一笔钱算两遍，账面永远对不上。
    const b = book();
    b.saved = Math.max(0, b.saved - value);
    save();
    return value;
  }

  function tick(dt, options = {}) {
    needs.tick(dt, options);
  }

  function eat(good = {}) {
    const result = needs.feed(good);
    memory.note('ate', { good: good.name || '东西', amount: good.price || 0 });
    return result;
  }

  // 一天的结算：先把工钱发下来，再扣固定开销，最后把账"抹平"。
  //
  // 最后这一步是"收支平衡"的机制，不是作弊：
  //   昨天净得多 → 她把多的存起来（人是会攒钱的）
  //   昨天净得少 → 她多接一班（人是会加班的）
  // 于是任何一天结束时，她的净额都落在 ±10 之间，钱包不会无限涨、也不会饿死。
  function settle({
    wage = 0,
    employer = null,       // 发工钱的地方：业务上是一间店，真扣它的钱袋
    fixed = 0,             // 固定开销（在家吃的两顿、水电）
    fixedReason = '伙食',
    fixedTo = null,        // 固定开销付给谁（一间店）
    today = dayProvider()
  } = {}) {
    if (lastSettle === today) return { ok: false, reason: 'already', balance: balance(today) };
    lastSettle = today;
    posting = today;

    // ① 工钱：雇主给不出就少给，账上记实发的数
    let paid = 0;
    if (wage > 0) {
      paid = employer ? employer(wage) : wage;
      if (paid > 0) earn(paid, '工钱');
    }

    // ② 固定开销：在家吃的、水电。这笔钱是付给别人的，不是凭空消失
    let spentFixed = 0;
    if (fixed > 0 && wallet.coins >= fixed) {
      if (pay(fixed, fixedReason)) {
        spentFixed = fixed;
        if (fixedTo) fixedTo(fixed);
      }
    }

    // ③ 把昨天的账抹平（结算的是昨天：今天刚开始，本来就没花什么）
    const yday = dayBefore(today);
    const ybook = books[yday];
    let corrected = 0;
    let correctedBy = '';
    if (ybook) {
      // 这一笔要算在昨天头上：抹平的是昨天那个数字，不是今天的
      posting = yday;
      const net = ybook.income - ybook.spend - ybook.saved;
      if (net > 14) {
        corrected = putAside(net - 8, '把多的存起来');
        correctedBy = 'save';
      } else if (net < -6) {
        // 入不敷出：多接一班。加班费还是那间店出
        const want = Math.ceil(-net) + 2;
        const got = employer ? employer(want) : want;
        if (got > 0) {
          earn(got, '加班');
          corrected = got;
          correctedBy = 'overtime';
        }
      }
      posting = today;
    }

    save();
    posting = null;
    return {
      ok: true,
      wage: paid,
      fixed: spentFixed,
      corrected,
      correctedBy,
      balance: balance(yday)
    };
  }

  function balance(day = dayProvider()) {
    const b = books[day] || emptyBook();
    const net = b.income - b.spend - b.saved;
    return {
      day,
      income: b.income,
      spend: b.spend,
      saved: b.saved,
      net,
      coins: wallet.coins,
      savings,
      // 净额落在 ±12 之内就算过得下去
      ok: Math.abs(net) <= 12,
      lines: b.lines.slice(-6)
    };
  }

  function state() {
    return {
      id, name,
      needs: needs.state(),
      wallet: wallet.state(),
      balance: balance(),
      savings,
      memory: memory.state(),
      // 钱包里紧不紧：行为层拿它决定吃贵的还是吃便宜的
      tight: wallet.coins < 40
    };
  }

  return {
    id,
    name,
    needs,
    wallet,
    memory,
    earn,
    pay,
    putAside,
    takeSavings,
    tick,
    eat,
    settle,
    setDayProvider(fn) {
      if (typeof fn === 'function') dayProvider = fn;
      memory.setDayProvider?.(dayProvider);
      return dayProvider();
    },
    balance,
    state,
    save,
    get savings() { return savings; },
    get coins() { return wallet.coins; },
    // 生鲜这类东西吃下去值多少，行为层要用
    value: foodValue,
    // 自检 / 调参
    setNeeds: (values) => needs.set(values)
  };
}

export { clamp };
