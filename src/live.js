// 直播：观众是"外界"，看得见、听得见，但动不了这个世界。
// 弹幕和礼物只进牵挂值（心情、灵感、家里的小东西），永远不碰好感度。
// 关键规则：只有狐狸知道有观众；rora 的感知里从来没有这一层，她以为对面就是男朋友本人在自言自语。
// 礼物按 100 礼物分 = 1 世界币折算，平台再抽一部分（默认 30%）——外面给的钱不是白来的。

const POINTS_PER_COIN = 100;

const NAMES = [
  '路过的橘猫', '海边的风', '今天也想躺平', '巷口修表匠', '十二点睡',
  '不吃香菜', '半糖去冰', '早八人', '屋顶看星星', '一只柴',
  '螺丝刀小姐', '慢半拍', '雨停了', '旧书摊', '深夜面包房'
];

const CHATTER = [
  '这个榫卯看着好舒服',
  '主播手好稳',
  '桌子能不能出个矮一点的版本',
  '第一次来，这是在做什么',
  '木头颜色真好看',
  '这个灯我想买',
  '他是不是有点困了',
  '背景里那是谁啊',
  '求个尺寸',
  '这活儿收多少钱',
  '刚下班，来看一会儿',
  '桌子腿能不能细一点',
  '今天月色不错',
  '主播会做椅子吗',
  '截图了，回头照着做一个'
];

// 礼物以"礼物分"计价：100 分 = 1 世界币。一杯奶茶 600 分，就是 6 币
const GIFTS = [
  { name: '一杯热奶茶', value: 600 },
  { name: '一盏小灯', value: 1200 },
  { name: '一束洋甘菊', value: 2000 },
  { name: '一把刨子', value: 4500 },
  { name: '一块胡桃木板', value: 8800 }
];

// 没有说话大脑时的兜底回应：短、像人、不抢戏
const REPLIES = [
  '嗯，尺寸我记下来了。',
  '这个得慢一点，收口容易崩。',
  '谢谢，不过今晚得把这单做完。',
  '你也还没睡啊。',
  '矮一点的版本可以做，明天吧。',
  '这块料是上周挑的，纹理好。',
  '灯是我自己做的，不卖。',
  '有点困，但还撑得住。'
];

// 礼物按金额档位反应：小额一句带过，大额会愣一下、记住人。
// 真人不会把所有礼物都念成同一句"谢谢你的礼物"。
const GIFT_TIERS = [
  { min: 0, lines: ['收到了。', '嗯，看见了。', '谢啦。'] },
  { min: 1000, lines: ['这个心意我收下了。', '正好缺盏灯，谢了。'] },
  { min: 4000, lines: ['这么贵重，我给你留件东西。', '手上的活我记着你这份。'] },
  { min: 8000, lines: ['愣了一下，这真不能白收。', '这分量太重，我记你很久。'] }
];

// 回话的最小间隔：真人手上有活，不可能一秒一句。
const MIN_REPLY_GAP = 4200;

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function tierFor(points) {
  let tier = GIFT_TIERS[0];
  for (const item of GIFT_TIERS) if (points >= item.min) tier = item;
  return tier;
}

