
(() => {
  const q = new URLSearchParams(location.search);
  const token = q.get('token') || '';
  const frame = document.getElementById('game');
  frame.src = `/?${token ? `token=${encodeURIComponent(token)}&` : ''}live=1&auto=1`;

  const SAVE_KEY = 'my-world-long-life-v1';
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const num = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;

  function loadLife() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (raw && raw.version === 1) return raw;
    } catch {}
    return {
      version: 1,
      day: 0,
      period: '',
      goal: null,
      roomMode: null,
      roomSince: 0,
      sleepDay: 0,
      workDay: 0,
      eatAt: 0,
      talkAt: 0,
      counters: { work: 0, talk: 0, buy: 0, sleep: 0, explore: 0, social: 0 },
      history: [],
      lastAction: 0,
      lastSummary: '',
      plan: null,
      pos: null,
      scene: 'street',
      room: null
    };
  }

  let life = loadLife();
  let world = null;
  let busy = false;
  let started = false;
  let talkStarted = 0;
  let morningDay = 0;
  let planPending = false;
  let planError = '';

  function saveLife() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(life)); } catch {}
  }

  function api() {
    try {
      const w = frame.contentWindow;
      if (!w || !w.myWorld) return null;
      world = w;
      return w.myWorld;
    } catch { return null; }
  }

  function dist(a, b) {
    if (!a || !b) return Infinity;
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  function dayHash(day) {
    let h = 0;
    for (const ch of String(day)) h = (h * 131 + ch.charCodeAt(0)) % 9973;
    return h;
  }

  function chooseGoal(day) {
    const goals = ['earn', 'social', 'explore', 'rest', 'earn'];
    return goals[dayHash(day) % goals.length];
  }

  function newDay(clock) {
    if (!clock) return;
    const day = num(clock.day, 1);
    if (life.day === day) return;
    if (life.day > 0) {
      const summary = `第${life.day}天：工作${life.counters.work}次，说话${life.counters.talk}次，探索${life.counters.explore}次`;
      life.history.push({ day: life.day, summary });
      if (life.history.length > 14) life.history.shift();
      life.lastSummary = summary;
    }
    life.day = day;
    life.goal = chooseGoal(day);
    life.workDay = 0;
    life.eatAt = 0;
    life.talkAt = 0;
    life.period = '';
    life.plan = null;
    life.roomMode = null;
    saveLife();
  }

  function note(type, payload = {}) {
    try { api()?.memory?.note?.(type, payload); } catch {}
  }

  function roomTimeout() {
    return Date.now() - life.roomSince > 15000;
  }

  async function leaveRoom(api) {
    life.roomMode = null;
    life.roomSince = 0;
    saveLife();
    try { api.goStreet?.(); } catch {}
    await sleep(1200);
  }

  async function ensureWork(api, p) {
    if (life.workDay === life.day) return false;
    life.roomMode = 'work';
    life.roomSince = Date.now();
    saveLife();
    try {
      await api.brain.goto('home');
      await sleep(700);
      const started = api.work.start();
      if (!started?.running || started.blocked) {
        await leaveRoom(api);
        return false;
      }
      api.work.boost?.(10);
      await sleep(4500);
      const state = api.work.state();
      if (state?.running) api.work.finish();
      life.workDay = life.day;
      life.counters.work += 1;
      note('aided', { what: '今天在家做完了一件活' });
      try { api.rora.note?.('gained', { amount: 68 }); } catch {}
      saveLife();
    } catch {}
    await leaveRoom(api);
    return true;
  }

  async function ensureEat(api, p) {
    if (Date.now() - life.eatAt < 90000) return false;
    // 先记冷却，失败也不会在超市门口无限重试。
    life.eatAt = Date.now();
    life.roomMode = 'eat';
    life.roomSince = Date.now();
    saveLife();
    let entered = false;
    try {
      await api.enterRoom?.('market');
      await sleep(900);
      const r = api.brain.perceive?.();
      entered = r?.scene === 'room' && r?.room?.buildingId === 'market';
      if (entered) {
        // 商品名必须用真实菜单名；“面包”不是商品名，会买不到。
        await api.brain.buy(['全麦面包'], { timeout: 12000 });
        const result = api.needs?.eat?.();
        if (result?.ok || result?.good) {
          life.counters.buy += 1;
          note('bought', { good: result.good || result.name || '全麦面包', shop: 'market' });
          saveLife();
        }
      }
    } catch {}
    await leaveRoom(api);
    return true;
  }

  async function sleepAtHome(api, p) {
    if (life.sleepDay === life.day) return false;
    life.roomMode = 'sleep';
    life.roomSince = Date.now();
    saveLife();
    try {
      await api.brain.goto('home');
      await sleep(500);
      // 床/沙发都在客厅这一侧；走到最近的躺位再坐下。
      await api.brain.walkTo(9.5, 2.9, { timeout: 7000 });
      api.brain.sit();
      life.sleepDay = life.day;
      life.counters.sleep += 1;
      note('talked', { what: '今天早早回家躺下了' });
      saveLife();
    } catch {}
    return true;
  }

  async function social(api, p) {
    const companion = p.companion;
    if (companion && !companion.asleep && Date.now() - life.talkAt > 50000) {
      const d = dist(p.position, { x: companion.x, z: companion.z });
      if (d < 3.1 || Math.random() < 0.55) {
        busy = true; busySince = Date.now();
        try {
          if (d >= 3.1) await api.brain.walkTo(companion.x - 1.4, companion.z + 0.7, { timeout: 8000 });
          api.rora.talk();
          talkStarted = Date.now();
          life.talkAt = Date.now();
          life.counters.talk += 1;
          life.counters.social += 1;
          note('talked', { what: '和 rora 在街上说了几句' });
          try { api.rora.note?.('talked', { what: '和 fox 在街上说了几句' }); } catch {}
          saveLife();
        } catch {}
        busy = false;
        await sleep(2200 + Math.random() * 2800);
        return true;
      }
    }
    const person = (api.people?.nearby?.(7) || []).find((n) => n && n.id);
    if (person) {
      busy = true; busySince = Date.now();
      try {
        await api.brain.walkTo(person.x, person.z + 0.7, { timeout: 7000 });
        api.people.talk(person.id);
        life.counters.social += 1;
        note('talked', { what: `和 ${person.name || '镇上的人'} 说了几句` });
        saveLife();
      } catch {}
      busy = false;
      await sleep(1800 + Math.random() * 2600);
      return true;
    }
    return false;
  }

  let busySince = 0;
  async function requestPlan(apiNow, p) {
    if (planPending || life.plan) return;
    planPending = true;
    try {
      const state = {
        day: life.day,
        period: p.time?.period || '',
        weather: p.weather || null,
        needs: p.needs || null,
        relationship: p.relationship || null,
        companion: p.companion || null,
        history: life.history.slice(-3),
        counters: life.counters
      };
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'system',
              content: '你是 Fox 的生活计划器。只输出一个 JSON，不要 Markdown、不要解释。JSON 字段：goal（earn/social/rest/explore 之一）、morning、afternoon、evening（各一句很短的中文）、note（一句）。计划要像普通人过日子，不要每句都围着 Rora。'
            },
            { role: 'user', content: `当前状态：${JSON.stringify(state)}。请给 Fox 安排今天。` }
          ]
        })
      });
      if (!res.ok) throw new Error(`http-${res.status}`);
      const data = await res.json();
      const raw = String(data?.reply || '');
      const match = raw.match(/\{[\s\S]*\}/);
      const plan = match ? JSON.parse(match[0]) : null;
      if (plan && ['earn', 'social', 'rest', 'explore'].includes(plan.goal)) {
        life.plan = plan;
        life.goal = plan.goal;
        saveLife();
      }
    } catch (e) {
      planError = String(e?.message || e);
      life.plan = life.plan || { goal: life.goal || 'earn', note: '按自己的节奏过' };
      saveLife();
    } finally {
      planPending = false;
    }
  }

  async function act() {
    if (busy) {
      if (Date.now() - busySince > 22000) { try { api()?.brain?.stop?.(); } catch {} busy = false; }
      else return;
    }
    const apiNow = api();
    if (!apiNow) return;
    const p = apiNow.brain?.perceive?.();
    if (!p) return;
    // 记录当前位置，刷新后由导演把 Fox 带回上次站的地方。
    if (p.scene === 'street') {
      life.pos = { x: +p.position.x.toFixed(2), z: +p.position.z.toFixed(2) };
      life.scene = 'street';
    } else {
      life.scene = 'room';
      life.room = p.room || null;
      life.pos = { x: +p.position.x.toFixed(2), z: +p.position.z.toFixed(2) };
    }
    saveLife();
    const clock = apiNow.time?.clock?.();
    if (clock) newDay(clock);
    if (!life.plan && !planPending) requestPlan(apiNow, p);

    if (!started) {
      started = true;
      try { world.__foxAutonomy?.setEnabled?.(false); } catch {}
      await sleep(1600);
      if (life.pos) {
        busy = true;
        try {
          if (life.scene === 'room' && life.room?.buildingId) {
            await apiNow.enterRoom(life.room.buildingId, life.room.floor || 0);
            await apiNow.brain.walkTo(life.pos.x, life.pos.z, { timeout: 7000 });
          } else {
            await apiNow.brain.walkTo(life.pos.x, life.pos.z, { timeout: 9000 });
          }
        } catch {}
        busy = false;
      }
    }
    if (world.__foxAutonomy?.setEnabled) world.__foxAutonomy.setEnabled(false);

    const now = Date.now();
    if (now - life.lastAction < 1200) return;
    life.lastAction = now;

    // 在室内：这是主动进去工作/吃饭/睡觉，不是卡住。
    if (p.scene !== 'street') {
      if (life.roomMode === 'sleep') {
        const period = p.time?.period || '';
        if (period !== 'night') {
          try { apiNow.brain.stand(); } catch {}
          await leaveRoom(apiNow);
        }
        return;
      }
      if (life.roomMode === 'work' || life.roomMode === 'eat') {
        if (roomTimeout()) await leaveRoom(apiNow);
        return;
      }
      if (roomTimeout()) await leaveRoom(apiNow);
      return;
    }

    const period = p.time?.period || '';
    if (period !== life.period) {
      life.period = period;
      saveLife();
      await sleep(900 + Math.random() * 1600);
    }
    // 一段对话超过 18 秒就由导演收尾。真人不会站着把十二句台词全念完，
    // 更不会在同一个地方被对话钉死，后面的工作/回家路线全停掉。
    if (p.talking) {
      if (!talkStarted) talkStarted = now;
      if (now - talkStarted > 18000) {
        try { apiNow.rora.close(); } catch {}
        talkStarted = 0;
        life.talkAt = now;
        saveLife();
        await sleep(1200);
      }
      return;
    }
    talkStarted = 0;
    if (p.walking) return;

    // 清晨先进一趟家门，不是整天在街上。之后出来再决定今天做什么。
    if (period === 'dawn' && morningDay !== life.day) {
      morningDay = life.day;
      busy = true; busySince = Date.now();
      try {
        await apiNow.brain.goto('home');
        await sleep(4500 + Math.random() * 3500);
        apiNow.goStreet?.();
      } catch {}
      busy = false;
      await sleep(1200 + Math.random() * 1600);
      return;
    }

    const needs = p.needs || {};
    const hunger = num(needs.hunger, 0);
    const fatigue = num(needs.fatigue, 0);

    // 生存优先：饿、困、雨。
    if (hunger > 70) {
      if (await ensureEat(apiNow, p)) return;
    }
    if (fatigue > 86 && period === 'night') {
      if (await sleepAtHome(apiNow, p)) return;
    }
    if (p.weather?.raining && Math.random() < 0.6) {
      busy = true; busySince = Date.now();
      try { await apiNow.brain.goto('cafe'); await sleep(1800); await leaveRoom(apiNow); } catch {}
      busy = false;
      await sleep(1800 + Math.random() * 2400);
      return;
    }

    // 每天的长期目标。
    if (life.goal === 'earn' && period === 'day' && life.workDay !== life.day) {
      if (await ensureWork(apiNow, p)) return;
    }
    if (life.goal === 'social' && (period === 'dusk' || period === 'dawn')) {
      if (await social(apiNow, p)) return;
    }
    if (life.goal === 'rest' && period === 'night') {
      if (await sleepAtHome(apiNow, p)) return;
    }

    // 晚上回家，不一个人在街上熬到天亮。
    if (period === 'night' && Math.random() < 0.4) {
      if (await sleepAtHome(apiNow, p)) return;
    }

    // 白天工作；黄昏和 Rora 走一段；其余时间探索/坐着。
    if (period === 'day' && Math.random() < 0.5) {
      if (await ensureWork(apiNow, p)) return;
    }
    if (period === 'dusk' || period === 'dawn') {
      if (await social(apiNow, p)) return;
    }
    if (Math.random() < 0.18) {
      const seat = (p.nearby || []).find((n) => n.type === 'seat' && n.distance < 8);
      if (seat) {
        busy = true; busySince = Date.now();
        try { await apiNow.brain.walkTo(seat.x, seat.z, { timeout: 7000 }); apiNow.brain.sit(); } catch {}
        busy = false;
        await sleep(3200 + Math.random() * 5000);
        return;
      }
    }

    busy = true; busySince = Date.now();
    try {
      await apiNow.brain.exploreStep({ tries: 1, timeout: 12000 });
      life.counters.explore += 1;
      saveLife();
    } catch {}
    busy = false;
    await sleep(1800 + Math.random() * 4200);
  }

  window.__director = { get life() { return life; }, get busy() { return busy; }, get busySince() { return busySince; }, get planError() { return planError; }, act };
  setInterval(act, 2000);
  setTimeout(act, 2200);
})();
