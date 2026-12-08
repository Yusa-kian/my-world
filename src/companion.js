import * as THREE from 'three';
import { createPlaceholderCharacter } from './player.js';
import { attachActor } from './actor.js';
import { createMind } from './mind.js';
import { createLife } from './life.js';
import { createAgent } from './agent.js';

// 伴侣 = rora 的真 3D 模型。她不是一个跟屁虫，而是镇上的独立居民。
//
// 这一版她跟狐狸共用同一套"日子"：需求（饿/累/心情/七情）、钱包、记忆流水、
// 心事、破绽、意图执行器。唯一的差别是——她看不见弹幕和礼物：
// 直播是狐狸那边的事，live.js 根本没接给她，她的记忆里也不会有这一类，
// 台词层面还有一道筛子（mind.dialog 的 blind）。
//
// 她自己决定去哪儿、吃不吃、睡不睡。玩家的作用是"在场"，不是"操控"。

const MODEL_URL = '/assets/characters/rora-v3.glb';

// 从 50 段里挑出的四段：原地待机、行走、坐、仰卧。名字是源 GLB 的原始 ID。
const CLIPS = {
  idle: 'human_000090',
  walk: 'human_000089',
  sit: 'human_000085',
  lie: 'human_000005'
};

// rora 的四时段生活。目标点放在南北广场和支路这些开阔、寻路连通的区域
// （北侧贴建筑那一行人行道被碰撞体封死，站进去出不来），地址语义只表示她"惦记着那儿"。
const SCHEDULE = {
  dawn:  { x: 10, z: 7.6,  label: '在广场看晨光', home: false },
  day:   { x: 21, z: 7.6,  label: '去咖啡馆帮忙', home: false },
  dusk:  { x: -2, z: 8.6,  label: '在南边广场散步', home: false },
  night: { x: 9.5, z: -8.7, label: '回家', home: true }
};

// 下雨去哪儿：咖啡馆门口的檐下。她不会站在雨里等你
const SHELTER = { x: 22, z: 7.4, label: '在咖啡馆檐下躲雨', home: false };

// 她家就在这栋楼，晚上真的走回去、然后就看不见了——不是原地站着说"准备回家"
const HOME_DOOR = { x: 9.5, z: -8.7 };

// 饿了去哪儿吃：门口买一份，站着吃完。价格和饱腹都按真货算
const EAT_SPOTS = [
  { shop: 'side-c', name: '面包房', x: -20.5, z: 36, good: '可颂', price: 14 },
  { shop: 'market', name: '超市', x: -14, z: -4.2, good: '全麦面包', price: 8 },
  { shop: 'cafe', name: '咖啡馆', x: 20.5, z: -6.0, good: '热三明治', price: 18 }
];

// 她自己的话。跟居民一样分四段，但句子里得有她自己的日子
const LINES = {
  dawn: [
    '早上这条街还凉着，你先别急着走。',
    '我一早去了趟面包房，队排到门口了。',
    '这个点的光最好看，我每天都想多看两眼。'
  ],
  day: [
    '我在咖啡馆帮忙，手上这点活干完就能歇一会儿。',
    '杯子擦到第八个了，胳膊已经开始酸。',
    '你要是坐一会儿，我给你留个靠窗的位置。'
  ],
  dusk: [
    '收工了。广场上人一多，我就不想走了。',
    '傍晚的风比中午舒服多了。',
    '我今天走了不少路，脚底板发热。'
  ],
  night: [
    '天黑了，我该回去了。',
    '夜里街上安静，我走快一点。',
    '你也早点回，别在外头待到太晚。'
  ]
};