export function createLive({ wallet, voice, log, onGift, share, isBusy = () => false, simulate = true } = {}) {
  let on = false;
  let viewers = 0;
  let giftTotal = 0;      // 礼物分
  let giftCoins = 0;      // 到手的世界币
  let platformCut = 0;    // 平台抽走的
  let warmth = 0;         // 牵挂值：只影响心情与灵感
  let timer = 4;
  let simulated = Boolean(simulate);
  let externalViewers = null;
  let responder = null;   // 外部大脑接管对话：async (msg) => string
  let muted = false;
  let lastReplyAt = 0;    // 上次开口的时间，节流用
  let replies = 0;        // 真开口次数
  let suppressed = 0;     // 听见但没回的次数（忙、没到间隔、不想搭）
  let lastReply = '';     // 最近一次真说出口的话，供自检/面板观察
  const giftGivers = new Map();  // 记住谁送过礼物，回头能说"又来了"
  const messages = [];

  function remember(msg) {
    messages.unshift(msg);
    if (messages.length > 40) messages.length = 40;
  }

  // 分成比例跟着大件走：买了补光和声卡，平台抽得少一点
  function shareRate() {
    const value = typeof share === 'function' ? Number(share()) : NaN;
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.7;
  }

  function gift(msg) {
    const points = Math.max(0, Math.round(msg.value || 0));
    const gross = points / POINTS_PER_COIN;
    const rate = shareRate();
    // 不足 1 币的礼物不能凭空造钱：1 分礼物按 0.01 币算，分不到就是 0
    const coins = Math.max(0, Math.round(gross * rate));
    const cut = Math.max(0, Math.round(gross - coins));
    giftTotal += points;
    giftCoins += coins;
    platformCut += cut;
    // 牵挂按"分"算，跟原来同一个量级：600 分 ≈ 原来 6 元的温度
    warmth = Math.min(100, warmth + Math.max(1, points * 0.0035));
    wallet?.add(coins, `直播礼物 · ${msg.user}`);
    onGift?.({ ...msg, points, gross: +gross.toFixed(2), coins, cut, share: rate });
    log?.(`${msg.user} 送出「${msg.gift}」· ${points} 分 → ${coins} 世界币（平台 ${cut}）`);
    const repeat = giftGivers.get(msg.user) || 0;
    giftGivers.set(msg.user, repeat + 1);
    // 正在睡觉或和 Rora 说话时不抢麦，礼物账和记忆照样记下
    if (!muted && !isBusy?.()) reactToGift(msg, points, repeat);
    else suppressed += 1;
    return coins;
  }

  // 礼物反应：有大脑让大脑按档位说，没大脑用档位兜底；回头客另说一句
  function reactToGift(msg, points, repeat) {
    const tier = tierFor(points);
    const fallback = repeat > 0 && points >= 1000
      ? `又是你啊，记着了。`
      : pick(tier.lines);
    void say({
      ...msg,
      text: `（观众${repeat > 0 ? '又' : ''}送来「${msg.gift || '礼物'}」，值 ${points} 分）`,
      gift: msg.gift || '礼物',
      value: points,
      fallback
    });
  }

  // 观众说话：狐狸"听见"，但不一定回
  function push(raw) {
    const msg = {
      user: raw?.user || pick(NAMES),
      text: String(raw?.text || '').trim(),
      gift: raw?.gift || null,
      value: Number(raw?.value) || 0,
      at: Date.now()
    };
    if (!msg.text && !msg.gift) return null;
    const hasGift = msg.value > 0;
    if (hasGift) gift(msg);
    remember(msg);

    // 真人不逐句回：有间隔门槛、有概率，手上忙着就漏掉几句。
    // 礼物已经在 gift() 里单独反应过了，这里不再重复开口。
    if (msg.text && !hasGift) {
      const now = Date.now();
      const rested = now - lastReplyAt >= MIN_REPLY_GAP;
      const busyNow = Boolean(isBusy?.());
      // 没回过话时先搭第一句，之后才是挑着回；睡觉或和 Rora 聊天时不抢麦
      const willing = replies === 0 || Math.random() < 0.42;
      if (!busyNow && rested && willing && !muted) {
        lastReplyAt = now;
        void say(msg);
      } else {
        suppressed += 1;
      }
    }
    return msg;
  }

  async function say(msg) {
    let reply = null;
    if (responder) {
      try {
        reply = await responder(msg);
      } catch (e) {
        reply = null;
      }
    }
    if (!reply) reply = msg?.fallback || pick(REPLIES);
    replies += 1;
    lastReply = reply;
    voice?.speak(reply, { actor: 'fox', to: 'audience' });
    return reply;
  }

  function setViewers(value) {
    const n = Math.max(0, Math.round(Number(value) || 0));
    externalViewers = n;
    viewers = n;
    return state();
  }

  function start() {
    if (on) return state();
    on = true;
    viewers = 12 + Math.floor(Math.random() * 9);
    timer = 3.5;
    log?.('直播已开 · 只有你知道镜头的存在');
    voice?.speak('开了啊，那就……先干活。', { actor: 'fox', to: 'audience' });
    return state();
  }

  function stop() {
    if (!on) return state();
    on = false;
    log?.('直播已关');
    voice?.speak('今天就到这儿，晚安。', { actor: 'fox', to: 'audience' });
    return state();
  }

  function tick(dt) {
    // 牵挂会慢慢淡下去，但不会掉光
    warmth = Math.max(0, warmth - dt * 0.35);
    if (!on) return;
    if (!simulated) { viewers = Math.max(3, viewers); return; }
    viewers = Math.max(3, viewers + (Math.random() - 0.48) * dt * 6);
    timer -= dt;
    if (timer > 0) return;
    timer = 5 + Math.random() * 9;
    // 偶尔有人送礼，价值不高，就是个心意
    if (Math.random() < 0.18) {
      const item = pick(GIFTS);
      push({ user: pick(NAMES), gift: item.name, value: item.value, text: '' });
    } else {
      push({ user: pick(NAMES), text: pick(CHATTER) });
    }
  }

  function state() {
    return {
      on,
      viewers: Math.round(externalViewers == null ? viewers : externalViewers),
      giftTotal,                    // 礼物分
      giftCoins,                    // 到手世界币
      platformCut,                  // 平台抽走
      share: shareRate(),
      warmth: +warmth.toFixed(1),
      messages: messages.slice(0, 8),
      replies,
      suppressed,
      lastReply,
      // 这条写死：观众只在狐狸的感知里，rora 那边永远看不到
      audienceKnownBy: ['fox']
    };
  }

  return {
    start,
    stop,
    toggle: () => (on ? stop() : start()),
    push,
    setViewers,
    tick,
    say: (text) => voice?.speak(text, { actor: 'fox', to: 'audience' }),
    setResponder(fn) { responder = typeof fn === 'function' ? fn : null; return Boolean(responder); },
    setSimulation(value = true) { simulated = Boolean(value); return simulated; },
    mute(value = true) { muted = Boolean(value); return muted; },
    state,
    get on() { return on; },
    get messages() { return messages.slice(); }
  };
}