// 她自己的记忆怎么说。注意这里没有"礼物/弹幕"这一类——那件事她不知道
const RORA_MEMORY = {
  missed: () => '上次你说要过来的，我等了一会儿。',
  // 约过、被答应过、吵完被认真道过歉——这三件事比"今天吃了什么"更该从她嘴里说出来
  date: (e) => `那天${e.what ? String(e.what).split('，')[0] : '一起走的那段路'}，我后来想起来还觉得挺好的。`,
  promise: () => '你说过下次还来，我可记着呢。',
  repair: () => '上回那件事，你后来认真说了，我记着。',
  ate: (e) => `刚才那${e.good}还行，就是有点干。`,
  skipped: () => '这个月紧，我中午就啃了个面包。',
  gained: (e) => `今天工钱拿到 ${e.amount}，够了。`,
  talked: () => '昨天跟你说完话，我回去走了好远。'
};

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

const BASE_SPEED = 1.7;
let dayProvider = null;

export function createCompanion({ field, onSpend = null, onEarn = null, getSeats = null } = {}) {
  const root = new THREE.Group();
  root.name = 'companion';

  const placeholder = createPlaceholderCharacter({
    skin: 0xf7d3b6, shirt: 0xe8a0b4, sleeve: 0xdfa8bc, pants: 0x8d6f86,
    hairColor: 0x5b3a34, shoe: 0x5a4550, skirt: 0xe8a0b4
  });
  root.add(placeholder);
  root.userData.placeholder = placeholder;

  // 头顶的小爱心：平时藏着，只有恋爱触发才亮
  const heart = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff8fae, toneMapped: false })
  );
  heart.scale.set(1.2, 1.1, 0.7);
  heart.position.y = 2.16;
  heart.visible = false;
  root.add(heart);
  root.userData.heart = heart;

  // 日子：身体、钱包、记忆，跟狐狸是同一份实现
  const life = createLife({ id: 'rora', name: 'rora', coins: 460 });
  // 她心里揣着的事
  const mind = createMind({ id: 'rora', name: 'rora', role: '花店帮工' });
  // 腿：意图在下面，怎么迈步在 agent 里（顺手带着破绽）
  const agent = createAgent({ field, baseSpeed: BASE_SPEED });

  // 对外的那份"生活状态"：main.js 一直读这些字段，保持原样
  const state = {
    period: null,
    dating: false,
    dateCooldown: 6,
    dateRest: 0,
    label: SCHEDULE.dawn.label,
    home: true,
    moved: false,        // 这一帧是不是真的在走（给动画用）
    talking: false,
    dayStamp: null
  };
  agent.place(SCHEDULE.dawn.x, SCHEDULE.dawn.z, Math.PI / 4);

  root.userData.mind = mind;
  root.userData.life = state;
  root.userData.agent = agent;

  // 外面雨有多大（0..1）：下大了她就不散步了
  let wet = 0;
  // 生理倍率：世界一天现实 4 小时，她的饿/累/情绪要跟着世界日走，不能按现实秒。
  // 走路、说话、约会计时仍是现实秒——那是"动作"，不是"日子"。
  let lifeScale = 1;

  // 这一刻的"主意"：schedule 按日程，eat 去吃点东西，sleep 回家睡，shelter 躲雨
  const brain = {
    mode: 'schedule',
    thinkTimer: 0,
    eat: null,
    eatCooldown: 0,      // 刚吃完不会马上又饿：人不是机器，得缓一阵
    sleep: { asleep: false, since: 0, lyingDown: false },
    // 她自己主动摆出的姿势（坐 / 躺）：main.js 的动画循环优先读它。
    // 跟 companionPose（跟 Fox 一起坐）分开，各管各的，互不抢。
    selfPose: null,      // { type: 'sit' | 'lie', y: number }
    // manual：别人（大脑意图 / Fox 在家）给她指定了地方。到了以后要能自己收尾，
    // 否则 think() 永远卡在 manual 分支，她站在目的地直到下一个时段，不吃饭也不回家。
    manualHold: 0,       // >0：停在这儿等人，不自动收尾
    manualDwell: 0,      // 到了以后站了多久
    lastLabel: ''
  };

  attachActor(root, { url: MODEL_URL, clips: CLIPS, height: 2.0, rootScale: 0.93, lieFreeze: 0.85 });

  // 睡着时人也该"不在场上"：模型藏起来，需求照常走
  function hideBody(hidden) {
    if (root.userData.placeholder) root.userData.placeholder.visible = !hidden;
    const model = root.userData.glb?.model;
    if (model) model.visible = !hidden;
  }

  function currentTarget() {
    const base = SCHEDULE[state.period] || SCHEDULE.day;
    if (wet > 0.5 && !base.home) return SHELTER;
    return base;
  }

  function goTo(spot, mode = 'schedule') {
    if (!spot) return false;
    brain.mode = mode;
    const ok = Boolean(agent.intend({ kind: mode, x: spot.x, z: spot.z, label: spot.label || '' }));
    if (spot.label) state.label = spot.label;
    state.home = Boolean(spot.home);
    return ok;
  }

  /* ---------------- 吃 ---------------- */

  function startEat() {
    // 钱紧就挑便宜的：她不是不知道价
    const spots = EAT_SPOTS
      .slice()
      .sort((a, b) => Math.hypot(a.x - agent.x, a.z - agent.z) - Math.hypot(b.x - agent.x, b.z - agent.z));
    const spot = life.coins < 20
      ? (spots.find((item) => item.price <= 8) || spots[0])
      : spots[0];
    brain.eat = { spot, phase: 'walk', timer: 0, walkWait: 0 };
    brain.mode = 'eat';
    agent.intend({ kind: 'eat', x: spot.x, z: spot.z, label: `去${spot.name}` });
    state.label = `去${spot.name}吃点东西`;
    state.home = false;
  }

  // 找一张离当前位置最近、够得着的座位（街道长椅 / 玩家摆的家具都由 main 传进来）。
  // 只挑 sit 姿势的；找不到就返回 null，就地坐下也比站着啃像样。
  function nearestSeat(x, z) {
    if (typeof getSeats !== 'function') return null;
    let best = null;
    let bestD = 144;   // 12 米内都算，走过去坐下比站着啃像样
    try {
      for (const s of getSeats() || []) {
        if (s.pose === 'lie') continue;
        const d = Math.hypot((s.x ?? 0) - x, (s.z ?? 0) - z);
        if (d < bestD) { bestD = d; best = s; }
      }
    } catch {}
    return best;
  }

  function runEat(dt) {
    const plan = brain.eat;
    if (!plan) { brain.mode = 'schedule'; return; }
    if (plan.phase === 'walk') {
      plan.walkWait = (plan.walkWait || 0) + dt;
      // 店门口点被建筑碰撞挡住、走不到时别一直站着——走够 6 秒就当到了，
      // 就近坐下把这顿吃了。真人不会在店门口无限逼近一面墙。
      if (!agent.arrived() && plan.walkWait < 6) return;
      const affordable = life.coins >= plan.spot.price;
      if (affordable && life.pay(plan.spot.price, `${plan.spot.good}`)) {
        // 钱进了店主的钱袋（外面接的），她手里多一口吃的
        if (onSpend) onSpend(plan.spot, plan.spot.price);
        life.eat({ name: plan.spot.good, price: plan.spot.price, kind: 'food' });
        life.memory.note('ate', { good: plan.spot.good, amount: plan.spot.price });
        brain.eatCooldown = 55;
        // 买了东西就近找张长椅坐下吃，别站在店门口啃。
        const seat = nearestSeat(agent.x, agent.z);
        if (seat) {
          plan.seat = seat;
          plan.phase = 'toSeat';
          plan.seatWait = 0;
          agent.intend({ kind: 'eat', x: seat.x, z: seat.z - 0.5, label: '找地方坐下' });
          state.label = `在${plan.spot.name}买了${plan.spot.good}，找地方坐下`;
        } else {
          // 附近实在没座位：就地坐下吃，也别站着啃
          brain.selfPose = { type: 'sit', y: 0.5 };
          plan.phase = 'eating';
          plan.timer = 6 + Math.random() * 4;
          state.label = `在${plan.spot.name}坐下吃${plan.spot.good}`;
        }
      } else {
        // 吃不起：回家啃剩的。不是不吃，是吃得差一点。
        // 这一下心里是有点堵的——七情里"哀"和"怨"就是这么来的
        life.needs.feel('hungry');
        life.eat({ name: '家里的面包', price: 4, kind: 'food' });
        life.memory.note('skipped', { what: '一顿饭' });
        brain.eat = null;
        brain.mode = 'schedule';
        state.label = '没舍得买，回家啃了个面包';
        goTo(currentTarget(), 'schedule');
      }
    } else if (plan.phase === 'toSeat') {
      plan.seatWait = (plan.seatWait || 0) + dt;
      // 走到座位、或最多等 4 秒：别为一个走不到的座位一直站着
      if (!agent.arrived() && plan.seatWait < 4) return;
      brain.selfPose = { type: 'sit', y: plan.seat?.y ?? 0.5 };
      plan.phase = 'eating';
      plan.timer = 6 + Math.random() * 4;
      state.label = `坐在${plan.seat?.name || '长椅'}上吃${plan.spot.good}`;
    } else if (plan.phase === 'eating') {
      plan.timer -= dt;
      if (plan.timer <= 0) {
        brain.selfPose = null;   // 起身
        finishEating(plan);
      }
    }
  }

  function finishEating(plan) {
    brain.eat = null;
    brain.mode = 'schedule';
    state.label = `在${plan.spot.name}吃完了${plan.spot.good}`;
    goTo(currentTarget(), 'schedule');
  }

  /* ---------------- 睡 ---------------- */

  function startSleep() {
    // 已经在回家/躺下的路上：别再重置一次路径。
    // think() 每 0.9 秒跑一遍，fatigue 又一直高于门槛，以前每次都会重新 intend，
    // 于是她的"回家"永远停在半路——自检里"极累 40 秒没睡着"就是这个。
    if (brain.mode === 'sleep' && !brain.sleep.asleep) return;
    // 陪着玩家的时候困成这样：先散场，再回家。不能一边"陪着你"一边往回走
    if (state.dating) {
      state.dating = false;
      state.dateRest = 0;
      state.dateCooldown = 14;
    }
    brain.mode = 'sleep';
    brain.sleep.asleep = false;
    brain.sleep.since = 0;
    brain.sleep.lyingDown = false;
    brain.selfPose = null;
    agent.intend({ kind: 'sleep', x: HOME_DOOR.x, z: HOME_DOOR.z, label: '回家' });
    state.label = '回家睡觉';
    state.home = true;
  }

  function runSleep() {
    if (brain.sleep.asleep || brain.sleep.lyingDown) return;
    if (!agent.arrived()) return;
    // 到家先躺下：摆出躺姿，让观众看见她真的上床，而不是走到门口凭空消失。
    brain.sleep.lyingDown = true;
    brain.selfPose = { type: 'lie', y: 0.42 };
    state.label = '到家了，躺下准备睡';
    planHide();
  }

  // 躺下后再停一会儿才隐藏：给镜头时间看清"她躺下了"。
  function planHide() {
    const t0 = performance.now();
    const wait = () => {
      // 睡着流程被打断（被叫醒 / 换日程）就别再隐藏
      if (brain.mode !== 'sleep' || brain.sleep.asleep) return;
      if (brain.selfPose?.type !== 'lie') return;
      if (performance.now() - t0 < 2200) { setTimeout(wait, 250); return; }
      brain.sleep.asleep = true;
      brain.sleep.since = 0;
      brain.sleep.lyingDown = false;
      brain.selfPose = null;
      hideBody(true);
      state.label = '在家睡着了';
    };
    setTimeout(wait, 250);
  }

  // 醒了：接着过她的一天。
  // 两种睡态都要能叫醒：① 已到家睡着（asleep=true）——在门口重新出现；
  // ② 正往家走还没睡着（mode==='sleep', asleep=false）——就地转身回日常，
  //    别再传送到家门口（她人本来就在街上，传送会瞬移）。
  function wake() {
    const onWayHome = brain.mode === 'sleep' && !brain.sleep.asleep;
    if (!brain.sleep.asleep && !onWayHome) return false;
    brain.sleep.asleep = false;
    brain.sleep.lyingDown = false;
    brain.selfPose = null;
    brain.mode = 'schedule';
    hideBody(false);
    if (onWayHome) {
      // 半路被叫醒：从当前位置直接接回日程，不瞬移
      goTo(currentTarget(), 'schedule');
    } else {
      agent.place(HOME_DOOR.x, HOME_DOOR.z, Math.PI);
      goTo(currentTarget(), 'schedule');
    }
    return true;
  }

  function shouldWake() {
    const needs = life.needs.state();
    // 夜里睡着就睡到天亮（这是"上床睡觉"该有的样子）。
    // 以前疲劳一低于 20 就醒，一夜里要醒七八次，看着像睡不安稳。
    // 注意 brain.sleep.since 累加的是 lifeDt（按 BASE_SCALE 折算：150 = 1 世界小时），
    // 3000 约合 20 个世界小时（4h/天下约 200 分钟现实时间），只作时钟暂停时的死锁兜底。
    if (brain.sleep.since > 3000) return true;
    if (state.period === 'night') return false;
    // 白天/清晨：缓过来就起；没缓过来接着睡
    return needs.fatigue < 45;
  }

  /* ---------------- 决定 ---------------- */

  function think() {
    if (brain.sleep.asleep) return;
    const needs = life.needs.state();
    const night = state.period === 'night';
    // 困到撑不住就回家。晚上门槛低——该睡了。
    // 正在去吃饭的路上也会被打断：站着都能睡着的人不会先把饭吃完
    if (needs.fatigue > (night ? 58 : 92)) {
      brain.eat = null;
      startSleep();
      return;
    }
    if (brain.mode === 'sleep') return;      // 已经在回家的路上了
    if (brain.mode === 'manual') return;     // 有人明确让她去哪，就别自己改主意
    if (brain.eat) return;                   // 正在吃，先吃完再想别的
    if (state.dating) return;                // 陪着你的时候不自己跑开
    // 饿了就去吃。她不会硬扛到饿晕，但刚吃完不会立刻又饿
    if (needs.hunger > 62 && brain.eatCooldown <= 0) { startEat(); return; }
    // 剩下就按日程过。雨天不进广场
    const target = currentTarget();
    if (brain.mode !== 'schedule' || state.label !== target.label) goTo(target, 'schedule');
  }

  /* ---------------- 对外 ---------------- */

  function setDayProvider(fn) {
    dayProvider = typeof fn === 'function' ? fn : null;
    return Boolean(dayProvider);
  }

  function setPeriod(period) {
    if (period === state.period) return;
    state.period = period;
    const target = currentTarget();
    state.home = target.home;
    // "回家睡觉"是两段：先走着，到家才 asleep。走着那一段也别被日程抢走，
    // 否则换一次时段就改回日程、0.9 秒后又决定回家，人会来回抖。
    if (brain.sleep.asleep || brain.mode === 'sleep') return;
    if (state.dating) return;                       // 陪着你的时候，日程等这段陪完
    if (brain.eat) return;                          // 吃饭是自己的事，先吃完再谈日程
    goTo(target, 'schedule');
  }

  function setWeather(value) {
    const next = Math.max(0, Math.min(1, Number(value) || 0));
    const wasWet = wet > 0.5;
    wet = next;
    if (!state.dating && !brain.sleep.asleep && brain.mode !== 'sleep'
        && wasWet !== (wet > 0.5) && !brain.eat) {
      goTo(currentTarget(), 'schedule');
    }
    return wet;
  }

  // 恋爱：好感够、玩家又近，才主动走过去陪；不追随移动，走到玩家身边就停
  function inviteToPlayer(px, pz) {
    // 她已经累到往家走了，就别再把她喊回来陪站
    if (state.dating || brain.sleep.asleep || brain.mode === 'sleep') return;
    state.dating = true;
    brain.mode = 'date';
    brain.eat = null;
    state.dateRest = 8 + Math.random() * 8;
    life.needs.feel('together');
    agent.intend({ kind: 'date', x: px + 1.3, z: pz - 1.3, label: '陪着你' });
    state.label = '陪着你';
  }

  function endDate({ missed = false } = {}) {
    if (!state.dating) return;
    state.dating = false;
    state.dateRest = 0;
    state.dateCooldown = 14 + Math.random() * 16;
    // 说好了要过来、结果没来：这件事她会记住
    if (missed) life.memory.note('missed', { what: '那次约' });
    goTo(currentTarget(), 'schedule');
  }

  function resumeSchedule() {
    state.dating = false;
    // 睡着的人不因为玩家回街上就爬起来。她在往家走的路上（mode==='sleep'，
    // 还没 asleep）也一样——否则每次回街都把她从回家路上拽去日程，来回抖。
    if (brain.sleep.asleep || brain.mode === 'sleep') return;
    brain.mode = 'schedule';
    goTo(currentTarget(), 'schedule');
  }

  function setDestination(x, z, label = '', { hold = 0 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    agent.intend({ kind: 'manual', x, z, label });
    if (label) state.label = label;
    brain.mode = 'manual';
    brain.manualHold = Number(hold) || 0;
    brain.manualDwell = 0;
  }

  function stopTalk() {
    state.talking = false;
    agent.hold(1.2);
    goTo(currentTarget(), 'schedule');
  }

  /* ---------------- 每帧 ---------------- */

  // active：这一刻她在不在"看得见的场上"。不在也照样过日子——她在这条街的另一头饿着
  function tick(dt, { active = true } = {}) {
    const today = dayProvider ? dayProvider() : dayKey();
    if (state.dayStamp !== today) {
      state.dayStamp = today;
      mind.roll(today);
    }

    // 生理用的时间：世界日走多快，身体就按多快老。动作计时仍用真实 dt。
    const lifeDt = dt * lifeScale;

    state.dateCooldown = Math.max(0, state.dateCooldown - dt);
    brain.eatCooldown = Math.max(0, brain.eatCooldown - dt);

    // 睡着：身体在恢复，人不在场上
    if (brain.sleep.asleep) {
      brain.sleep.since += lifeDt;
      // 模型可能在睡着之后才加载完，所以每帧把"看不见"重新按一次
      hideBody(true);
      life.tick(lifeDt, { sleeping: true, night: state.period === 'night' });
      if (shouldWake()) wake();
      state.moved = false;
      return false;
    }

    // 陪到身边后计时，待够就自己回去，不用玩家赶
    if (state.dating && state.dateRest > 0) {
      state.dateRest -= dt;
      if (state.dateRest <= 0) endDate();
    }

    // 需求：饿、累、心情。跟狐狸同一套公式
    life.tick(lifeDt, {
      moving: agent.moving,
      working: brain.mode === 'schedule' && state.period === 'day',
      night: state.period === 'night'
    });

    if (!active) {
      state.moved = false;
      return false;
    }

    // 决策：一秒想一次就够，不用每帧改主意
    brain.thinkTimer -= dt;
    if (brain.thinkTimer <= 0) {
      brain.thinkTimer = 0.9;
      think();
    }

    // 别人让我去的地方：到了就站一会儿，然后回自己的日程。
    // 以前 manual 没人清，她会一直站在目的地，不吃饭、不回家，直到下一个时段。
    // 约会期间不收尾：她正陪着 Fox，站在哪儿都是"在一起"，不是"到了该走"。
    if (brain.mode === 'manual' && brain.manualHold <= 0 && !state.dating) {
      brain.manualDwell = agent.moving ? 0 : brain.manualDwell + dt;
      if (brain.manualDwell > 20) {
        brain.manualDwell = 0;
        brain.mode = 'schedule';
        goTo(currentTarget(), 'schedule');
      }
    }

    if (brain.mode === 'eat') runEat(dt);
    else if (brain.mode === 'sleep') runSleep(dt);

    // 坐着 / 躺着时人要停住：不能边走边坐。姿势由 main.js 读 selfPose 播放。
    if (brain.selfPose) {
      agent.hold(0.35);
      state.moved = false;
      return false;
    }

    if (state.talking) {
      agent.hold(0.35);
      state.moved = false;
      return false;
    }

    // 步速：心事拖着、雨里快一点、饿/累也拖（跟狐狸同一条 walk 乘数）
    const scale = mind.pace() * (1 + wet * 0.18) * life.needs.effects().walk * (state.dating ? 1.08 : 1);
    state.moved = agent.tick(dt, { speedScale: scale });

    root.position.set(agent.x, 0, agent.z);
    const diff = agent.heading - root.rotation.y;
    let wrapped = diff;
    while (wrapped > Math.PI) wrapped -= Math.PI * 2;
    while (wrapped < -Math.PI) wrapped += Math.PI * 2;
    root.rotation.y += wrapped * Math.min(1, dt * 6);
    state.heading = agent.heading;
    return state.moved;
  }

  /* ---------------- 说话 ---------------- */

  // 她今天记着的那几件事：取一条还没说过的，说完就不再提
  function memoryLines() {
    const out = [];
    const miss = life.memory.take('missed', { maxAge: 5 });
    if (miss) out.push(RORA_MEMORY.missed());
    if (out.length < 2) {
      const date = life.memory.take('date', { maxAge: 7 });
      if (date) out.push(RORA_MEMORY.date(date));
    }
    if (out.length < 2) {
      const promise = life.memory.take('promise', { maxAge: 7 });
      if (promise) out.push(RORA_MEMORY.promise(promise));
    }
    if (out.length < 2) {
      const ate = life.memory.take('ate', { maxAge: 0 });
      if (ate) out.push(RORA_MEMORY.ate(ate));
    }
    if (out.length < 2) {
      const skip = life.memory.take('skipped', { maxAge: 3 });
      if (skip) out.push(RORA_MEMORY.skipped());
    }
    if (!out.length) {
      const gain = life.memory.take('gained', { maxAge: 2 });
      if (gain) out.push(RORA_MEMORY.gained(gain));
    }
    return out;
  }

  // 跟居民同一套：招呼 → 昨天那件事 → 记忆 → 此刻 → 心事 → 告别，最后可能话说一半
  function say(period = state.period) {
    const base = LINES[period] || LINES.day;
    // 正在走路的人只会应一声。站着的人才有空说话
    const busy = state.talking ? false : agent.moving && Math.random() < 0.35;
    return mind.dialog({
      baseLines: base,
      rain: wet > 0.35,
      memoryLines: busy ? [] : memoryLines(),
      busy,
      blind: true
    });
  }

  function setTalking(active) {
    state.talking = active;
    if (active) {
      agent.hold(0.5);
      mind.noteTalk();
      life.needs.feel('greet');
    } else {
      agent.hold(1.2);
    }
  }

  function describe() {
    const m = mind.state();
    const needs = life.needs.state();
    return {
      x: +agent.x.toFixed(1), z: +agent.z.toFixed(1),
      doing: state.label, dating: state.dating, period: state.period,
      // 她今天心里那件事：他要是细心，是能从她走路和说话里看出来的
      worry: m.worry ? m.worry.name : null,
      worryKey: m.worry ? m.worry.key : null,
      pace: m.pace,
      talks: m.talks,
      daysSinceTalk: m.daysSinceTalk,
      // 下着雨她就不是在散步，是在躲
      sheltering: wet > 0.5 && state.label === SHELTER.label,
      // 日子：她跟狐狸一样会饿会累，也自己挣钱自己花
      mode: brain.mode,
      asleep: brain.sleep.asleep,
      // 她自己摆的姿势（坐/躺），给 main.js 动画用
      selfPose: brain.selfPose ? { ...brain.selfPose } : null,
      // 调试：吃饭进行到哪一步
      eatPhase: brain.eat?.phase || null,
      needs: {
        hunger: needs.hunger, fatigue: needs.fatigue, mood: needs.mood,
        labels: needs.labels, emotion: needs.emotion.name
      },
      coins: life.coins,
      savings: life.savings,
      balance: life.balance(),
      memories: life.memory.state().count,
      // 破绽：现在是不是在犹豫 / 走错了
      hesitating: agent.pause > 0.15,
      straying: agent.straying
    };
  }

  root.userData.lifeApi = {
    setPeriod, setDayProvider, inviteToPlayer, endDate, resumeSchedule, tick, setDestination, describe, mind, setWeather,
    // 世界日变长/变短时，由 main 告诉她"身体该按几倍速老"
    setLifeScale: (value) => {
      const next = Number(value);
      if (Number.isFinite(next) && next > 0) lifeScale = next;
      return lifeScale;
    },
    getLifeScale: () => lifeScale,
    // 她自己的东西：钱、身体、记忆，执行器
    life, needs: life.needs, wallet: life.wallet, memory: life.memory, agent,
    say, setTalking, wake,
    // 生活大脑的意图落地：饿了去吃、困了回家睡、就近坐下。
    // 都先清掉旧状态，避免跟正在进行的日程/约会打架。
    goEat: () => {
      if (brain.sleep.asleep || brain.mode === 'sleep' || state.dating) return false;
      if (brain.mode === 'eat') return true;
      startEat();
      return true;
    },
    goSleep: () => {
      if (brain.sleep.asleep || brain.mode === 'sleep') return false;
      startSleep();
      return true;
    },
    // 真约会还在进行、两个人并肩坐着：把"陪一会儿"的计时续上。
    // 她的陪伴是 8~16 秒，约会是分钟级的，不续就会出现"坐下了又自己走掉"。
    extendDate: (seconds = 10) => {
      if (!state.dating) return 0;
      state.dateRest = Math.max(state.dateRest, seconds);
      return state.dateRest;
    },
    sitNearby: () => {
      if (brain.sleep.asleep || brain.mode === 'sleep' || state.dating || brain.selfPose) return false;
      const seat = nearestSeat(agent.x, agent.z);
      brain.selfPose = { type: 'sit', y: seat?.y ?? 0.5 };
      state.label = '坐下歇一会儿';
      // 8~14 秒后自己起身，回到日程
      const y = seat?.y ?? 0.5;
      setTimeout(() => {
        if (brain.selfPose?.type === 'sit' && brain.selfPose.y === y) {
          brain.selfPose = null;
          if (brain.mode === 'schedule') goTo(currentTarget(), 'schedule');
        }
      }, 8000 + Math.random() * 6000);
      return true;
    },
    // 外面看的那些字段：dating / dateCooldown / home / label
    state,
    // 步速归一化：1 = 平常走。真模型那边的动画按它调速度
    speed: () => agent.speed / BASE_SPEED,
    get asleep() { return brain.sleep.asleep; },
    // true 表示已在睡或正在回家睡的路上——这两种都不该被喊去对话 / 抢日程
    get sleeping() { return brain.sleep.asleep || brain.mode === 'sleep'; }
  };
  root.userData.lifeState = state;
  return root;
}
